// The full request flow. Runs in memory, and also on real DynamoDB Local when
// DYNAMO_ENDPOINT is set (see README).
import { test, before, describe } from "node:test";
import assert from "node:assert/strict";
import { createRouter } from "../src/http.mjs";
import { createService } from "../src/service.mjs";
import { indiaDate, addDays } from "../src/domain.mjs";
import { memoryStore } from "../src/store-memory.mjs";

// The hospital's own work needs a sign-in, even in the public demo. Unless a test says who is
// looking, it acts as City Hospital staff.
const STAFF = { hospitals: ["city"] };
const asStaff = (s) => {
  for (const [name, at] of [["listDonors", 2], ["createBridge", 2], ["getBridge", 2], ["changeTurn", 3], ["addMember", 3], ["results", 1]]) {
    const plain = s[name];
    s[name] = (...args) => { if (args[at] == null) args[at] = STAFF; return plain(...args); };
  }
  return s;
};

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
    const s = asStaff(createService({ store, startWaves: async (i) => void started.push(i), ...options }));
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
    const { s, run, id, started, view } = await setup({ group: "O+" });
    await s.askAnyway(run, id); // O+ is in stock at a blood centre, so the hospital chooses to ask donors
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

  const today = indiaDate(Date.now());
  const inDays = (n) => addDays(today, n);
  const ME = { name: "Tara", group: "B-", sex: "F", birthYear: 1995, km: 2, maxKm: 25, lastDonation: null, weightOk: true, consent: true };

  test("plan ahead: dates are checked, and donors who will be rested in time can be asked", async () => {
    const { s, run, started, donor } = await setup();
    const planned = { group: "B-", units: 1, hospitalId: "city" };
    for (const date of [inDays(2), inDays(31), "2027-02-30", "soon", 5]) await assert.rejects(s.createRequest(run, { ...planned, date }), { status: 400 });

    const { id } = await s.createRequest(run, { ...planned, date: inDays(12) }); // blood is given by day 10
    let v = await s.getRequest(run, id);
    assert.equal(v.giveBy, inDays(10));
    assert.ok(v.neededBy.startsWith(inDays(12)));
    const list = async (request) => (await s.listDonors(run, request)).donors;
    // Lata gave 100 days ago and needs 120, so she is ready on day 20. Not in time for this one.
    assert.equal((await list(id)).find((d) => d.name === "Lata").reason.code, "resting");
    const later = (await s.createRequest(run, { ...planned, date: inDays(25) })).id;
    assert.equal((await list(later)).find((d) => d.name === "Lata").reason, null);
    assert.equal((await donor("Lata")).reason.code, "resting", "an emergency still cannot use her");

    // She can say yes now, is told when to come, and cannot be recorded or leave home before that.
    await s.confirmRequest(run, later);
    let state = await s.ask(started.at(-1)), lata;
    for (let i = 0; i < 4 && !lata; i++) {
      lata = (await s.inbox(run)).messages.find((m) => m.name === "Lata");
      if (!lata) state = await s.ask(await s.check(state));
    }
    const a = await s.reply(lata.code, { answer: "yes" });
    assert.deepEqual([a.state, a.giveBy, a.giveFrom], ["yes", inDays(23), inDays(20)]);
    await assert.rejects(s.onWay(lata.code), { status: 409 });
    v = await s.getRequest(run, later);
    await assert.rejects(s.recordArrival(run, later, { donorId: v.coming[0].donorId, outcome: "donated" }), { status: 409, message: /still resting/ });
  });

  test("on the way: shown once, only after a yes, and a donation gives a certificate date", async () => {
    const { s, run, id, started, view, open } = await setup();
    await s.ask(started[0]);
    const { code, name } = (await open())[0];
    await assert.rejects(s.onWay(code), { status: 409 });
    await s.reply(code, { answer: "yes" });
    const out = await Promise.all([1, 2, 3].map(() => s.onWay(code)));
    assert.ok(out.every((x) => x.onWay && x.state === "yes"));
    const v = await view();
    assert.equal(v.coming[0].onWay, true);
    assert.equal(v.events.filter((e) => e.text === `${name} is on the way`).length, 1);
    await s.recordArrival(run, id, { donorId: v.coming[0].donorId, outcome: "donated" });
    const done = await s.getAlert(code);
    assert.deepEqual([done.state, done.settledOn], ["donated", today]);
    const gone = (await open())[0].code;
    await s.reply(gone, { answer: "yes" });
    await s.withdraw(gone);
    await assert.rejects(s.onWay(gone), { status: 409 });
  });

  async function chatting(who = "Asha", options = {}) {
    const x = await setup(options);
    await x.s.ask(x.started[0]);
    const { code } = (await x.open()).find((m) => m.name === who);
    const say = async (...pairs) => { let out; for (const [step, value] of pairs) out = await x.s.chat(code, { step, value }); return out; };
    return { ...x, code, say };
  }
  const READY = [["start", "yes"], ["group", "B-"], ["weight", 62], ["recent", "no"]];

  test("WhatsApp: the needed questions come first, and the place is saved before the optional ones", async () => {
    const { s, code, say, view } = await chatting();
    assert.equal((await s.getChat(code)).step, "start");
    assert.equal((await say(...READY)).step, "illness");
    assert.equal((await view()).accepted, 0);
    const out = await say(["illness", "no"]);
    assert.deepEqual([out.state, out.step], ["yes", "levels"]);
    assert.equal((await view()).accepted, 1);
    for (const bad of [{ haemoglobin: 130 }, { platelets: "many" }, { wbc: -1 }]) await assert.rejects(say(["levels", bad]), { status: 400 });
    await say(["levels", { haemoglobin: 13.2, platelets: null }]);
    assert.equal((await say(["certificate", true])).step, "end");
    const [c] = (await view()).coming;
    assert.deepEqual([c.levels, c.certificate, c.groupUnsure], [{ haemoglobin: 13.2 }, true, false]);
    await s.withdraw(code);
    assert.deepEqual([(await view()).coming[0].levels, (await view()).coming[0].certificate], [null, false]);
  });

  test("WhatsApp: optional answers can be skipped, and old or repeated buttons change nothing", async () => {
    const { s, code, say, view } = await chatting();
    await Promise.all([1, 2, 3].map(() => s.chat(code, { step: "start", value: "yes" })));
    assert.equal((await s.getChat(code)).log.length, 1);
    assert.equal((await say(["illness", "no"])).step, "group", "questions cannot be jumped over");
    await say(...READY.slice(1));
    await Promise.all([1, 2, 3].map(() => s.chat(code, { step: "illness", value: "centre" })));
    assert.equal((await view()).accepted, 1);
    const out = await say(["start", "no"], ["levels", null], ["certificate", false]);
    assert.deepEqual([out.step, out.state, (await view()).accepted], ["end", "yes", 1]);
    assert.equal((await view()).coming[0].levels, null);
  });

  test("WhatsApp: each reason to stop is polite, keeps the place free, and stops needless messages", async () => {
    const cases = [
      [[["start", "no"]], "no", null], [[["start", "yes"], ["group", "A+"]], "group", "group"],
      [[...READY.slice(0, 2), ["weight", 44]], "weight", "weight"], [[...READY, ["illness", "yes"]], "private", "paused"],
    ];
    for (const [answers, end, reason] of cases) {
      const { s, run, id, say, view } = await chatting();
      const out = await say(...answers);
      assert.deepEqual([out.state, out.step, out.end], ["no", "end", end]);
      assert.equal((await view()).accepted, 0);
      const row = (await s.listDonors(run, reason === "group" ? undefined : id)).donors.find((d) => d.name === "Asha");
      if (reason === "group") assert.equal(row.group, "A+");
      else if (reason) assert.equal(row.reason.code, reason);
    }
    // What was said about illness is written nowhere.
    const { s, run, code, say, donor } = await chatting();
    await say(...READY, ["illness", "yes"]);
    assert.equal((await s.getChat(code)).end, null);
    assert.equal((await donor("Asha")).reason.text, "Paused by the donor");
    assert.ok(!/illness"?,"said|private/.test(JSON.stringify(await store.list(`RUN#${run}`))));
  });

  test("WhatsApp: women rest 120 days and men 90, and wrong answers are refused", async () => {
    const asha = await chatting("Asha"), ravi = await chatting("Ravi");
    assert.deepEqual([(await asha.s.getChat(asha.code)).restDays, (await ravi.s.getChat(ravi.code)).restDays], [120, 90]);
    const hundred = addDays(today, -100);
    const a = await asha.say(...READY.slice(0, 3), ["recent", hundred]);
    assert.deepEqual([a.state, a.step, a.restUntil], ["resting", "end", addDays(hundred, 120)]);
    assert.equal((await ravi.say(...READY.slice(0, 3), ["recent", hundred])).step, "illness");
    const { say } = await chatting();
    await assert.rejects(say(["start", "maybe"]), { status: 400 });
    await assert.rejects(say(["start", "yes"], ["group", "C"]), { status: 400 });
    await assert.rejects(say(["group", "unsure"], ["weight", "62"]), { status: 400 });
    await assert.rejects(say(["weight", 62], ["recent", inDays(1)]), { status: 400 });
  });

  test("WhatsApp: someone who finishes after enough donors said yes is thanked, not counted", async () => {
    const { s, code, say, open, view } = await chatting("Asha", { units: 1 });
    await say(...READY);
    for (const m of (await open()).filter((x) => x.code !== code).slice(0, 2)) await s.reply(m.code, { answer: "yes" });
    const out = await s.chat(code, { step: "illness", value: "no" });
    assert.deepEqual([out.state, out.step, (await view()).accepted], ["late", "end", 2]);
  });

  test("joining: only complete, allowed answers are kept, and sending twice adds one donor", async () => {
    const { s, run } = await setup({ confirm: false });
    const bad = [{ name: "" }, { name: "<b>x</b>" }, { name: "98765 43210" }, { group: "C" }, { sex: "" }, { birthYear: Number(today.slice(0, 4)) - 15 }, { birthYear: 1940 },
      { birthYear: "1995" }, { km: 3 }, { maxKm: 500 }, { lastDonation: inDays(1) }, { weightOk: false }, { consent: false }, { consent: "yes" }];
    for (const b of bad) await assert.rejects(s.join(run, { ...ME, ...b }), { status: 400 }, JSON.stringify(b));
    const body = { ...ME, name: "  तारा ", key: "join-key-000000001" };
    const codes = (await Promise.all([1, 2, 3].map(() => s.join(run, body)))).map((x) => x.code);
    assert.equal(new Set(codes).size, 1);
    const { donors } = await s.listDonors(run);
    assert.equal(donors.filter((d) => d.joined).length, 1);
    assert.equal((await s.getMe(codes[0])).name, "तारा");
    assert.ok(!JSON.stringify(donors).includes(codes[0].split("~")[2]), "the private link is never listed");
    await assert.rejects(s.getMe(`${codes[0]}x`), { status: 404 });
    await assert.rejects(s.getMe(`${run}~d01~undefined`), { status: 404 });
    await assert.rejects(s.getMe(`${run}~d01~`), { status: 404 });
  });

  test("a joined donor is asked, can pause, and is never asked while paused", async () => {
    const { s, run, id, started, view } = await setup({ confirm: false });
    const { code } = await s.join(run, ME);
    assert.equal((await s.changeMe(code, { paused: true })).reason.code, "paused");
    await s.confirmRequest(run, id);
    await s.ask(started[0]);
    assert.equal((await s.getMe(code)).messages.length, 0);
    assert.equal((await s.changeMe(code, { paused: false, maxKm: 5 })).maxKm, 5);
    await assert.rejects(s.changeMe(code, { maxKm: 7 }), { status: 400 });
    await s.ask({ ...started[0], wave: 2 });
    const [m] = (await s.getMe(code)).messages;
    assert.equal(m.said, null);
    await s.reply(m.code, { answer: "yes" });
    assert.equal((await s.getMe(code)).messages[0].said, "yes");
    assert.ok((await view()).coming.some((c) => c.name === "Tara"));
  });

  test("deleting a donor frees their place and removes their name everywhere", async () => {
    const { s, run, id, started, view } = await setup({ units: 1 });
    const { code } = await s.join(run, ME);
    await s.ask(started[0]);
    const [m] = (await s.getMe(code)).messages;
    await s.reply(m.code, { answer: "yes" });
    await s.onWay(m.code);
    assert.equal((await view()).accepted, 1);
    assert.equal((await s.deleteMe(code)).deleted, true);
    const v = await view();
    assert.equal(v.accepted, 0);
    const kept = JSON.stringify(await store.list(`RUN#${run}`));
    assert.ok(!kept.includes("Tara") && !kept.includes(code.split("~")[2]));
    assert.ok(!JSON.stringify([v, await s.listDonors(run, id), await s.inbox(run)]).includes("Tara"));
    assert.ok(v.events.some((e) => e.text === "Former donor can no longer come"));
    await assert.rejects(s.getMe(code), { status: 404 });
    await assert.rejects(s.getAlert(m.code), { status: 404 });
    await s.ask({ ...started[0], wave: 2 }); // asking still works afterwards
    assert.ok(!JSON.stringify(await s.inbox(run)).includes("Former"));
  });

  async function bridged(options = {}) {
    const x = await setup({ confirm: false });
    const { id } = await x.s.createBridge(x.run, { group: "B+", hospitalId: "city", everyDays: 20, firstDate: inDays(7), ...options });
    const look = () => x.s.getBridge(x.run, id);
    const act = (action, turn, donorId = turn.donor?.id) => x.s.changeTurn(x.run, id, { action, date: turn.date, donorId });
    return { ...x, bridge: id, look, act };
  }

  test("Blood Bridge: six turns are covered, and nobody gives before their rest ends", async () => {
    const { s, run, look, act } = await bridged();
    let b = await look();
    assert.ok(b.members.length >= 8 && b.members.length <= 10, `${b.members.length} members`);
    assert.deepEqual(b.turns.map((t) => t.date), [0, 1, 2, 3, 4, 5].map((i) => inDays(7 + 20 * i)));
    assert.equal(b.turns[0].giveBy, inDays(5));
    assert.ok(b.turns.every((t) => t.donor));

    const sex = new Map((await store.list(`RUN#${run}`)).filter((r) => r.sk.startsWith("DONOR#")).map((d) => [d.id, d.sex]));
    const gave = new Map();
    for (let i = 0; i < 12; i++) { // most of a year of turns
      b = await look();
      const t = b.turns.find((x) => x.next);
      assert.ok(t.donor, `turn ${i} has a donor`);
      const before = gave.get(t.donor.id);
      if (before) assert.ok(t.giveBy >= addDays(before, sex.get(t.donor.id) === "M" ? 90 : 120), t.donor.name);
      gave.set(t.donor.id, t.giveBy);
      await act("donated", t);
    }
    b = await look();
    assert.equal(b.turns.filter((t) => t.done).length, 12);
    assert.equal(b.turns.filter((t) => !t.done).length, 6);
  });

  test("Blood Bridge: when someone cannot come the backup steps in, and earlier turns stay the same", async () => {
    const { look, act } = await bridged();
    const b = await look(), third = b.turns[2];
    const after = await act("skip", third);
    assert.equal(after.turns[2].donor.id, third.backup.id);
    assert.deepEqual(after.turns.slice(0, 2), b.turns.slice(0, 2));
    assert.deepEqual((await act("skip", third)).turns, after.turns, "pressing twice changes nothing");
    await assert.rejects(act("donated", after.turns[1]), { status: 409, message: /earlier/ });
    await assert.rejects(act("skip", after.turns[0], third.donor.id === after.turns[0].donor.id ? "d99" : third.donor.id), { status: 409 });
    const done = await Promise.all([1, 2, 3].map(() => act("donated", after.turns[0])));
    assert.ok(done.every((x) => x.turns.filter((t) => t.done).length === 1));
  });

  test("Blood Bridge: if the whole group is out, an ordinary planned request asks others", async () => {
    const { s, run, look, act, started } = await bridged();
    let t = (await look()).turns[0];
    for (let i = 0; i < 12 && t.donor; i++) t = (await act("skip", t)).turns[0];
    assert.deepEqual([t.donor, t.canAsk], [null, true]);
    const [x] = await Promise.all([act("ask", t), act("ask", t)]);
    const { id } = x.turns[0].request;
    assert.equal((await s.overview(run)).requests.filter((r) => r.giveBy).length, 1);
    await s.confirmRequest(run, id);
    await s.ask(started.at(-1));
    const members = new Set((await look()).members.map((m) => m.name));
    const { messages } = await s.inbox(run);
    assert.ok(messages.length && messages.every((m) => !members.has(m.name)), "people saved for later turns are not used");
    await s.reply(messages[0].code, { answer: "yes" });
    const donorId = (await s.getRequest(run, id)).coming[0].donorId;
    await s.recordArrival(run, id, { donorId, outcome: "donated" });
    assert.equal((await look()).turns[0].done, true);
  });

  test("Blood Bridge: members are saved from emergencies, and a pause or deletion moves the turn", async () => {
    const { s, run, bridge, look } = await bridged({ group: "AB-" });
    const first = (await look()).turns[0].donor;
    assert.equal((await s.listDonors(run)).donors.find((d) => d.id === first.id).reason.code, "bridge");
    await s.join(run, { ...ME, name: "Once", group: "AB-" }); // did not offer to take turns
    const { code } = await s.join(run, { ...ME, group: "AB-", regular: true });
    let b = await look();
    assert.deepEqual(b.canAdd.map((d) => d.name), ["Tara"]);
    await assert.rejects(s.addMember(run, bridge, { donorId: "d01" }), { status: 409 });
    const add = () => s.addMember(run, bridge, { donorId: b.canAdd[0].id });
    b = (await Promise.all([add(), add()]))[0];
    assert.equal(b.members.filter((m) => m.name === "Tara").length, 1);
    assert.ok(b.members.some((m) => m.name === "Tara"));
    const mine = (await s.getMe(code)).turns;
    assert.ok(mine.length > 0);
    assert.equal((await s.skipMyTurn(code, mine[0])).turns.some((t) => t.date === mine[0].date), false);
    await s.changeMe(code, { paused: true });
    assert.ok(!(await look()).turns.some((t) => t.donor?.name === "Tara"));
    await s.deleteMe(code);
    assert.ok(!JSON.stringify(await look()).includes("Tara"));
  });

  test("Blood Bridge: bad details are refused, and sending twice makes one group", async () => {
    const { s, run } = await setup({ confirm: false });
    const good = { group: "B+", hospitalId: "city", everyDays: 20, firstDate: inDays(7), key: "bridge-key-00000001" };
    for (const b of [{ group: "?" }, { hospitalId: "x" }, { everyDays: 1 }, { firstDate: inDays(1) }, { firstDate: null }]) {
      await assert.rejects(s.createBridge(run, { ...good, ...b }), { status: 400 });
    }
    const ids = await Promise.all([1, 2, 3].map(() => s.createBridge(run, good)));
    assert.equal(new Set(ids.map((x) => x.id)).size, 1);
    assert.equal((await s.overview(run)).bridges.length, 1);
  });

  test("results count only what happened in this demo", async () => {
    let clock = Date.now();
    const { s, run, id, started, open } = await setup({ units: 1, now: () => clock });
    assert.deepEqual((await s.results(run)).totals, { asked: 0, saidYes: 0, came: 0, didNotCome: 0, fromStock: 0 });
    await s.ask(started[0]);
    const all = await open();
    clock += 30_000;
    await s.reply(all[0].code, { answer: "yes" });
    clock += 60_000;
    await s.reply(all[1].code, { answer: "yes" });
    const [a, b] = (await s.getRequest(run, id)).coming;
    await s.recordArrival(run, id, { donorId: a.donorId, outcome: "no-show" });
    await s.recordArrival(run, id, { donorId: b.donorId, outcome: "donated" });
    const r = await s.results(run);
    assert.deepEqual(r.totals, { asked: all.length, saidYes: 2, came: 1, didNotCome: 1, fromStock: 0 });
    assert.deepEqual([r.requests[0].firstYes, r.requests[0].enough], [30, 90]);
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
