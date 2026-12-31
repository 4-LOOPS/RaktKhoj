// Blood centres are checked before any donor is asked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HOSPITALS, STOCK_KM, stockNearby, takeStock } from "../src/domain.mjs";
import { createRouter } from "../src/http.mjs";
import { createService } from "../src/service.mjs";
import { memoryStore } from "../src/store-memory.mjs";

const NOW = Date.parse("2027-01-15T06:00:00Z");
const ago = (hours) => new Date(NOW - hours * 3600 * 1000).toISOString();
const city = HOSPITALS[0];
const at = (km) => ({ lat: city.lat + km / 111.2, lon: city.lon });
const centre = (id, km, hours, stock) => ({ id, name: id, phone: "1", ...at(km), updatedAt: ago(hours), stock });
const request = (group, units) => ({ group, units, hospital: city });

test("only compatible stock within the distance counts, nearest first, and old figures are never enough", () => {
  const centres = [
    centre("far", STOCK_KM + 5, 1, { "B-": 9 }),
    centre("old", 2, 7, { "B-": 5 }),
    centre("mixed", 4, 1, { "B-": 1, "O-": 1, "B+": 8 }),
    centre("none", 1, 1, { "A+": 4 }),
  ];
  const found = stockNearby(centres, request("B-", 2), {}, NOW);
  assert.deepEqual(found.map((c) => c.id), ["old", "mixed"]); // "far" is too far, "none" has nothing B- can take
  assert.deepEqual(found.map((c) => [c.old, c.enough]), [[true, false], [false, true]]);
  assert.deepEqual(found[1].units, { "B-": 1, "O-": 1 }); // B+ cannot go to a B- patient
  assert.deepEqual(takeStock(found[1], request("B-", 2)), { "B-": 1, "O-": 1 });
  assert.equal(takeStock(found[1], request("B-", 3)), null);
  // Units already taken in this demo are not offered twice.
  assert.equal(stockNearby(centres, request("B-", 2), { mixed: { "B-": 1 } }, NOW)[1].enough, false);
});

async function demo(group, units) {
  const started = [];
  const s = createService({ store: memoryStore(), startWaves: async (i) => void started.push(i) });
  const { run } = await s.createDemo();
  const { id } = await s.createRequest(run, { group, units, hospitalId: "city", hours: 12 });
  return { s, run, id, started, view: () => s.getRequest(run, id) };
}

test("O+ is found in stock: no donor is asked until the hospital chooses", async () => {
  const { s, run, id, started, view } = await demo("O+", 2);
  await s.confirmRequest(run, id);
  let v = await view();
  assert.equal(v.status, "stock");
  assert.equal(started.length, 0);
  assert.equal(v.stock[0].name, "Civic Blood Centre");
  assert.equal(v.stock[0].enough, true);
  assert.match(v.events[0].text, /^Civic Blood Centre reports enough stock, about 3 km away/);
  await assert.rejects(s.confirmRequest(run, id), { status: 409 });

  await s.useStock(run, id, { centreId: "civic" });
  v = await view();
  assert.equal(v.status, "from_stock");
  assert.deepEqual(v.fromStock, { name: "Civic Blood Centre", phone: "555 0170", units: { "O+": 2 } });
  assert.equal(v.counts.asked, 0);
  assert.equal(started.length, 0);
  assert.deepEqual(v.stock, []);
  await assert.rejects(s.cancelRequest(run, id), { status: 409 });
  await assert.rejects(s.useStock(run, id, { centreId: "civic" }), { status: 409 });

  // The 2 units are gone: a second O+ request sees 4 left at Civic.
  const next = (await s.createRequest(run, { group: "O+", units: 5, hospitalId: "city", hours: 12 })).id;
  await s.confirmRequest(run, next);
  const second = await s.getRequest(run, next);
  assert.equal(second.status, "asking"); // 4 + 2 at Lakeside, but no single centre has 5
  assert.equal(second.stock.find((c) => c.id === "civic").units["O+"], 4);
});

test("the hospital may ask donors anyway, and can still take stock later", async () => {
  const { s, run, id, started, view } = await demo("O+", 1);
  await s.confirmRequest(run, id);
  await assert.rejects(s.useStock(run, id, { centreId: "ringroad" }), { status: 409 }); // its figure is old
  await assert.rejects(s.useStock(run, id, { centreId: "nowhere" }), { status: 409 });
  await s.askAnyway(run, id);
  assert.equal((await view()).status, "asking");
  assert.equal(started.length, 1);
  await assert.rejects(s.askAnyway(run, id), { status: 409 });
  await s.useStock(run, id, { centreId: "civic" });
  assert.equal((await view()).status, "from_stock");
  assert.equal((await s.ask(started[0])).done, true); // the next wave stops
});

test("B− has no centre with enough fresh stock, so donors are asked straight away", async () => {
  const { s, run, id, started, view } = await demo("B-", 2);
  await s.confirmRequest(run, id);
  const v = await view();
  assert.equal(v.status, "asking");
  assert.equal(started.length, 1);
  assert.ok(v.events.some((e) => e.text === "No blood centre within 25 km reports enough stock. Asking donors"));
  assert.deepEqual(v.stock.map((c) => [c.name, c.old, c.enough]), [["Ring Road Blood Bank", true, false]]);
});

test("planned treatment skips the stock check, and only the hospital's staff may use stock", async () => {
  const s = createService({ store: memoryStore(), teamKey: "k", startWaves: async () => {} });
  const { run } = await s.createDemo({ key: "k" });
  const date = new Date(Date.now() + 10 * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);
  const planned = (await s.createRequest(run, { group: "O+", units: 1, hospitalId: "city", date })).id;
  await s.confirmRequest(run, planned);
  const v = await s.getRequest(run, planned, { hospitals: ["city"] });
  assert.equal(v.status, "asking");
  assert.deepEqual(v.stock, []);

  const urgent = (await s.createRequest(run, { group: "O+", units: 1, hospitalId: "city", hours: 6 })).id;
  await s.confirmRequest(run, urgent);
  assert.deepEqual((await s.getRequest(run, urgent)).stock, []); // nobody signed in
  const route = createRouter(s);
  const post = (claims) => route({ method: "POST", path: `/runs/${run}/requests/${urgent}/stock`, body: JSON.stringify({ centreId: "civic" }), claims });
  assert.equal((await post(null)).status, 401);
  assert.equal((await post({ "cognito:groups": "lakeside" })).status, 403);
  assert.equal((await post({ "cognito:groups": "city" })).status, 200);
});
