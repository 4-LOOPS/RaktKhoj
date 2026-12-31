// Bombay (Oh) blood: only Bombay donors, asked all at once and from far away, and never used for anyone else.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CAN_ASK, GROUPS, HOSPITALS, RARE, nextDonors } from "../src/domain.mjs";
import { createService } from "../src/service.mjs";
import { memoryStore } from "../src/store-memory.mjs";

test("ordinary groups never ask Bombay donors, and Bombay patients are asked only Bombay donors", () => {
  for (const g of GROUPS) for (const r of RARE) assert.equal(CAN_ASK[g].includes(r), false, `${r} to ${g}`);
  assert.deepEqual(CAN_ASK["Oh+"], ["Oh+", "Oh-"]);
  assert.deepEqual(CAN_ASK["Oh-"], ["Oh-"]);
});

test("a Bombay request starts at the widest distance and may reach 300 km", () => {
  const h = HOSPITALS[0];
  const donor = (id, group, km) => ({ id, group, sex: "M", birthYear: 1990, lat: h.lat + km / 111.2, lon: h.lon, maxKm: 300,
    weightOk: true, consent: true, numberStatus: "ok", missed: 0, openRequest: null, lastAskedAt: null, lastDonation: null });
  const donors = [donor("near-o", "O+", 2), donor("far", "Oh+", 140), donor("near", "Oh-", 30), donor("too-far", "Oh+", 320)];
  const { list, radius } = nextDonors(donors, { group: "Oh+", units: 1, hospital: h }, new Set(), 1, Date.now());
  assert.equal(radius, 300);
  assert.deepEqual(list.map((c) => c.donor.id).sort(), ["far", "near"]);
});

async function demo(group = "O+") {
  const started = [];
  const s = createService({ store: memoryStore(), startWaves: async (i) => void started.push(i) });
  const { run } = await s.createDemo();
  const { id } = await s.createRequest(run, { group, units: 1, hospitalId: "city", hours: 12 });
  return { s, run, id, started, view: () => s.getRequest(run, id) };
}

test("the hospital marks Bombay before confirming, then every Bombay donor is asked at once", async () => {
  const { s, run, id, started, view } = await demo();
  await assert.rejects(s.createRequest(run, { group: "Oh+", units: 1, hospitalId: "city", hours: 12 }), { status: 400 }); // not from the family's form
  await s.markBombay(run, id);
  let v = await view();
  assert.equal(v.group, "Oh+");
  assert.equal(v.rare, true);
  assert.equal(v.events[0].text, "Lab confirmed the Bombay (Oh) group. Only Bombay donors will be asked");
  await assert.rejects(s.markBombay(run, id), { status: 400 }); // already Oh, not O

  await s.confirmRequest(run, id);
  v = await view();
  assert.equal(v.status, "asking"); // no blood centre holds Bombay blood
  await s.ask(started[0]);
  v = await view();
  assert.equal(v.counts.asked, 2);
  assert.equal(v.radius, 300);
  assert.match(v.events[0].text, /^Asked 2 donors within 300 km$/);
  const names = (await s.inbox(run)).messages.map((m) => m.name).sort();
  assert.deepEqual(names, ["Anahita", "Rustom"]);
});

test("only an O request that is still waiting can be marked", async () => {
  const b = await demo("B-");
  await assert.rejects(b.s.markBombay(b.run, b.id), { status: 400 });
  const o = await demo("O-");
  await o.s.confirmRequest(o.run, o.id);
  await assert.rejects(o.s.markBombay(o.run, o.id), { status: 409 });
});

test("a donor can join with a Bombay group, and ordinary O+ requests never reach Bombay donors", async () => {
  const { s, run, id, started } = await demo("O+");
  const { code } = await s.join(run, { name: "Hormaz", group: "Oh+", sex: "M", birthYear: 1990, km: 2, maxKm: 50, lastDonation: null, weightOk: true, consent: true });
  assert.equal((await s.getMe(code)).group, "Oh+");
  await s.confirmRequest(run, id);
  await s.askAnyway(run, id);
  let state = await s.ask(started[0]);
  for (let i = 0; i < 20 && !state.done; i++) state = await s.ask(await s.check(state));
  const asked = (await s.inbox(run)).messages.map((m) => m.name);
  for (const name of ["Hormaz", "Rustom", "Anahita"]) assert.equal(asked.includes(name), false, name);
});
