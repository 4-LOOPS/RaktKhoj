// Live mode: real places, hospital checks, permanent donors, honest delivery states.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createLive, ALL_PLACES } from "../src/live.mjs";
import { createService } from "../src/service.mjs";
import { createRouter } from "../src/http.mjs";
import { memoryStore } from "../src/store-memory.mjs";
import { createTelegram } from "../src/telegram.mjs";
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
  // Requests are made by the hospital's own staff; most tests make them as the same person.
  const make = live.createRequest;
  live.createRequest = (body, who = STAFF) => make(who, body);
  return { store, live, waves, pushed, later: (ms) => { time += ms; }, at: () => time };
}

const need = (extra = {}) => ({
  group: "B+", component: "red-cells", units: 1, hospitalId: GANGA_RAM, urgency: "now",
  neededBy: "2027-01-01T12:00:00Z", contactPhone: "+91 98100 00000", contactName: "Ward 4 desk", patientRef: "rk", ...extra,
});
const needFor = (extra) => need(extra);
const profile = (extra = {}) => ({
  name: "Ravi", birthDate: "1995-04-02", sex: "M", group: "B+", weightOk: true, place: { lat: hospital.lat + 0.01, lon: hospital.lon },
  maxKm: 10, city: "Delhi", consent: true, ...extra,
});
/** What the hospital's desk shows, in short. */
async function desk(live, id) {
  const d = await live.staffView(STAFF, id);
  const by = (f) => d.donors.filter(f).length;
  return { ...d, matched: d.donors.length, told: by((m) => ["provider-accepted", "shown", "telegram-sent"].includes(m.delivery)),
    dashboardOnly: by((m) => m.delivery === "dashboard"), willing: by((m) => ["yes", "on-way", "arrived", "donated"].includes(m.state)) };
}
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

test("a hospital makes a request, and asking starts at once", async () => {
  const { live, store, waves } = setup();
  const { id, status } = await live.createRequest(need({ key: "k".repeat(20) }));
  assert.equal(status, "asking");
  assert.equal(waves.length, 1);
  const view = await desk(live, id);
  assert.equal(view.hospital.id, GANGA_RAM);
  assert.equal((await live.createRequest(need({ key: "k".repeat(20) }))).id, id, "the same form is not sent twice");
  assert.equal(waves.length, 1);
  // Nothing in live mode is stored under a demo run.
  assert.ok((await store.list(`LIVE#REQ#${id}`)).length > 0);
});

test("a request needs a confirmed group and the basics", async () => {
  const { live } = setup();
  await assert.rejects(live.createRequest(need({ group: "unknown" })), { status: 400 });
  await assert.rejects(live.createRequest(need({ hospitalId: BANK })), { status: 403 });
  await assert.rejects(live.createRequest(need({ units: 0 })), { status: 400 });
  await assert.rejects(live.createRequest(need({ neededBy: "2027-03-01T00:00:00Z" })), { status: 400 });
});

test("only the hospital's own staff can make or open its requests", async () => {
  const { live } = setup();
  await assert.rejects(live.createRequest(need(), null), { status: 401 });
  await assert.rejects(live.createRequest(need(), STRANGER), { status: 403 });
  await assert.rejects(live.createRequest(need(), BANK_STAFF), { status: 403 });
  const { id } = await live.createRequest(need());
  await assert.rejects(live.staffView(STRANGER, id), { status: 403 });
  assert.equal((await live.queue(STAFF)).active.length, 1);
  await assert.rejects(live.queue({ places: [], sub: "x" }), { status: 403 });
  assert.equal((await live.queue(STRANGER)).active.length, 0);
});

test("one staff member cannot flood donors with requests", async () => {
  const { live } = setup();
  for (let i = 0; i < 20; i++) await live.createRequest(need());
  await assert.rejects(live.createRequest(need()), { status: 429 });
});

