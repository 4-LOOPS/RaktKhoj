// Live mode: real places, hospital checks, permanent donors, honest delivery states.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createLive, ALL_PLACES } from "../src/live.mjs";
import { createService } from "../src/service.mjs";
import { createRouter } from "../src/http.mjs";
import { memoryStore } from "../src/store-memory.mjs";
import { donorGroupsFor, notEligible, screen } from "../src/rules.mjs";
import { cellsAround, geohash } from "../src/geo.mjs";

const GANGA_RAM = "h-way-158038115"; // Sir Ganga Ram Hospital, Delhi
const OTHER = "h-way-464265895"; // Saint Stephen's Hospital, Delhi
const BANK = ALL_PLACES.find((p) => p.kind === "bank" && p.city === "Delhi").id;
const hospital = ALL_PLACES.find((p) => p.id === GANGA_RAM);
const STAFF = { places: [GANGA_RAM], sub: "staff-1" };
const STRANGER = { places: [OTHER], sub: "staff-2" };
const BANK_STAFF = { places: [BANK], sub: "bank-1" };

function setup({ outreach = "inbox", pushStatus = 201 } = {}) {
  const store = memoryStore();
  let time = Date.parse("2027-01-01T06:00:00Z");
  const waves = [], pushed = [];
  const push = { send: async (sub, payload) => { pushed.push({ sub, payload }); return typeof pushStatus === "function" ? pushStatus(sub) : pushStatus; } };
  const live = createLive({ store, push, outreach, now: () => time, startWaves: async (w) => { waves.push(w); }, validSubscription: (x) => x });
  // Every request needs a signed-in account; most tests send as the same family.
  const send = live.createRequest;
  live.createRequest = (body, opts = {}) => send(body, { owner: { donor: "family-1", email: "f@example.test" }, ...opts });
  return { store, live, waves, pushed, later: (ms) => { time += ms; }, at: () => time };
}

const need = (extra = {}) => ({
  group: "B+", component: "red-cells", units: 1, hospitalId: GANGA_RAM, urgency: "now",
  neededBy: "2027-01-01T12:00:00Z", contactPhone: "+91 98100 00000", contactName: "Asha", patientRef: "rk", consent: true, ...extra,
});
const profile = (extra = {}) => ({
  name: "Ravi", birthDate: "1995-04-02", sex: "M", group: "B+", weightOk: true, place: { lat: hospital.lat + 0.01, lon: hospital.lon },
  maxKm: 10, city: "Delhi", consent: true, ...extra,
});
const donor = (n) => ({ donor: `donor-${n}`, email: `d${n}@example.test` });

test("real places come from OpenStreetMap, without invented phones or stock", async () => {
  const { live } = setup();
  const { places } = await live.nearby({ lat: hospital.lat, lon: hospital.lon, kind: "hospital", km: 5 });
  assert.equal(places[0].id, GANGA_RAM);
  assert.equal(places[0].phone, null);
  assert.equal(places[0].verified, false);
  const { banks } = await live.banksFor({ lat: hospital.lat, lon: hospital.lon, group: "B+", component: "red-cells" });
  assert.ok(banks.length > 0);
  assert.ok(banks.every((b) => b.state === "unknown" && b.units === null), "no stock is shown until a centre enters it");
  assert.equal((await live.searchPlaces({ q: "ganga ram" })).places[0].id, GANGA_RAM);
});

test("stock shows only what the centre entered, and goes stale", async () => {
  const { live, later } = setup();
  await assert.rejects(live.setStock(STAFF, BANK, { items: [{ component: "red-cells", group: "B+", units: 4 }] }), { status: 403 });
  await live.setStock(BANK_STAFF, BANK, { items: [{ component: "red-cells", group: "B+", units: 4 }] });
  const state = async (units = 2) => (await live.banksFor({ lat: hospital.lat, lon: hospital.lon, group: "B+", units, km: 50 })).banks.find((b) => b.id === BANK).state;
  assert.equal(await state(), "available");
  assert.equal(await state(6), "limited");
  await live.reserve(BANK_STAFF, BANK, { component: "red-cells", group: "B+", units: 4 });
  assert.equal(await state(), "unavailable");
  await live.reserve(BANK_STAFF, BANK, { component: "red-cells", group: "B+", units: 4, release: true });
  later(7 * 3600e3);
  assert.equal(await state(), "call");
  later(20 * 3600e3);
  assert.equal(await state(), "outdated");
  assert.ok((await live.stock(BANK_STAFF, BANK)).history.length >= 1);
});

