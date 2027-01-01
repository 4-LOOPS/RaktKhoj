import { test } from "node:test";
import assert from "node:assert/strict";
import { createRouter, viewerFrom } from "../src/http.mjs";
import { addDays, indiaDate } from "../src/domain.mjs";
import { createService } from "../src/service.mjs";
import { memoryStore } from "../src/store-memory.mjs";

const CITY = { "cognito:groups": "[city]" };
const LAKESIDE = { "cognito:groups": "[lakeside]" };
const NONE = {};

async function setup(key) {
  const started = [];
  const service = createService({ store: memoryStore(), teamKey: "k", startWaves: async (i) => void started.push(i) });
  const route = createRouter(service);
  const go = (method, path, claims, body) => route({ method, path: claims ? `/staff${path}` : path, claims, body: body && JSON.stringify(body) });
  const { run } = (await go("POST", "/demo", null, key ? { key } : {})).body;
  const { id } = (await go("POST", `/runs/${run}/requests`, null, { group: "B-", units: 1, hospitalId: "city", hours: 12 })).body;
  return { service, route, go, run, id, started, base: `/runs/${run}`, req: `/runs/${run}/requests/${id}` };
}

test("hospital groups are read in every form, and unknown ones are ignored", () => {
  assert.equal(viewerFrom(undefined), null);
  for (const g of ["[city]", "city", ["city"], '["city"]']) assert.deepEqual(viewerFrom({ "cognito:groups": g }).hospitals, ["city"]);
  assert.deepEqual(viewerFrom({ "cognito:groups": "[city lakeside]" }).hospitals, ["city", "lakeside"]);
  assert.deepEqual(viewerFrom({ "cognito:groups": "[city2 admin]" }).hospitals, []);
  assert.deepEqual(viewerFrom({}).hospitals, []);
});

test("every hospital action is refused without the right staff member", async () => {
  const { service, go, started, base, req } = await setup("k");
  const actions = [
    ["POST", `${req}/confirm`], ["POST", `${req}/cancel`], ["POST", `${req}/arrivals`, { donorId: "d01", outcome: "donated" }],
    ["GET", `${base}/donors`], ["POST", `${base}/donors/d01/confirm`], ["GET", `${base}/inbox`],
  ];
  for (const [method, path, body] of actions) {
    assert.equal((await go(method, path, null, body)).status, 401, path);
    assert.equal((await go(method, path, NONE, body)).status, 403, path);
  }
  for (const [method, path, body] of actions.slice(0, 3)) assert.equal((await go(method, path, LAKESIDE, body)).status, 403, path);
  assert.equal(started.length, 0);

  assert.equal((await go("POST", `${req}/confirm`, CITY)).status, 200);
  assert.equal(started.length, 1);
  await service.ask(started[0]);
  const { messages } = (await go("GET", `${base}/inbox`, CITY)).body;
  assert.ok(messages.length);
  assert.deepEqual((await go("GET", `${base}/inbox`, LAKESIDE)).body.messages, []);

  // A donor needs no sign-in, and is not sent to the other donors' messages.
  const alert = `/alerts/${encodeURIComponent(messages[0].code)}`;
  assert.equal((await go("GET", alert)).body.demo, false);
  assert.equal((await go("POST", `${alert}/reply`, null, { answer: "yes" })).body.state, "yes");
  const { coming } = (await go("GET", req, CITY)).body;
  assert.equal((await go("POST", `${req}/arrivals`, CITY, { donorId: coming[0].donorId, outcome: "donated" })).status, 200);
});

test("staff see only their own hospital's requests, and a family can still follow its link", async () => {
  const { go, base, req } = await setup("k");
  const list = async (claims) => (await go("GET", base, claims)).body;
  assert.deepEqual([(await list(null)).requests.length, (await list(null)).staffOnly, (await list(null)).staffAt], [0, true, null]);
  assert.deepEqual([(await list(CITY)).requests.length, (await list(CITY)).staffAt], [1, ["City Hospital"]]);
  assert.equal((await list(LAKESIDE)).requests.length, 0);
  const seen = async (claims) => (await go("GET", req, claims)).body.canManage;
  assert.deepEqual([await seen(null), await seen(LAKESIDE), await seen(CITY)], [false, false, true]);
});

