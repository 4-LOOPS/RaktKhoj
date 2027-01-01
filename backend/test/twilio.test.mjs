import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createService } from "../src/service.mjs";
import { memoryStore } from "../src/store-memory.mjs";
import { addDays, indiaDate } from "../src/domain.mjs";
import { sandboxIds, twilioSandbox } from "../src/n8n.mjs";

const flow = JSON.parse(readFileSync(new URL("../../n8n/rakt-radar-messages.json", import.meta.url)));
const node = name => flow.nodes.find(n => n.name === name);
const webhook = "Sandbox alert from Rakt Radar";
const resolve = "Resolve sandbox recipient";
const send = "Twilio WhatsApp Sandbox";
const ack = "Confirm Twilio acceptance";
const runNode = (name, json, phones = {}) =>
  new Function("$input", "$vars", node(name).parameters.jsCode)(
    { first: () => ({ json }) }, { RAKT_SANDBOX_PHONES: JSON.stringify(phones) }
  )[0].json;
const config = { donors: "d01:d02", url: "https://n8n.test/webhook/rakt-radar", key: "test", webUrl: "https://web.test" };

test("sandbox uses an authenticated, isolated branch and rejects ambiguous destinations", () => {
  assert.equal(twilioSandbox({}), undefined);
  assert.equal(twilioSandbox({ donors: "off" }), undefined);
  assert.throws(() => sandboxIds("d01:+15555550100"));
  assert.throws(() => sandboxIds("jabcdefgh"));
  assert.throws(() => twilioSandbox({ ...config, key: "" }));
  assert.equal(node(webhook).parameters.authentication, "headerAuth");
  assert.equal(node(webhook).parameters.responseMode, "lastNode");
  for (const [a, b] of [[webhook, resolve], [resolve, send], [send, ack]]) {
    assert.deepEqual(flow.connections[a].main[0].map(c => c.node), [b]);
  }
  const params = node(send).parameters;
  assert.equal(params.genericAuthType, "httpBasicAuth");
  assert.equal(params.contentType, "form-urlencoded");
  assert.match(params.url, /^https:\/\/api\.twilio\.com\/.*Messages\.json$/);
  const body = { recipient: "d01", text: "Rakt Radar DEMO" };
  for (const phones of [{}, { d01: "invalid" }, { d01: "+15555550100", d02: "+15555550100" }]) {
    assert.throws(() => runNode(resolve, { body }, phones));
  }
  assert.throws(() => runNode(ack, { sid: "SM" + "1".repeat(32), status: "failed" }));
});

async function setup(t, team = true) {
  const requests = [], telegram = [], store = memoryStore();
  const sandbox = twilioSandbox(config);
  // Run the actual workflow code and form expressions. Never contact a provider.
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, config.url + "-twilio");
    assert.equal(init.headers["x-rakt-key"], config.key);
    assert.equal(init.redirect, "error");
    const body = JSON.parse(init.body);
    const phones = { d01: "+15555550100", d02: "+15555550101" };
    if (body.recipient.includes("~")) phones[body.recipient] = "+15555550102";
    const item = runNode(resolve, { body }, phones);
    const form = Object.fromEntries(node(send).parameters.bodyParameters.parameters.map(({ name, value }) =>
      [name, value.startsWith("={{") ? new Function("$json", "return " + value.slice(3, -2))(item) : value]));
    requests.push(form);
    return Response.json(runNode(ack, { sid: "SM" + "a".repeat(32), status: "queued", error_code: null }));
  });
  const service = createService({ store, sandbox, teamKey: "test", botUrl: "https://t.me/test",
    startWaves: async () => {}, notify: async m => telegram.push(m) });
  const { run } = await service.createDemo(team ? { key: "test" } : {});
  const { id } = await service.createRequest(run, { group: "B-", units: 2, hospitalId: "city", hours: 12 });
  const ask = () => service.ask({ run, requestId: id, wave: 1, starts: 1 });
  return { run, id, service, ask, requests, telegram, sandbox, store };
}

test("team approval sends individual WhatsApp links once, then cancellation notices", async t => {
  const { service, run, id, ask, requests, telegram } = await setup(t);
  assert.equal(requests.length, 0);
  await service.confirmRequest(run, id);
  await ask();
  assert.deepEqual(telegram, []);
  assert.deepEqual(requests.map(r => r.To).sort(), ["whatsapp:+15555550100", "whatsapp:+15555550101"]);
  for (const { Body, To, From } of requests) {
    assert.match(From, /^whatsapp:\+\d+$/);
    assert.match(Body, /Rakt Radar DEMO.*\nB- .*2 unit.*IST[\s\S]*https:\/\/web.test\/#[/]a[/]/s);
    const code = Body.split("/a/")[1].split("/")[0];
    assert.equal((await service.getAlert(code)).name, To.endsWith("100") ? "Asha" : "Ravi");
  }
  await ask();
  assert.equal(requests.length, 2);
  await service.cancelRequest(run, id);
  assert.equal(requests.length, 4);
  for (const r of requests.slice(2)) assert.match(r.Body, /not needed/);
});

test("planned alerts show the donation deadline and exclude the later treatment date", async t => {
  const { service, run, requests } = await setup(t);
  const date = addDays(indiaDate(Date.now()), 7);
  const { id } = await service.createRequest(run, { group: "B-", units: 2, hospitalId: "city", date });
  await service.confirmRequest(run, id);
  await service.ask({ run, requestId: id, wave: 1, starts: 1 });
  assert.ok(requests.length);
  for (const { Body } of requests) {
    assert.ok(Body.includes(addDays(date, -2)));
    assert.ok(!Body.includes(date));
  }
});

test("public demos never use the sandbox", async t => {
  const { service, run, id, ask, requests, telegram } = await setup(t, false);
  await service.confirmRequest(run, id);
  await ask();
  await service.cancelRequest(run, id);
  assert.deepEqual([requests, telegram], [[], []]);
});

test("joined donor routing is run-specific and an existing Telegram connection wins", async t => {
  const { service, run, id, ask, requests, sandbox, telegram } = await setup(t);
  sandbox.ids.clear();
  for (const name of ["Nila", "Tara"]) {
    const { code } = await service.join(run, { name, group: "B-", sex: "F", birthYear: 1995, km: 2, maxKm: 25, weightOk: true, consent: true });
    const recipient = code.split("~").slice(0, 2).join("~");
    sandbox.ids.add([...sandboxIds(recipient)][0]);
    if (name === "Tara") await service.linkChat(new URL((await service.connectTelegram(code)).url).searchParams.get("start"), "501");
  }
  await service.confirmRequest(run, id);
  await ask();
  assert.deepEqual(telegram.map(m => m.chat), ["501"]);
  assert.equal(requests.length, 1);
  assert.equal((await service.getAlert(requests[0].Body.split("/a/")[1].split("/")[0])).name, "Nila");
});

test("an unacknowledged webhook frees the donor without marking their number bad", async t => {
  const { service, run, id, ask, store } = await setup(t);
  fetch.mock.mockImplementation(async () => Response.json({}));
  await service.confirmRequest(run, id);
  await ask();
  const donor = await store.get("RUN#" + run, "DONOR#d01");
  assert.equal(donor.numberStatus, "ok");
  assert.equal(donor.openRequest, null);
  assert.equal((await store.get("RUN#" + run, "ALERT#" + id + "#d01")).failed, true);
});