test("a family request waits for the hospital, and only its link opens it", async () => {
  const { live, store } = setup();
  const { id, token } = await live.createRequest(need({ key: "k".repeat(20) }));
  const view = await live.track(id, token);
  assert.equal(view.status, "pending");
  assert.equal(view.hospital.id, GANGA_RAM);
  await assert.rejects(live.track(id, "wrong-token-value"), { status: 403 });
  await assert.rejects(live.createRequest(need({ key: "k".repeat(20) })), { status: 409 }, "the same request is not sent twice");
  // Nothing in live mode is stored under a demo run.
  assert.ok((await store.list(`LIVE#REQ#${id}`)).length > 0);
});

test("a request needs the basics and consent", async () => {
  const { live } = setup();
  await assert.rejects(live.createRequest(need({ consent: false })), { status: 400 });
  await assert.rejects(live.createRequest(need({ hospitalId: BANK })), { status: 400 });
  await assert.rejects(live.createRequest(need({ contactPhone: "12" })), { status: 400 });
  await assert.rejects(live.createRequest(need({ units: 0 })), { status: 400 });
});

test("one person cannot flood a hospital with requests", async () => {
  const { live } = setup();
  for (let i = 0; i < 5; i++) await live.createRequest(need({ contactPhone: `+9198100000${i}0` }), { ip: "1.2.3.4" });
  await assert.rejects(live.createRequest(need({ contactPhone: "+919810000099" }), { ip: "1.2.3.4" }), { status: 429 });
});

test("a shared link is read-only, hides private details, and can be revoked", async () => {
  const { live } = setup();
  const { id, token } = await live.createRequest(need());
  const { share } = await live.shareLink(id, token);
  const seen = await live.shared(id, share);
  assert.equal(seen.readOnly, true);
  assert.equal(seen.contactName, undefined);
  assert.equal(seen.patientRef, undefined);
  await live.revokeShares(id, token);
  await assert.rejects(live.shared(id, share), { status: 403 });
});

test("only the hospital's own staff can check a request", async () => {
  const { live } = setup();
  const { id } = await live.createRequest(need());
  await assert.rejects(live.staffView(STRANGER, id), { status: 403 });
  await assert.rejects(live.decide(STRANGER, id, { action: "approve" }), { status: 403 });
  const q = await live.queue(STAFF);
  assert.equal(q.waiting.length, 1);
  await assert.rejects(live.queue({ places: [], sub: "x" }), { status: 403 });
  assert.equal((await live.queue(STRANGER)).waiting.length, 0);
});

test("staff can ask for more information, then reject with a reason", async () => {
  const { live } = setup();
  const { id, token } = await live.createRequest(need());
  await live.decide(STAFF, id, { action: "info", question: "Which ward is the patient in?" });
  assert.equal((await live.track(id, token)).question, "Which ward is the patient in?");
  await live.answerQuestion(id, token, { answer: "Ward 4" });
  assert.equal((await live.track(id, token)).status, "pending");
  await assert.rejects(live.decide(STAFF, id, { action: "reject" }), { status: 400 }, "a reason is needed");
  await live.decide(STAFF, id, { action: "reject", reason: "No such patient admitted" });
  const v = await live.track(id, token);
  assert.equal(v.status, "rejected");
  assert.equal(v.reason, "No such patient admitted");
});