test("only that hospital's staff see who the donors are", async () => {
  const { service, go, started, base, req } = await setup("k");
  await go("POST", `${req}/confirm`, CITY);
  await service.ask(started[0]);
  const { messages } = (await go("GET", `${base}/inbox`, CITY)).body;
  for (const m of messages.slice(0, 2)) await service.reply(m.code, { answer: "yes" });
  const staff = (await go("GET", req, CITY)).body;
  await go("POST", `${req}/arrivals`, CITY, { donorId: staff.coming[0].donorId, outcome: "no-show" });
  await go("POST", `${req}/arrivals`, CITY, { donorId: staff.coming[1].donorId, outcome: "donated" });

  const everyone = (await go("GET", `${base}/donors`, CITY)).body.donors;
  for (const who of [null, NONE, LAKESIDE]) {
    const { body } = await go("GET", req, who);
    const sent = JSON.stringify(body);
    for (const d of everyone) assert.ok(!new RegExp(`\\b(${d.name}|${d.id})\\b`).test(sent), d.name);
    assert.equal(body.coming.length, 2);
    for (const t of ["A donor said yes (1 of 2)", "A donor did not come", "A donor donated and is now resting"]) {
      assert.ok(body.events.some((e) => e.text === t), t);
    }
  }
  const seen = (await go("GET", req, CITY)).body;
  assert.ok(seen.events.some((e) => e.text === `${seen.coming[0].name} did not come`));
});

test("the /staff address gives nothing without checked claims", async () => {
  const { route, req } = await setup("k");
  assert.equal((await route({ method: "POST", path: `/staff${req}/confirm` })).status, 401);
});

test("a protected run keeps Blood Bridge and results for its own staff, and staff cannot open the messages of people who joined", async () => {
  const { go, base, req, service, started } = await setup("k");
  const firstDate = addDays(indiaDate(Date.now()), 7);
  const body = { group: "B+", hospitalId: "city", everyDays: 20, firstDate };
  for (const [claims, status] of [[null, 401], [NONE, 403], [LAKESIDE, 403]]) assert.equal((await go("POST", `${base}/bridges`, claims, body)).status, status);
  const { id } = (await go("POST", `${base}/bridges`, CITY, body)).body;
  const path = `${base}/bridges/${id}`;
  const turn = (await go("GET", path, CITY)).body.turns[0];
  const skip = { action: "skip", date: turn.date, donorId: turn.donor.id };
  for (const [claims, status] of [[null, 401], [NONE, 403], [LAKESIDE, 403], [CITY, 200]]) {
    assert.equal((await go("GET", path, claims)).status, status);
    assert.equal((await go("POST", `${path}/members`, claims, { donorId: turn.donor.id })).status, status);
    assert.equal((await go("POST", `${path}/turns`, claims, skip)).status, status);
  }
  assert.equal((await go("GET", `${base}/results`)).status, 401);
  assert.equal((await go("GET", `${base}/results`, LAKESIDE)).body.bridges, 0);
  assert.equal((await go("GET", `${base}/results`, CITY)).body.bridges, 1);
  assert.equal((await go("GET", base, LAKESIDE)).body.bridges.length, 0);

  const me = { name: "Tara", group: "B-", sex: "F", birthYear: 1995, km: 2, maxKm: 25, weightOk: true, consent: true };
  const { code } = (await go("POST", `${base}/join`, null, me)).body;
  await go("POST", `${req}/confirm`, CITY);
  await service.ask(started[0]);
  assert.equal((await go("GET", `/me/${code}`)).body.messages.length, 1);
  const { messages } = (await go("GET", `${base}/inbox`, CITY)).body;
  assert.ok(messages.length && !messages.some((m) => m.name === "Tara"));
});

test("the public demo: families and donors need no sign-in, the hospital's work does", async () => {
  const { go, base, req } = await setup();
  assert.equal((await go("GET", base)).body.staffOnly, false);
  assert.equal((await go("GET", `${base}/inbox`)).status, 200);
  for (const [method, path] of [["GET", `${base}/donors`], ["GET", `${base}/results`], ["POST", `${req}/confirm`], ["POST", `${req}/arrivals`]]) {
    assert.equal((await go(method, path)).status, 401, path);
  }
  // Its people are invented, so any staff account may act for any hospital here.
  assert.equal((await go("GET", `${base}/donors`, NONE)).status, 200);
  assert.equal((await go("POST", `${req}/confirm`, LAKESIDE)).status, 200);
  // A family can still cancel its own request.
  const { body: { id } } = await go("POST", `${base}/requests`, null, { group: "O+", units: 1, hospitalId: "city", hours: 24 });
  assert.equal((await go("POST", `${base}/requests/${id}/cancel`)).status, 200);
});
