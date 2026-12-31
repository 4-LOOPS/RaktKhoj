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

// The first word of a name that people would say, as the website's voice form hears it.
const GENERIC = new Set("hospital hospitals medical college and institute institutes of for the memorial sir saint st research centre center super speciality multispeciality multi government govt general dr university trust".split(" "));
const spoken = (n) => n.toLowerCase().replace(/[.,!?;:"'()]/g, " ").split(/\s+/).find((w) => w.length >= 2 && !GENERIC.has(w));

test("about 400 cities in every state, each with real hospitals and up to 4 real blood banks in the demo's layout", () => {
  assert.ok(CITIES.length >= 300, `${CITIES.length} cities`);
  assert.ok(new Set(CITIES.map((c) => c.state)).size >= 30, "cities in at least 30 states and union territories");
  assert.equal(new Set(CITIES.map((c) => c.id)).size, CITIES.length, "city ids repeat");
  assert.match(RAW.source, /OpenStreetMap contributors/);
  for (const c of RAW.cities) {
    const [h1, h2] = c.hospitals;
    assert.ok(c.hospitals.length >= 2 && c.hospitals.length <= 40, `${c.id}: ${c.hospitals.length} hospitals`);
    assert.ok(c.banks.length <= 4, c.id);
    for (const p of [...c.hospitals, ...c.banks]) assert.match(p.osm, /^(node|way|relation)\/\d+$/, `${c.id}: ${p.name}`);
    for (const p of [...c.hospitals, ...c.banks]) assert.ok(p.name.length <= 70, `${c.id}: ${p.name}`);
    assert.ok(c.hi && /\p{Script=Devanagari}/u.test(c.hi), c.id);
    assert.ok(c.state && /\p{Script=Devanagari}/u.test(c.stateHi), `${c.id}: state`);
    const km = (p) => distanceKm(h1, p);
    assert.ok(km(h2) >= 1 && km(h2) <= 8, `${c.id}: second hospital ${km(h2).toFixed(1)} km away`);
    for (const h of c.hospitals.slice(1)) assert.ok(km(h) >= 0.2 && km(h) <= 10, `${c.id}: ${h.name} is ${km(h).toFixed(1)} km away`);
    assert.equal(new Set(c.hospitals.map((h) => h.name)).size, c.hospitals.length, `${c.id}: hospital names repeat`);
    assert.equal(new Set(c.hospitals.map((h) => spoken(h.name))).size, c.hospitals.length, `${c.id}: two hospitals sound the same`);
    // Each bank keeps its place in the story: the first three nearer and nearer within reach, the fourth beyond it.
    const slots = c.banks.map((b) => b.slot);
    assert.deepEqual(slots, [...slots].sort(), `${c.id}: slots ${slots}`);
    assert.equal(new Set(slots).size, slots.length, c.id);
    const near = c.banks.filter((b) => b.slot <= 3).map(km);
    assert.deepEqual(near, [...near].sort((a, b) => a - b), `${c.id}: banks at ${near}`);
    assert.ok(near.every((k) => k >= 1.5 && k <= 22), `${c.id}: banks at ${near}`);
    for (const b of c.banks.filter((b) => b.slot === 4)) assert.ok(km(b) > STOCK_KM && km(b) <= 60, `${c.id}: the far bank is ${km(b).toFixed(1)} km away`);
    assert.equal(new Set(c.banks.map((b) => b.name.toLowerCase())).size, c.banks.length, `${c.id}: names repeat`);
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
    const first = city.banks.find((b) => b.slot === 0); // the near bank with O+ in its sample stock
    if (first) {
      assert.equal(ov.status, "stock");
      assert.equal(ov.stock[0].name, first.name);
      assert.ok(ov.stock.every((c) => c.km <= STOCK_KM));
    } else if (ov.status === "stock") assert.ok(ov.stock.every((c) => c.km <= STOCK_KM));
    else assert.equal(ov.status, "asking"); // no blood bank near: the request goes to donors

    const b = await ask("B-");
    await s.confirmRequest(run, b);
    assert.equal((await s.getRequest(run, b)).status, "asking");
    assert.equal((await s.ask(started.at(-1))).done, false);
    assert.equal((await s.getRequest(run, b)).counts.asked, 3, "the demo story: 3 B− donors within 5 km");

    // The second hospital is a few km from the donors, so it may need to look farther, or a blood bank near it may have B−.
    const second = await ask("B-", "lakeside");
    const waves = started.length;
    await s.confirmRequest(run, second);
    const sv = await s.getRequest(run, second);
    if (sv.status === "stock") assert.ok(sv.stock.every((c) => c.km <= STOCK_KM));
    else {
      assert.equal(started.length, waves + 1);
      assert.equal((await s.ask(started.at(-1))).done, false);
      assert.ok((await s.getRequest(run, second)).counts.asked >= 1);
    }

    const rare = await ask("O+");
    await s.markBombay(run, rare);
    await s.confirmRequest(run, rare);
    await s.ask(started.at(-1));
    assert.equal((await s.getRequest(run, rare)).counts.asked, 2);

    // Every one of the city's hospitals can ask for blood, and finds stock or donors. A demo holds 20 requests, so start more.
    let more = null, used = 20;
    for (const h of city.hospitals.slice(2)) {
      if (used >= 15) { more = await demoIn(city.id); used = 0; }
      used++;
      const id = await more.ask("A+", h.id);
      await more.s.confirmRequest(more.run, id);
      const v = await more.s.getRequest(more.run, id);
      if (v.status === "asking") await more.s.ask(more.started.at(-1));
      const after = await more.s.getRequest(more.run, id);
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
  const ids = (await s.overview(open)).hospitals.map((h) => h.id);
  assert.deepEqual(ids.slice(0, 6), ["city", "lakeside", "h3", "h4", "h5", "h6"]);
  assert.equal(ids.length, CITIES.find((c) => c.id === "delhi").hospitals.length);
  assert.equal(new Set(CITIES.flatMap((c) => c.hospitals.map((h) => h.phone))).size >= 40, true);
});

test("a city that is not on the list is refused, and the list is served to the website", async () => {
  const s = createService({ store: memoryStore(), startWaves: async () => {} });
  await assert.rejects(s.createDemo({ city: "atlantis" }), { status: 400 });
  const route = createRouter(s, {});
  const res = await route({ method: "GET", path: "/cities", headers: {} });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.cities, cityList());
  assert.deepEqual(res.body.cities.map((c) => Object.keys(c)), CITIES.map(() => ["id", "name", "hi", "state", "stateHi", "hospitals"]));
});