test("an unknown group is never sent to donors until staff confirm it", async () => {
  const { live, waves } = setup();
  const { id } = await live.createRequest(need({ group: "unknown" }));
  await assert.rejects(live.decide(STAFF, id, { action: "approve" }), { status: 400 });
  await live.decide(STAFF, id, { action: "approve", group: "B+" });
  assert.equal(waves.length, 1);
});

test("with outreach off, a confirmed request is not sent to anyone", async () => {
  const { live, waves } = setup({ outreach: "off" });
  await live.saveProfile(donor(1), profile());
  const { id, token } = await live.createRequest(need());
  assert.deepEqual(await live.decide(STAFF, id, { action: "approve" }), { status: "approved" });
  assert.equal(waves.length, 0);
  assert.equal((await live.track(id, token)).counts.matched, 0);
});

async function asked(opts = {}, donors = 3) {
  const s = setup(opts);
  for (let i = 1; i <= donors; i++) await s.live.saveProfile(donor(i), profile({ name: `D${i}` }));
  const { id, token } = await s.live.createRequest(need(opts.need));
  await s.live.decide(STAFF, id, { action: "approve" });
  await s.live.ask(s.waves[0]);
  return { ...s, id, token };
}

test("inbox mode: donors see it on their page, and nobody is counted as told", async () => {
  const { live, id, token, pushed } = await asked({ outreach: "inbox" });
  const v = await live.track(id, token);
  assert.equal(v.counts.matched, 3);
  assert.equal(v.counts.told, 0);
  assert.equal(v.counts.dashboardOnly, 3);
  assert.equal(pushed.length, 0);
  const me = await live.me(donor(1));
  assert.equal(me.profile.requests[0].requestId, id);
});

test("push accepted by the provider is not called delivered, and a failed push is recorded", async () => {
  const s = setup({ outreach: "on", pushStatus: (sub) => (sub.endpoint.includes("bad") ? 410 : 201) });
  await s.live.saveProfile(donor(1), profile());
  await s.live.saveProfile(donor(2), profile({ place: { lat: hospital.lat + 0.02, lon: hospital.lon } }));
  await s.live.addDevice(donor(1), { subscription: { endpoint: "https://fcm.googleapis.com/fcm/good", keys: {} } });
  await s.live.addDevice(donor(2), { subscription: { endpoint: "https://fcm.googleapis.com/fcm/bad", keys: {} } });
  const { id } = await s.live.createRequest(need());
  await s.live.decide(STAFF, id, { action: "approve" });
  await s.live.ask(s.waves[0]);
  const desk = await s.live.staffView(STAFF, id);
  const by = Object.fromEntries(desk.donors.map((d) => [d.ref, d.delivery]));
  assert.equal(by["Donor A"], "provider-accepted");
  assert.equal(by["Donor B"], "failed");
  assert.equal((await s.live.me(donor(2))).profile.devices.length, 0, "a device the browser dropped is removed");
  await s.live.shown(donor(1), id);
  assert.equal((await s.live.staffView(STAFF, id)).donors.find((d) => d.ref === "Donor A").delivery, "shown");
});

test("a donor says yes after screening, and enough yeses stop the asking", async () => {
  const { live, id, token } = await asked({ need: { units: 1 } });
  const inv = await live.invitation(donor(1), id);
  assert.equal(inv.hospital.id, GANGA_RAM);
  await live.respond(donor(1), id, { answer: "yes", screening: {}, eta: 20, messages: true });
  assert.equal((await live.track(id, token)).status, "asking", "one spare donor is also asked for");
  await live.respond(donor(2), id, { answer: "yes", screening: {} });
  const v = await live.track(id, token);
  assert.equal(v.status, "enough");
  assert.equal(v.counts.willing, 2);
  assert.ok(v.donors.some((d) => d.eta === 20));
  assert.ok(v.donors.every((d) => d.phone === null), "no number unless the donor shares it");
  assert.equal((await live.invitation(donor(3), id)).state, "cancelled", "the others are stood down");
  await assert.rejects(live.respond(donor(3), id, { answer: "yes", screening: {} }), { status: 409 });
});

