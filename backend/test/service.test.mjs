// The full request flow. Runs in memory, and also on real DynamoDB Local when
// DYNAMO_ENDPOINT is set (see README).
import { test, before, describe } from "node:test";
import assert from "node:assert/strict";
import { createRouter } from "../src/http.mjs";
import { createService } from "../src/service.mjs";
import { indiaDate, addDays } from "../src/domain.mjs";
import { memoryStore } from "../src/store-memory.mjs";

const stores = { memory: async () => memoryStore() };
if (process.env.DYNAMO_ENDPOINT) {
  stores.dynamodb = async () => {
    const { CreateTableCommand, DynamoDBClient } = await import("@aws-sdk/client-dynamodb");
    const { dynamoStore } = await import("../src/store-dynamo.mjs");
    const config = {
      endpoint: process.env.DYNAMO_ENDPOINT, region: "local",
      credentials: { accessKeyId: "local", secretAccessKey: "local" },
    };
    const TableName = `test-${Date.now()}`;
    await new DynamoDBClient(config).send(new CreateTableCommand({
      TableName, BillingMode: "PAY_PER_REQUEST",
      AttributeDefinitions: [{ AttributeName: "pk", AttributeType: "S" }, { AttributeName: "sk", AttributeType: "S" }],
      KeySchema: [{ AttributeName: "pk", KeyType: "HASH" }, { AttributeName: "sk", KeyType: "RANGE" }],
    }));
    return dynamoStore(TableName, config);
  };
}

