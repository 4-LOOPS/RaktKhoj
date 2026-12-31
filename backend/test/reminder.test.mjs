// "You can give again": planned when a donation is recorded, sent once, and never to someone who left.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, indiaDate } from "../src/domain.mjs";
import { createService } from "../src/service.mjs";
import { memoryStore } from "../src/store-memory.mjs";
import { notice } from "../src/telegram.mjs";

const ME = { name: "Tara", group: "B-", sex: "F", birthYear: 1995, km: 2, maxKm: 25, lastDonation: null, weightOk: true, consent: true };

async function setup() {
  const store = memoryStore(), planned = [], removed = [], told = [];
  let time = Date.now();
  const s = createService({
    store, startWaves: async () => {}, now: () => time, reminderSeconds: 120,
    schedule: async (x) => void planned.push(x), unschedule: async (x) => void removed.push(x), tell: async (x) => void told.push(x),
  });
  const { run } = await s.createDemo();
  const { code: me } = await s.join(run, ME);
  const { id } = await s.createRequest(run, { group: "B-", units: 1, hospitalId: "city", hours: 12 });
  await s.confirmRequest(run, id);
  await s.ask({ run, requestId: id, wave: 1, starts: 1 });
  const mine = (await s.inbox(run)).messages.find((m) => m.name === "Tara");
  await s.reply(mine.code, { answer: "yes" });
  const donorId = me.split("~")[1];
  return { store, s, run, id, me, alert: mine.code, donorId, planned, removed, told, later: (ms) => { time += ms; } };
}

test("a donation plans one reminder for the end of the rest time, sent 2 minutes later in the demo", async () => {
  const { s, run, id, me, alert, donorId, planned, told } = await setup();
  assert.equal((await s.getAlert(alert)).reminder, null);
  await s.recordArrival(run, id, { donorId, outcome: "donated" });
  assert.equal(planned.length, 1);
  assert.equal(planned[0].donorId, donorId);
  assert.equal(Date.parse(planned[0].at) - Date.now() > 110_000, true);
  const on = addDays(indiaDate(Date.now()), 120); // women rest 120 days
  assert.deepEqual((await s.getAlert(alert)).reminder, { on, sent: false, telegram: false });
  assert.deepEqual((await s.getMe(me)).reminder, { on, sent: false, telegram: false });

  assert.deepEqual(await s.remind({ run, donorId }), { sent: true });
  assert.deepEqual(await s.remind({ run, donorId }), { sent: false }); // a schedule that runs twice sends once
  assert.equal((await s.getAlert(alert)).reminder.sent, true);
  assert.equal(told.length, 0); // no Telegram connected, so nothing goes out
});

test("only a connected Telegram gets the message, and a paused donor gets nothing", async () => {
  const a = await setup();
  await a.store.transact([{ pk: `RUN#${a.run}`, sk: `DONOR#${a.donorId}`, set: { telegram: "5551" } }]);
  await a.s.recordArrival(a.run, a.id, { donorId: a.donorId, outcome: "donated" });
  await a.s.remind({ run: a.run, donorId: a.donorId });
  assert.equal(a.told.length, 1);
  assert.equal(a.told[0].chat, "5551");
  assert.match(notice(a.told[0]), /^Thank you again for giving blood\. You can give blood again from \d+ \w+ 20\d\d\./);
  assert.match(notice(a.told[0]), /फिर रक्तदान कर सकते हैं/);

  const b = await setup();
  await b.store.transact([{ pk: `RUN#${b.run}`, sk: `DONOR#${b.donorId}`, set: { telegram: "5552" } }]);
  await b.s.recordArrival(b.run, b.id, { donorId: b.donorId, outcome: "donated" });
  await b.s.changeMe(b.me, { paused: true });
  assert.deepEqual(await b.s.remind({ run: b.run, donorId: b.donorId }), { sent: false });
  assert.equal(b.told.length, 0);
});

test("deleting yourself removes the reminder, and a late schedule finds nothing to send", async () => {
  const { s, run, id, me, donorId, removed, told } = await setup();
  await s.recordArrival(run, id, { donorId, outcome: "donated" });
  await s.deleteMe(me);
  assert.deepEqual(removed.map((x) => x.donorId), [donorId]);
  assert.deepEqual(await s.remind({ run, donorId }), { sent: false });
  assert.deepEqual(await s.remind({ run: "nothing-here-000", donorId }), { sent: false });
  assert.equal(told.length, 0);
});

test("a reminder that cannot be planned does not undo the donation", async () => {
  const store = memoryStore();
  const s = createService({ store, startWaves: async () => {}, schedule: async () => { throw new Error("scheduler is down"); } });
  const { run } = await s.createDemo();
  const { id } = await s.createRequest(run, { group: "B-", units: 1, hospitalId: "city", hours: 12 });
  await s.confirmRequest(run, id);
  await s.ask({ run, requestId: id, wave: 1, starts: 1 });
  const [m] = (await s.inbox(run)).messages;
  await s.reply(m.code, { answer: "yes" });
  const donorId = (await s.getRequest(run, id)).coming[0].donorId;
  const log = console.error; console.error = () => {};
  try { await s.recordArrival(run, id, { donorId, outcome: "donated" }); } finally { console.error = log; }
  assert.equal((await s.getRequest(run, id)).donated, 1);
});