test("a screening answer stops the donor now and sets when they can be asked again", async () => {
  const { live, id } = await asked();
  const r = await live.respond(donor(1), id, { answer: "yes", screening: { tattoo: true } });
  assert.equal(r.screenedOut, true);
  assert.ok(r.until > "2027-12-31");
  assert.equal((await live.me(donor(1))).profile.eligibility.code, "deferred");
});

test("a donor is never asked for two requests at once", async () => {
  const s = setup();
  await s.live.saveProfile(donor(1), profile());
  const a = await s.live.createRequest(need());
  const b = await s.live.createRequest(need({ contactPhone: "+919811111111" }));
  await s.live.decide(STAFF, a.id, { action: "approve" });
  await s.live.decide(STAFF, b.id, { action: "approve" });
  await s.live.ask(s.waves[0]);
  await s.live.ask(s.waves[1]);
  const counts = await Promise.all([a, b].map(async (r) => (await s.live.track(r.id, r.token)).counts.matched));
  assert.deepEqual(counts, [1, 0]);
  assert.equal((await s.live.track(b.id, b.token)).status, "none_left");
});

test("matching follows the component: plasma reverses the groups", () => {
  assert.deepEqual(donorGroupsFor("O+", "red-cells"), ["O+", "O-"]);
  assert.ok(donorGroupsFor("O+", "plasma").includes("AB+"));
  assert.deepEqual(donorGroupsFor("AB-", "plasma").sort(), ["AB+", "AB-"]);
  assert.deepEqual(donorGroupsFor("A+", "platelets"), ["A+"]);
  assert.deepEqual(donorGroupsFor("Oh+", "plasma"), ["Oh+", "Oh-"], "Bombay patients get Bombay blood only");
  assert.deepEqual(donorGroupsFor("unknown", "red-cells"), []);
});

test("eligibility rules: age, weight and the gap after donating", () => {
  const now = Date.parse("2027-01-01T06:00:00Z");
  assert.equal(notEligible({ birthDate: "2010-01-01", weightOk: true }, now).code, "age");
  assert.equal(notEligible({ birthDate: "1990-01-01", weightOk: false }, now).code, "weight");
  assert.equal(notEligible({ birthDate: "1990-01-01", weightOk: true, sex: "F", lastDonation: "2026-10-01" }, now).code, "resting");
  assert.equal(notEligible({ birthDate: "1990-01-01", weightOk: true, sex: "M", lastDonation: "2026-10-01" }, now), null);
  assert.equal(screen({ unwell: true }, "2027-01-01").ok, false);
});

test("donors outside their own travel distance, paused or unavailable are not asked", async () => {
  const s = setup();
  await s.live.saveProfile(donor(1), profile({ maxKm: 1, place: { lat: hospital.lat + 0.05, lon: hospital.lon } }));
  await s.live.saveProfile(donor(2), profile());
  await s.live.setAvailability(donor(2), { mode: "away" });
  await s.live.saveProfile(donor(3), profile());
  await s.live.setAvailability(donor(3), { mode: "any", paused: true });
  const { id, token } = await s.live.createRequest(need());
  await s.live.decide(STAFF, id, { action: "approve" });
  await s.live.ask(s.waves[0]);
  assert.equal((await s.live.track(id, token)).counts.matched, 0);
});

test("withdrawing consent removes a donor from matching", async () => {
  const s = setup();
  await s.live.saveProfile(donor(1), profile());
  await s.live.setConsent(donor(1), { matching: false });
  const { id, token } = await s.live.createRequest(need());
  await s.live.decide(STAFF, id, { action: "approve" });
  await s.live.ask(s.waves[0]);
  assert.equal((await s.live.track(id, token)).counts.matched, 0);
});