test("with outreach off, a request is not sent to anyone", async () => {
  const { live, waves } = setup({ outreach: "off" });
  await live.saveProfile(donor(1), profile());
  const { id, status } = await live.createRequest(need());
  assert.equal(status, "approved");
  assert.equal(waves.length, 0);
  assert.equal((await desk(live, id)).matched, 0);
});

async function asked(opts = {}, donors = 3) {
  const s = setup(opts);
  for (let i = 1; i <= donors; i++) await s.live.saveProfile(donor(i), profile({ name: `D${i}` }));
  const { id } = await s.live.createRequest(need(opts.need));
  await s.live.ask(s.waves[0]);
  return { ...s, id };
}

test("inbox mode: donors see it on their page, and nobody is counted as told", async () => {
  const { live, id, pushed } = await asked({ outreach: "inbox" });
  const v = await desk(live, id);
  assert.equal(v.matched, 3);
  assert.equal(v.told, 0);
  assert.equal(v.dashboardOnly, 3);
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
  await s.live.ask(s.waves[0]);
  const seen = await s.live.staffView(STAFF, id);
  const by = Object.fromEntries(seen.donors.map((d) => [d.ref, d.delivery]));
  assert.equal(by["Donor A"], "provider-accepted");
  assert.equal(by["Donor B"], "failed");
  assert.equal((await s.live.me(donor(2))).profile.devices.length, 0, "a device the browser dropped is removed");
  await s.live.shown(donor(1), id);
  assert.equal((await s.live.staffView(STAFF, id)).donors.find((d) => d.ref === "Donor A").delivery, "shown");
});

test("a donor says yes after screening, and enough yeses stop the asking", async () => {
  const { live, id } = await asked({ need: { units: 1 } });
  const inv = await live.invitation(donor(1), id);
  assert.equal(inv.hospital.id, GANGA_RAM);
  await live.respond(donor(1), id, { answer: "yes", screening: {}, eta: 20, messages: true });
  assert.equal((await desk(live, id)).status, "asking", "one spare donor is also asked for");
  await live.respond(donor(2), id, { answer: "yes", screening: {} });
  const v = await desk(live, id);
  assert.equal(v.status, "enough");
  assert.equal(v.willing, 2);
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
  const b = await s.live.createRequest(need());
  await s.live.ask(s.waves[0]);
  await s.live.ask(s.waves[1]);
  const counts = await Promise.all([a, b].map(async (r) => (await desk(s.live, r.id)).matched));
  assert.deepEqual(counts, [1, 0]);
  assert.equal((await desk(s.live, b.id)).status, "none_left");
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
  const { id } = await s.live.createRequest(need());
  await s.live.ask(s.waves[0]);
  assert.equal((await desk(s.live, id)).matched, 0);
});

