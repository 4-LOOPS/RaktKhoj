// Real cities: real hospitals and blood banks, invented people, sample phones and stock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STOCK_KM, distanceKm } from "../src/domain.mjs";
import { createRouter } from "../src/http.mjs";
import { CITIES, cityList } from "../src/places.mjs";
import { createService } from "../src/service.mjs";
import { memoryStore } from "../src/store-memory.mjs";

const RAW = JSON.parse(readFileSync(new URL("../src/places.json", import.meta.url)));

test("10 cities, each with 6 real hospitals and 4 real blood banks in the demo's layout", () => {
  assert.equal(CITIES.length, 10);
  assert.match(RAW.source, /OpenStreetMap contributors/);
  for (const c of RAW.cities) {
    const [h1, h2] = c.hospitals;
    assert.equal(c.hospitals.length, 6, c.id);
    assert.equal(c.banks.length, 4, c.id);
    for (const p of [...c.hospitals, ...c.banks]) assert.match(p.osm, /^(node|way|relation)\/\d+$/, `${c.id}: ${p.name}`);
    assert.ok(c.hi && /\p{Script=Devanagari}/u.test(c.hi), c.id);
    const km = (p) => distanceKm(h1, p);
    assert.ok(km(h2) >= 1 && km(h2) <= 8, `${c.id}: second hospital ${km(h2).toFixed(1)} km away`);
    for (const h of c.hospitals.slice(1)) assert.ok(km(h) >= 0.3 && km(h) <= 10, `${c.id}: ${h.name} is ${km(h).toFixed(1)} km away`);
    assert.equal(new Set(c.hospitals.map((h) => h.name)).size, 6, `${c.id}: hospital names repeat`);
    const [b1, b2, b3, b4] = c.banks.map(km);
    assert.ok(b1 >= 1.5 && b1 < b2 && b2 < b3 && b3 <= 22 && b3 < STOCK_KM, `${c.id}: banks at ${[b1, b2, b3]}`);
    assert.ok(b4 > STOCK_KM && b4 <= 60, `${c.id}: the far bank is ${b4.toFixed(1)} km away`);
    assert.equal(new Set(c.banks.map((b) => b.name)).size, 4, `${c.id}: names repeat`);
  }
});

test("phone numbers stay invented in every city", () => {
  for (const c of CITIES) for (const p of [...c.hospitals, ...c.banks]) assert.match(p.phone, /^555 \d{4}$/, `${c.id}: ${p.name}`);
});

async function demoIn(city) {
  const started = [];
  const s = createService({ store: memoryStore(), startWaves: async (i) => void started.push(i) });
  const { run } = await s.createDemo({ city });
  const ask = async (group, hospitalId = "city") => {
    const { id } = await s.createRequest(run, { group, units: 1, hospitalId, hours: 12 });
    return id;
  };
  return { s, run, started, ask };
}

for (const city of CITIES) {
  test(`${city.name}: O+ is found in its nearest blood bank, B− asks donors close by, Bombay reaches far`, async () => {
    const { s, run, started, ask } = await demoIn(city.id);
    const o = await ask("O+");
    await s.confirmRequest(run, o);
    const ov = await s.getRequest(run, o);
    assert.equal(ov.status, "stock");
    assert.equal(ov.stock[0].name, city.banks[0].name);
    assert.ok(ov.stock.every((c) => c.km <= STOCK_KM));

    const b = await ask("B-");
    await s.confirmRequest(run, b);
    assert.equal((await s.getRequest(run, b)).status, "asking");
    assert.equal((await s.ask(started.at(-1))).done, false);
    assert.equal((await s.getRequest(run, b)).counts.asked, 3, "the demo story: 3 B− donors within 5 km");

    const second = await ask("B-", "lakeside"); // the second hospital is a few km from the donors, so it may need to look farther
    await s.confirmRequest(run, second);
    assert.equal((await s.ask(started.at(-1))).done, false);
    assert.ok((await s.getRequest(run, second)).counts.asked >= 1);

    const rare = await ask("O+");
    await s.markBombay(run, rare);
    await s.confirmRequest(run, rare);
    await s.ask(started.at(-1));
    assert.equal((await s.getRequest(run, rare)).counts.asked, 2);

    // Every one of the city's hospitals can ask for blood, and finds stock or donors.
    for (const h of city.hospitals.slice(2)) {
      const id = await ask("A+", h.id);
      await s.confirmRequest(run, id);
      const v = await s.getRequest(run, id);
      if (v.status === "asking") await s.ask(started.at(-1));
      const after = await s.getRequest(run, id);
      assert.ok(after.status === "stock" || after.counts.asked > 0, `${h.name}: ${after.status}`);
      assert.equal(after.hospital.name, h.name);
    }

    const view = await s.overview(run);
    assert.deepEqual(view.city, { id: city.id, name: city.name, hi: city.hi });
    assert.deepEqual(view.hospitals.map((h) => h.name), city.hospitals.map((h) => h.name));
  });
}

test("a team demo offers only the two hospitals whose staff can sign in", async () => {
  const s = createService({ store: memoryStore(), teamKey: "k", startWaves: async () => {} });
  const { run } = await s.createDemo({ key: "k", city: "delhi" });
  const staff = { hospitals: ["city", "lakeside"] };
  assert.deepEqual((await s.overview(run, staff)).hospitals.map((h) => h.id), ["city", "lakeside"]);
  await assert.rejects(s.createRequest(run, { group: "B-", units: 1, hospitalId: "h3", hours: 12 }), { status: 400 });
  const { run: open } = await s.createDemo({ city: "delhi" });
  assert.deepEqual((await s.overview(open)).hospitals.map((h) => h.id), ["city", "lakeside", "h3", "h4", "h5", "h6"]);
});

test("a city that is not on the list is refused, and the list is served to the website", async () => {
  const s = createService({ store: memoryStore(), startWaves: async () => {} });
  await assert.rejects(s.createDemo({ city: "atlantis" }), { status: 400 });
  const route = createRouter(s, {});
  const res = await route({ method: "GET", path: "/cities", headers: {} });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.cities, cityList());
  assert.deepEqual(res.body.cities.map((c) => Object.keys(c)), CITIES.map(() => ["id", "name", "hi"]));
});