test("the hospital records a donation, which goes into the donor's history", async () => {
  const { live, id } = await asked();
  await live.respond(donor(1), id, { answer: "yes", screening: {} });
  await live.onTheWay(donor(1), id, { eta: 15 });
  await assert.rejects(live.recordDonor(STRANGER, id, { ref: "Donor A", outcome: "donated" }), { status: 403 });
  await live.recordDonor(STAFF, id, { ref: "Donor A", outcome: "donated" });
  const me = (await live.me(donor(1))).profile;
  assert.equal(me.donations.length, 1);
  assert.equal(me.lastDonation, "2027-01-01");
  assert.equal(me.eligibility.code, "resting");
  assert.deepEqual(me.badges, ["First donation"]);
  assert.equal(me.openRequest, null);
});

test("the family can cancel, and donors who said yes are stood down", async () => {
  const { live, id, token } = await asked();
  await live.respond(donor(1), id, { answer: "yes", screening: {} });
  await live.cancel(id, token, { reason: "Blood found at the hospital" });
  assert.equal((await live.invitation(donor(1), id)).state, "cancelled");
  assert.equal((await live.me(donor(1))).profile.openRequest, null);
});

test("messages only after the donor allows them, and the donor can block", async () => {
  const { live, id, token } = await asked();
  await live.respond(donor(1), id, { answer: "yes", screening: {}, messages: true });
  await live.respond(donor(2), id, { answer: "yes", screening: {}, messages: false });
  await live.familyMessage(id, token, { ref: "Donor A", text: "Thank you, come to gate 2" });
  await assert.rejects(live.familyMessage(id, token, { ref: "Donor B", text: "Hello" }), { status: 403 });
  assert.equal((await live.donorMessages(donor(1), id)).messages[0].text, "Thank you, come to gate 2");
  await live.donorMessage(donor(1), id, { block: true });
  await assert.rejects(live.familyMessage(id, token, { ref: "Donor A", text: "Again" }), { status: 403 });
});

test("deleting an account removes the donor and leaves only 'Donor A' on requests", async () => {
  const { live, id, store } = await asked();
  await live.respond(donor(1), id, { answer: "yes", screening: {} });
  await live.deleteAccount(donor(1));
  assert.equal((await live.me(donor(1))).registered, false);
  const rows = await store.list(`LIVE#REQ#${id}`);
  assert.ok(!JSON.stringify(rows).includes("d1@example.test"));
  assert.ok(!rows.some((r) => r.name === "D1"));
});

test("export gives the donor their own records, without device secrets", async () => {
  const { live } = setup();
  await live.saveProfile(donor(1), profile());
  await live.addDevice(donor(1), { subscription: { endpoint: "https://fcm.googleapis.com/fcm/x", keys: { auth: "secret" } } });
  const out = await live.exportData(donor(1));
  assert.ok(out.records.some((r) => r.sk === "PROFILE"));
  assert.ok(!JSON.stringify(out).includes("secret"));
});

test("geo cells cover the circle", () => {
  const p = { lat: 28.63, lon: 77.18 };
  const cells = cellsAround(p, 10);
  assert.ok(cells.includes(geohash(p.lat, p.lon, 4)));
  assert.ok(cells.includes(geohash(p.lat + 0.08, p.lon + 0.09, 4)));
});