test("withdrawing consent removes a donor from matching", async () => {
  const s = setup();
  await s.live.saveProfile(donor(1), profile());
  await s.live.setConsent(donor(1), { matching: false });
  const { id } = await s.live.createRequest(need());
  await s.live.ask(s.waves[0]);
  assert.equal((await desk(s.live, id)).matched, 0);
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

test("the hospital can close, and donors who said yes are stood down", async () => {
  const { live, id } = await asked();
  await live.respond(donor(1), id, { answer: "yes", screening: {} });
  await assert.rejects(live.closeRequest(STRANGER, id), { status: 403 });
  await live.closeRequest(STAFF, id);
  assert.equal((await live.invitation(donor(1), id)).state, "cancelled");
  assert.equal((await live.me(donor(1))).profile.openRequest, null);
});

test("messages only after the donor allows them, and the donor can block", async () => {
  const { live, id, later } = await asked();
  await live.respond(donor(1), id, { answer: "yes", screening: {}, messages: true });
  await live.respond(donor(2), id, { answer: "yes", screening: {}, messages: false });
  const after = await live.staffMessage(STAFF, id, { ref: "Donor A", text: "Thank you, come to gate 2" });
  assert.deepEqual(after.donors.map((d) => [d.ref, d.canMessage]).sort(), [["Donor A", true], ["Donor B", false], ["Donor C", false]]);
  await assert.rejects(live.staffMessage(STAFF, id, { ref: "Donor B", text: "Hello" }), { status: 403 });
  await assert.rejects(live.staffMessage(STRANGER, id, { ref: "Donor A", text: "Hello" }), { status: 403 });
  assert.equal((await live.donorMessages(donor(1), id)).messages[0].text, "Thank you, come to gate 2");
  later(60e3);
  await live.donorMessage(donor(1), id, { text: "Parking now" });
  assert.deepEqual((await live.staffView(STAFF, id)).messages.map((m) => m.from), ["hospital", "donor"]);
  await live.donorMessage(donor(1), id, { block: true });
  await assert.rejects(live.staffMessage(STAFF, id, { ref: "Donor A", text: "Again" }), { status: 403 });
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

test("the router keeps donor and staff apart, and the demo still works", async () => {
  const store = memoryStore();
  const live = createLive({ store, outreach: "inbox" });
  const route = createRouter(createService({ store, startWaves: async () => {} }), { live });
  const call = (method, path, body, claims) => route({ method, path, body: body && JSON.stringify(body), claims, ip: "9.9.9.9" });
  const staff = { "cognito:groups": `[${GANGA_RAM}]`, sub: "s" };
  const need = (extra) => ({ ...needFor(extra), neededBy: new Date(Date.now() + 6 * 3600e3).toISOString() }); // this router runs on the real clock
  assert.equal((await call("POST", "/live/desk", need())).status, 401, "no staff sign-in, no request");
  assert.equal((await call("POST", "/live/requests", need())).status, 404, "the family address is gone");
  assert.equal((await call("POST", "/donor/family/requests", need(), { sub: "fam" })).status, 404);
  assert.equal((await call("POST", "/staff/live/desk", need(), { "cognito:groups": `[${OTHER}]`, sub: "o" })).status, 403);
  const made = await call("POST", "/staff/live/desk", need(), staff);
  assert.equal(made.status, 200);
  assert.equal((await call("GET", "/live/queue")).status, 403, "no staff sign-in, no queue");
  assert.equal((await call("GET", "/staff/live/queue", null, staff)).body.active.length, 1);
  assert.equal((await call("GET", `/staff/live/desk/${made.body.id}`, null, staff)).body.status, "asking");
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

test("only the team's admins can see and decide join requests, and approving adds the person to that place", async () => {
  const store = memoryStore();
  const granted = [];
  const live = createLive({ store, outreach: "inbox", grant: async (g) => { granted.push(g); } });
  const route = createRouter(createService({ store, startWaves: async () => {} }), { live });
  const call = (method, path, body, claims) => route({ method, path, body: body && JSON.stringify(body), claims, ip: "9.9.9.9" });
  const admin = { sub: "team-1", "cognito:groups": "[admins]" };
  const newStaff = { sub: "new-1", "cognito:username": "new-1", email: "n@hospital.test" };
  const apply = (placeId) => call("POST", "/staff/live/apply", { placeId, name: "Neha", role: "Nurse", phone: "011 2575 0000" }, newStaff);
  await apply(GANGA_RAM);
  await apply(OTHER);
  assert.equal((await call("GET", "/live/admin/applications")).status, 401);
  assert.equal((await call("GET", "/staff/live/admin/applications", null, newStaff)).status, 403, "ordinary staff cannot open it");
  assert.equal((await call("GET", "/staff/live/admin/applications", null, { sub: "s", "cognito:groups": `[${GANGA_RAM}]` })).status, 403);
  const list = (await call("GET", "/staff/live/admin/applications", null, admin)).body.applications;
  assert.equal(list.length, 2);
  const [first, second] = [list.find((a) => a.placeId === GANGA_RAM), list.find((a) => a.placeId === OTHER)];
  assert.equal(first.city, "Delhi");
  const decide = (body, who = admin) => call("POST", "/staff/live/admin/applications/decide", body, who);
  assert.equal((await decide({ id: first.id, action: "approve" }, newStaff)).status, 403, "nobody approves themselves");
  assert.equal((await decide({ id: first.id, action: "approve" })).status, 200);
  assert.deepEqual(granted, [{ username: "new-1", group: GANGA_RAM, description: hospital.name }]);
  assert.equal((await decide({ id: first.id, action: "approve" })).status, 409, "decided once");
  assert.equal((await decide({ id: second.id, action: "reject" })).status, 400, "a reason is needed");
  const after = (await decide({ id: second.id, action: "reject", reason: "The hospital did not know this person" })).body.applications;
  assert.deepEqual(after.map((a) => [a.placeId, a.status]).sort(), [[GANGA_RAM, "approved"], [OTHER, "rejected"]].sort());
  assert.equal((await call("GET", "/staff/live/apply", null, newStaff)).body.applications.find((a) => a.placeId === OTHER).reason, "The hospital did not know this person");
  assert.equal((await decide({ id: "nope", action: "approve" })).status, 404);
  assert.equal(granted.length, 1);
});

test("without a way to grant access, approving from the website is refused and nothing changes", async () => {
  const live = createLive({ store: memoryStore(), outreach: "inbox" });
  await live.applyStaff({ sub: "n" }, { placeId: GANGA_RAM, name: "N", role: "Nurse", phone: "011 2575 0000" });
  const admin = { sub: "a", admin: true };
  const [row] = (await live.adminApplications(admin)).applications;
  await assert.rejects(live.decideApplication(admin, { id: row.id, action: "approve" }), { status: 503 });
  assert.equal((await live.adminApplications(admin)).applications[0].status, "waiting");
});

test("a real donor links their own Telegram chat with a one-time link, and can stop it", async () => {
  const store = memoryStore();
  const live = createLive({ store, outreach: "inbox", botUrl: "https://t.me/test_bot" });
  const service = createService({ store, startWaves: async () => {} });
  const telegram = createTelegram({ service, store, live });
  const donor = { donor: "tg-donor", email: "t@example.test" };
  await assert.rejects(live.connectTelegram(donor), { status: 404 }, "a profile comes first");
  await live.saveProfile(donor, { name: "Tara", birthDate: "1995-05-05", sex: "F", group: "B-", weightOk: true, place: { lat: 28.64, lon: 77.19 }, maxKm: 10, consent: true });
  assert.equal((await live.me(donor)).profile.telegram, false);
  assert.equal((await live.me(donor)).profile.telegramReady, true);
  const { url } = await live.connectTelegram(donor);
  const start = new URL(url).searchParams.get("start");
  assert.match(url, /^https:\/\/t\.me\/test_bot\?start=[\w-]{20,}$/);
  const reply = await telegram({ chat: "5005", text: `/start ${start}` });
  assert.match(reply.text, /You are connected, Tara/);
  assert.equal((await live.me(donor)).profile.telegram, true);
  assert.match((await telegram({ chat: "5005", text: `/start ${start}` })).text, /old or already used/, "the link works once");
  assert.match((await telegram({ chat: "-77", text: `/start ${(await live.connectTelegram(donor)).url.split("=")[1]}` })).text, /old or already used/, "never a group chat");
  assert.match((await telegram({ chat: "5005", text: "/stop" })).text, /disconnected/);
  assert.equal((await live.me(donor)).profile.telegram, false);
  // Connect again, then disconnect from the website.
  await telegram({ chat: "5005", text: `/start ${(await live.connectTelegram(donor)).url.split("=")[1]}` });
  assert.equal((await live.disconnectTelegram(donor)).profile.telegram, false);
  assert.match((await telegram({ chat: "5005", text: "/stop" })).text, /not connected/);
  await assert.rejects(createLive({ store, outreach: "inbox" }).connectTelegram(donor), { status: 403 }, "no bot set up");
});

test("a connected real donor can send themself one Telegram test message", async () => {
  const store = memoryStore();
  const sent = [];
  const live = createLive({ store, outreach: "inbox", botUrl: "https://t.me/test_bot", tell: async (m) => { sent.push(m); } });
  const telegram = createTelegram({ service: createService({ store, startWaves: async () => {} }), store, live });
  const donor = { donor: "tg-test", email: "t@example.test" };
  await live.saveProfile(donor, { name: "Tara", birthDate: "1995-05-05", sex: "F", group: "B-", weightOk: true, place: { lat: 28.64, lon: 77.19 }, maxKm: 10, consent: true });
  await assert.rejects(live.testTelegram(donor), { status: 400 }, "connect first");
  await telegram({ chat: "6006", text: `/start ${(await live.connectTelegram(donor)).url.split("=")[1]}` });
  assert.deepEqual(await live.testTelegram(donor), { sent: true });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].chat, "6006");
  assert.match(sent[0].text, /^Test successful, Tara/);
  await live.testTelegram(donor); await live.testTelegram(donor);
  await assert.rejects(live.testTelegram(donor), { status: 429 }, "three tests per 10 minutes");
  await assert.rejects(createLive({ store, outreach: "inbox" }).testTelegram(donor), { status: 503 }, "no sender set up");
});

test("a real donor who opts in appears on new sample desks, and leaves them when they opt out", async () => {
  const store = memoryStore();
  let live;
  const service = createService({ store, startWaves: async () => {}, realDonors: { list: () => live.sampleDeskDonors(), copied: (i) => live.sampleDeskCopied(i) } });
  live = createLive({ store, outreach: "inbox", botUrl: "https://t.me/test_bot" });
  const telegram = createTelegram({ service, store, live });
  const donor = { donor: "desk-donor", email: "d@example.test" };
  await live.saveProfile(donor, { name: "Ayan Kumar", birthDate: "2003-05-05", sex: "M", group: "B-", weightOk: true, place: { lat: 22.5, lon: 88.3 }, maxKm: 10, consent: true });
  const names = async (run) => (await store.list(`RUN#${run}`)).filter((r) => r.sk.startsWith("DONOR#") && !r.deleted).map((r) => r.name);
  const before = (await service.createDemo({ city: "delhi" })).run;
  assert.ok(!(await names(before)).includes("Ayan"), "not without opting in");

  await telegram({ chat: "7007", text: `/start ${(await live.connectTelegram(donor)).url.split("=")[1]}` });
  assert.equal((await live.setSampleDesk(donor, { on: true })).profile.sampleDesk, true);
  const run = (await service.createDemo({ city: "delhi" })).run;
  const copy = (await store.list(`RUN#${run}`)).find((r) => r.name === "Ayan");
  assert.ok(copy, "first name only");
  assert.equal(copy.group, "B-");
  assert.equal(copy.telegram, "7007", "sample requests can reach their own chat");
  assert.equal(copy.joined, true);
  assert.ok(!(await names(before)).includes("Ayan"), "older desks are not changed until they ask");
  const hospitalId = (await service.overview(before)).hospitals[0].id;
  await service.createRequest(before, { group: "B-", units: 1, hospitalId, hours: 6 });
  assert.ok((await names(before)).includes("Ayan"), "an older desk adds them at its next request");
  await service.createRequest(before, { group: "A+", units: 1, hospitalId, hours: 6 });
  assert.equal((await names(before)).filter((n) => n === "Ayan").length, 1, "only once");

  await telegram({ chat: "7007", text: "/stop" });
  assert.equal((await store.get(`RUN#${run}`, copy.sk)).telegram, null, "/stop reaches the sample desks too");
  assert.equal((await live.setSampleDesk(donor, { on: false })).profile.sampleDesk, false);
  assert.equal((await store.get(`RUN#${run}`, copy.sk)).deleted, true, "off takes them off every desk");
  assert.ok(!(await names((await service.createDemo({ city: "delhi" })).run)).includes("Ayan"));
});