for (const [name, open] of Object.entries(stores)) describe(name, () => {
  let store;
  before(async () => { store = await open(); });

  async function setup({ confirm = true, units = 2, group = "B-", ...options } = {}) {
    const started = [];
    const s = createService({ store, startWaves: async (i) => void started.push(i), ...options });
    const { run } = await s.createDemo(options.demo);
    const { id } = await s.createRequest(run, { group, units, hospitalId: "city", hours: 12 });
    if (confirm) await s.confirmRequest(run, id);
    const view = () => s.getRequest(run, id);
    const open = async () => (await s.inbox(run)).messages.filter((m) => m.state === "open");
    const donor = async (who) => (await s.listDonors(run, undefined, { hospitals: ["city"] })).donors.find((d) => d.name === who);
    return { s, run, id, started, view, open, donor };
  }

  test("nobody is asked before the hospital confirms", async () => {
    const { s, run, id, started, view } = await setup({ confirm: false });
    assert.equal(started.length, 0);
    assert.equal((await s.ask({ run, requestId: id, wave: 1, starts: 0 })).done, true);
    assert.equal((await view()).counts.asked, 0);
    await s.confirmRequest(run, id);
    assert.equal(started.length, 1);
    await assert.rejects(s.confirmRequest(run, id), { status: 409 });
    assert.equal(started.length, 1);
  });

  test("two units of B-: waves widen, the target is three, and asking stops", async () => {
    const { s, started, view, open, donor } = await setup();
    let state = await s.ask(started[0]);
    let v = await view();
    assert.deepEqual([v.target, v.radius, v.counts.asked, v.counts.failed], [3, 5, 3, 1]);
    assert.equal((await donor("Joseph")).reason.code, "bad-number");
    assert.equal((await donor("Imran")).reason.code, "resting");

    const first = await open();
    assert.deepEqual(first.map((m) => m.name).sort(), ["Asha", "Meera", "Ravi"]);
    await s.reply(first[0].code, { answer: "yes" });
    await s.reply(first[1].code, { answer: "yes" });

    state = await s.ask(await s.check(state));
    v = await view();
    assert.deepEqual([v.status, v.accepted, v.wave, v.radius], ["asking", 2, 2, 10]);

    const second = (await open()).filter((m) => m.code !== first[2].code);
    assert.equal(second.length, 3);
    await s.reply(second[0].code, { answer: "yes" });
    v = await view();
    assert.deepEqual([v.status, v.accepted, v.coming.length], ["enough", 3, 3]);

    // A late yes is thanked, not counted.
    assert.equal((await s.reply(second[1].code, { answer: "yes" })).state, "late");
    assert.equal((await view()).accepted, 3);
    // Nobody else is asked, and unanswered donors are free again.
    assert.equal((await s.check(state)).done, true);
    assert.equal((await s.ask({ ...state, wave: 3 })).done, true);
    assert.equal((await view()).counts.asked, 6);
    assert.equal((await donor(first[2].name)).reason.code, "asked");
  });

  test("everyone says yes at the same moment: only the target is counted", async () => {
    const { s, started, view, open } = await setup({ units: 1 });
    await s.ask(started[0]);
    const all = await open();
    assert.ok(all.length > 2);
    const states = (await Promise.all(all.map((m) => s.reply(m.code, { answer: "yes" })))).map((r) => r.state);
    const v = await view();
    assert.deepEqual([v.accepted, v.target, v.status], [2, 2, "enough"]);
    assert.equal(states.filter((x) => x === "yes").length, 2);
    assert.equal(states.filter((x) => x === "late").length, all.length - 2);
  });

  test("the same reply sent several times at once counts once", async () => {
    const { s, started, view, open } = await setup();
    await s.ask(started[0]);
    const { code } = (await open())[0];
    const out = await Promise.all([1, 2, 3].map(() => s.reply(code, { answer: "yes" })));
    assert.deepEqual(out.map((o) => o.state), ["yes", "yes", "yes"]);
    assert.equal((await view()).accepted, 1);
  });

  test("a workflow retry does not message anyone twice", async () => {
    const { s, run, started } = await setup();
    await Promise.all([s.ask(started[0]), s.ask(started[0])]);
    const names = (await s.inbox(run)).messages.map((m) => m.name);
    assert.equal(new Set(names).size, names.length);
  });

  test("a recent donation elsewhere rests the donor instead of counting", async () => {
    const { s, started, view, open, donor } = await setup();
    await s.ask(started[0]);
    const m = (await open()).find((x) => x.name === "Meera");
    const lastDonation = addDays(indiaDate(Date.now()), -20);
    const out = await s.reply(m.code, { answer: "yes", lastDonation });
    assert.deepEqual([out.state, out.restUntil], ["resting", addDays(lastDonation, 120)]);
    assert.equal((await view()).accepted, 0);
    assert.equal((await donor("Meera")).reason.code, "resting");
  });

  test("bad dates and answers are refused", async () => {
    const { s, started, open } = await setup();
    await s.ask(started[0]);
    const { code } = (await open())[0];
    for (const body of [{}, { answer: "maybe" }, { answer: "yes", lastDonation: "2999-01-01" }, { answer: "yes", lastDonation: "x" }]) {
      await assert.rejects(s.reply(code, body), { status: 400 });
    }
    await assert.rejects(s.reply(`${code}x`, { answer: "yes" }), { status: 404 });
  });

  test("cancelling stops everything", async () => {
    const { s, run, id, started, view, open } = await setup();
    const state = await s.ask(started[0]);
    const [a, b] = await open();
    await s.reply(a.code, { answer: "yes" });
    await s.cancelRequest(run, id);
    assert.equal((await s.ask({ ...state, wave: 2 })).done, true);
    assert.equal((await s.reply(b.code, { answer: "yes" })).state, "late");
    assert.equal((await s.getAlert(a.code)).state, "ended");
    const v = await view();
    assert.deepEqual([v.status, v.accepted, v.counts.asked], ["cancelled", 1, 3]);
  });

  test("when nobody is left the request says so, but a late yes still helps", async () => {
    const { s, started, view, run } = await setup();
    let state = started[0];
    for (let i = 0; i < 12 && !state.done; i++) {
      state = await s.ask(state);
      if (!state.done) state = await s.check(state);
    }
    assert.equal((await view()).status, "none_left");
    const { messages } = await s.inbox(run);
    assert.ok(messages.some((m) => m.group === "O-"), "O- donors are asked in the end");
    assert.equal((await s.reply(messages[0].code, { answer: "yes" })).state, "yes");
    assert.equal((await view()).accepted, 1);
  });

  test("a missed alert is noted once and cleared by any reply", async () => {
    const { s, started, open, donor } = await setup();
    const state = await s.ask(started[0]);
    await s.check(state);
    await s.check(state);
    assert.equal((await donor("Asha")).missed, 1);
    await s.reply((await open()).find((m) => m.name === "Asha").code, { answer: "no" });
    assert.equal((await donor("Asha")).missed, 0);
  });

  test("donations rest the donor and close the request; no-shows restart asking", async () => {
    const { s, run, id, started, view, open, donor } = await setup();
    await s.ask(started[0]);
    for (const m of await open()) await s.reply(m.code, { answer: "yes" });
    assert.equal((await view()).status, "enough");
    const [a, b, c] = (await view()).coming;
    await s.recordArrival(run, id, { donorId: a.donorId, outcome: "donated" });
    assert.equal((await donor(a.name)).reason.code, "resting");
    await assert.rejects(s.recordArrival(run, id, { donorId: a.donorId, outcome: "donated" }), { status: 409 });

    await s.recordArrival(run, id, { donorId: b.donorId, outcome: "no-show" });
    assert.equal(started.length, 1, "the spare covers one no-show");
    await s.recordArrival(run, id, { donorId: c.donorId, outcome: "no-show" });
    assert.equal(started.length, 2);
    assert.equal((await view()).status, "asking");

    await s.ask(started[1]);
    const m = (await open())[0];
    await s.reply(m.code, { answer: "yes" });
    const d = (await view()).coming.find((x) => x.name === m.name);
    await s.recordArrival(run, id, { donorId: d.donorId, outcome: "donated" });
    assert.equal((await view()).status, "closed");
  });

  test("two demos do not affect each other", async () => {
    const one = await setup(), two = await setup();
    await one.s.ask(one.started[0]);
    assert.equal((await two.view()).counts.asked, 0);
    assert.equal((await two.donor("Asha")).reason, null);
    await assert.rejects(two.s.getRequest(two.run, one.id), { status: 404 });
  });

  test("real messages need the team key, and go to one person", async () => {
    const sent = [];
    const notify = async (m) => void sent.push(m);
    const plain = await setup({ notify, teamKey: "k" });
    await plain.s.ask(plain.started[0]);
    assert.equal(sent.length, 0);
    await assert.rejects(plain.s.createDemo({ key: "wrong" }), { status: 403 });
    const team = await setup({ notify, teamKey: "k", demo: { key: "k" } });
    await team.s.ask(team.started[0]);
    assert.equal(sent.length, 1);
  });

  test("if the real message cannot be sent, it is not blamed on the donor and is tried once", async () => {
    let tries = 0;
    const notify = async () => { tries++; throw new Error("n8n is down"); };
    const { s, started, view, donor } = await setup({ notify, teamKey: "k", demo: { key: "k" } });
    await s.ask(started[0]);
    assert.equal(tries, 1);
    const asha = await donor("Asha");
    assert.notEqual(asha.reason?.code, "bad-number");
    const v = await view();
    assert.equal(v.counts.asked, 2);
    assert.match(v.events[0].text, /real message could not be sent/);
  });

  test("the history explains why O- donors are asked last", async () => {
    const { s, started, view } = await setup({ group: "O+" });
    let state = await s.ask(started[0]);
    while (!state.done) state = await s.ask(await s.check(state));
    const asked = (await view()).events.map((e) => e.text).filter((t) => t.startsWith("Asked")).reverse();
    const last = asked.findIndex((t) => t.includes("O−"));
    assert.ok(last > 0, asked.join(" / "));
    asked.forEach((t, i) => assert.equal(/O− donors? within \d+ km, kept until last because O− is scarce/.test(t), i >= last, t));

    const own = await setup({ group: "O-" });
    await own.s.ask(own.started[0]);
    assert.doesNotMatch((await own.view()).events[0].text, /kept until last/);
  });

  test("a donor who said yes can withdraw: the place is freed, and asking restarts only when needed", async () => {
    const { s, run, id, started, view, open } = await setup();
    let state = await s.ask(started[0]);
    const yes = [];
    while ((await view()).status === "asking") {
      const [m] = await open();
      if (m) { await s.reply(m.code, { answer: "yes" }); yes.push(m); } else state = await s.ask(await s.check(state));
    }
    assert.equal((await view()).accepted, 3);

    // The spare covers the first one. Pressing several times at once counts once.
    const results = await Promise.all([1, 2, 3].map(() => s.withdraw(yes[0].code)));
    assert.deepEqual(results.map((r) => r.state), ["withdrew", "withdrew", "withdrew"]);
    let v = await view();
    assert.deepEqual([v.status, v.accepted, started.length], ["enough", 2, 1]);
    assert.equal(v.events.filter((e) => e.text === `${yes[0].name} can no longer come`).length, 1);

    // Two donors for two units: losing one means asking again, but never the same person.
    await s.withdraw(yes[1].code);
    v = await view();
    assert.deepEqual([v.status, v.accepted, started.length], ["asking", 1, 2]);
    await s.ask(started[1]);
    assert.ok(!(await open()).some((m) => [yes[0].code, yes[1].code].includes(m.code) || m.name === yes[0].name));
    await assert.rejects(s.recordArrival(run, id, { donorId: yes[0].code.split("~")[2], outcome: "donated" }), { status: 409 });
  });

  test("only a yes can be withdrawn, and not after giving blood or the request ending", async () => {
    const { s, run, id, started, open } = await setup();
    await s.ask(started[0]);
    const [a, b, c] = await open();
    await assert.rejects(s.withdraw(a.code), { status: 409 });
    await s.reply(a.code, { answer: "no" });
    await assert.rejects(s.withdraw(a.code), { status: 409 });
    await assert.rejects(s.withdraw(`${b.code}x`), { status: 404 });
    await s.reply(b.code, { answer: "yes" });
    await s.recordArrival(run, id, { donorId: b.code.split("~")[2], outcome: "donated" });
    assert.equal((await s.withdraw(b.code)).state, "donated");
    await s.reply(c.code, { answer: "yes" });
    await s.cancelRequest(run, id);
    assert.equal((await s.withdraw(c.code)).state, "ended");
  });

  test("sending the same request again after a lost answer does not make a second one", async () => {
    const { s, run, id } = await setup({ confirm: false });
    const body = { group: "O+", units: 1, hospitalId: "city", hours: 6, key: "a-key-from-the-form-1" };
    const ids = (await Promise.all([1, 2, 3].map(() => s.createRequest(run, body)))).map((r) => r.id);
    ids.push((await s.createRequest(run, body)).id);
    assert.equal(new Set(ids).size, 1);
    assert.equal((await s.getRequest(run, ids[0])).events.length, 1);

    const changed = (await s.createRequest(run, { ...body, group: "O-" })).id; // never answer with the wrong details
    assert.equal((await s.getRequest(run, changed)).group, "O-");
    const newForm = (await s.createRequest(run, { ...body, key: "a-key-from-the-form-2" })).id;
    assert.equal(new Set([id, ids[0], changed, newForm]).size, 4);
    assert.equal((await s.overview(run)).requests.length, 4);
  });

  test("a confirmed number makes a paused donor ready", async () => {
    const { s, run, donor } = await setup();
    const kavita = await donor("Kavita");
    assert.equal(kavita.reason.code, "bad-number");
    await s.confirmNumber(run, kavita.id);
    assert.equal((await donor("Kavita")).reason, null);
  });

  test("names stay hidden until a donor says yes, and bad web requests are refused", async () => {
    const { s, run, id, started } = await setup();
    await s.ask(started[0]);
    const route = createRouter(s);
    const get = (path) => route({ method: "GET", path });
    const res = await get(`/runs/${run}/requests/${id}`);
    assert.equal(res.status, 200);
    assert.ok(!JSON.stringify(res.body).includes("Asha"));
    assert.equal((await get("/runs/nope")).status, 404);
    assert.equal((await get("/runs/%E0%A4%A")).status, 404);
    const post = (body) => route({ method: "POST", path: `/runs/${run}/requests`, body });
    assert.equal((await post("{oops")).status, 400);
    assert.equal((await post("null")).status, 400);
    assert.equal((await post(JSON.stringify({ group: "C+", units: 2, hospitalId: "city", hours: 12 }))).status, 400);
    assert.equal((await post(JSON.stringify({ group: "B-", units: 99, hospitalId: "city", hours: 12 }))).status, 400);
  });
});