test("the router keeps donor, staff and family apart, and the demo still works", async () => {
  const store = memoryStore();
  const live = createLive({ store, outreach: "inbox" });
  const route = createRouter(createService({ store, startWaves: async () => {} }), { live });
  const call = (method, path, body, claims) => route({ method, path, body: body && JSON.stringify(body), claims, ip: "9.9.9.9" });
  assert.equal((await call("POST", "/live/requests", need())).status, 401, "no account, no request");
  const made = await call("POST", "/donor/family/requests", need(), { sub: "fam", email: "f@b.test" });
  assert.equal(made.status, 200);
  const mineList = (await call("GET", "/donor/family/requests", null, { sub: "fam", email: "f@b.test" })).body.requests;
  assert.deepEqual(mineList.map((r) => [r.id, r.status]), [[made.body.id, "pending"]]);
  assert.equal(mineList[0].token, made.body.token, "the account can open its own request on another device");
  assert.equal((await call("GET", "/donor/family/requests", null, { sub: "other" })).body.requests.length, 0);
  assert.equal((await call("POST", `/live/requests/${made.body.id}/track`, { token: "nope-nope-nope" })).status, 403);
  assert.equal((await call("GET", "/live/queue")).status, 403, "no staff sign-in, no queue");
  assert.equal((await call("GET", "/staff/live/queue", null, { "cognito:groups": `[${GANGA_RAM}]`, sub: "s" })).body.waiting.length, 1);
  assert.equal((await call("GET", "/donor/me", null, { sub: "abc", email: "a@b.test" })).body.registered, false);
  assert.equal((await call("GET", "/donor/me")).status, 401);
  assert.equal((await call("POST", "/demo", {})).status, 200, "the demo is untouched");
  const rows = [...(await store.list(`LIVE#REQ#${made.body.id}`))];
  assert.ok(rows.every((r) => r.pk.startsWith("LIVE#")));
});

test("staff see only their own places in the place list", async () => {
  const { live } = setup();
  const mine = live.mine({ places: ["h-way-158038115", "b-node-6888422313", "h-way-0"] });
  assert.deepEqual(mine.places.map((p) => p.kind), ["hospital", "bank"]);
  assert.deepEqual(live.mine(null).places, []);
});

test("a request needs an account, and one account can send only a few a day", async () => {
  const { live } = setup();
  const send = (body, opts) => live.createRequest(body, opts);
  await assert.rejects(send(need(), { owner: null }), { status: 401 });
  for (let i = 0; i < 5; i++) await send(need({ contactPhone: `+9198200000${i}0` }), { owner: { donor: "busy" }, ip: `7.7.7.${i}` });
  await assert.rejects(send(need({ contactPhone: "+919820000099" }), { owner: { donor: "busy" }, ip: "7.7.7.9" }), { status: 429 });
});

test("staff who made their own account can ask to join, but get no access until the team adds them", async () => {
  const store = memoryStore();
  const live = createLive({ store, outreach: "inbox" });
  const route = createRouter(createService({ store, startWaves: async () => {} }), { live });
  const call = (method, path, body, claims) => route({ method, path, body: body && JSON.stringify(body), claims, ip: "9.9.9.9" });
  const newStaff = { sub: "new-1", "cognito:username": "new-1", email: "n@hospital.test" };
  assert.equal((await call("GET", "/staff/live/queue", null, newStaff)).status, 403, "a new account opens nothing");
  assert.equal((await call("POST", "/live/apply", { placeId: GANGA_RAM })).status, 401);
  assert.equal((await call("POST", "/staff/live/apply", { placeId: "h-way-0", name: "N", role: "Nurse", phone: "011 2575 0000" }, newStaff)).status, 400);
  assert.equal((await call("POST", "/staff/live/apply", { placeId: GANGA_RAM, name: "N", role: "Nurse", phone: "12" }, newStaff)).status, 400);
  assert.equal((await call("POST", "/staff/live/apply", { placeId: GANGA_RAM, name: "Neha", role: "Blood bank nurse", phone: "011 2575 0000" }, newStaff)).status, 200);
  const mine = (await call("GET", "/staff/live/apply", null, newStaff)).body.applications;
  assert.deepEqual(mine.map((a) => [a.placeId, a.status]), [[GANGA_RAM, "waiting"]]);
  assert.equal((await call("GET", "/staff/live/apply", null, { sub: "someone-else" })).body.applications.length, 0);
  assert.equal((await call("GET", "/staff/live/queue", null, newStaff)).status, 403, "still nothing until the team approves");
  const [row] = await store.list("LIVE#APPLY");
  assert.equal(row.username, "new-1");
  assert.equal((await call("POST", "/staff/live/apply", { placeId: "city", name: "Neha", role: "Friend trying the demo", phone: "011 2575 0000" }, newStaff)).status, 200);
});
