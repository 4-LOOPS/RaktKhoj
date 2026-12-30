import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CAN_ASK, GROUPS, addDays, indiaDate, isDate, isResting, nextDonors, restUntil, roughDirection, whyNotReady,
} from "../src/domain.mjs";

const NOW = Date.parse("2026-12-30T06:00:00Z");
const today = indiaDate(NOW);
const hospital = { lat: 21.15, lon: 79.09 };
let n = 0;
const donor = (over = {}) => ({
  id: `x${n++}`, group: "B-", sex: "M", birthYear: 1990, weightOk: true, consent: true, lastDonation: null,
  numberStatus: "ok", missed: 0, openRequest: null, lastAskedAt: null, maxKm: 50, lat: hospital.lat, lon: hospital.lon, ...over,
});
const north = (km) => ({ lat: hospital.lat + km / 111.2 });

test("all 64 patient and donor pairs follow the ABO and Rh rules for red cells", () => {
  const parts = (g) => ({ a: g.includes("A"), b: g.includes("B"), rh: g.endsWith("+") });
  let pairs = 0;
  for (const patient of GROUPS) for (const from of GROUPS) {
    const p = parts(patient), d = parts(from);
    const safe = (!d.a || p.a) && (!d.b || p.b) && (!d.rh || p.rh);
    assert.equal(CAN_ASK[patient].includes(from), safe, `${from} to ${patient}`);
    pairs++;
  }
  assert.equal(pairs, 64);
});

test("rest ends exactly 90 days after for men and 120 for women", () => {
  for (const [sex, days] of [["M", 90], ["F", 120], ["X", 120]]) {
    const resting = (ago) => isResting({ sex, lastDonation: addDays(today, -ago) }, today);
    assert.equal(resting(days - 1), true, `${sex} day before`);
    assert.equal(resting(days), false, `${sex} on the day`);
    assert.equal(resting(days + 1), false, `${sex} day after`);
  }
  assert.equal(restUntil({ sex: "F", lastDonation: null }), null);
});

test("dates use the Indian calendar and reject impossible days", () => {
  assert.equal(indiaDate(Date.parse("2026-12-30T18:29:00Z")), "2026-12-30");
  assert.equal(indiaDate(Date.parse("2026-12-30T18:30:00Z")), "2026-12-31");
  assert.equal(isDate("2028-02-29"), true);
  for (const bad of ["2027-02-29", "2026-13-01", "yesterday", "", null, 5]) assert.equal(isDate(bad), false);
});

test("each reason for skipping a donor is found", () => {
  const code = (over) => whyNotReady(donor(over), NOW)?.code ?? null;
  assert.equal(code({}), null);
  assert.equal(code({ consent: false }), "no-consent");
  assert.equal(code({ numberStatus: "bad" }), "bad-number");
  assert.equal(code({ birthYear: 2008 }), "age"); // may still be 17
  assert.equal(code({ birthYear: 2007 }), null);
  assert.equal(code({ birthYear: 1965 }), "age"); // first-time donor above 60
  assert.equal(code({ birthYear: 1965, lastDonation: "2025-01-01" }), null);
  assert.equal(code({ birthYear: 1960, lastDonation: "2025-01-01" }), "age");
  assert.equal(code({ weightOk: false }), "weight");
  assert.equal(code({ lastDonation: "2026-12-01" }), "resting");
  assert.equal(code({ openRequest: "r1" }), "busy");
  assert.equal(code({ missed: 2 }), null);
  assert.equal(code({ missed: 3 }), "unconfirmed");
  assert.equal(code({ lastAskedAt: NOW - 1000 }), "asked");
});

test("donors are ordered by group, then reliability, then distance", () => {
  const list = [
    donor({ id: "other", group: "B-", ...north(1) }),
    donor({ id: "missed", group: "B+", missed: 2, ...north(2) }),
    donor({ id: "far", group: "B+", ...north(4) }),
    donor({ id: "near", group: "B+", ...north(3) }),
  ];
  const out = nextDonors(list, { group: "B+", hospital }, new Set(), 1, NOW);
  assert.deepEqual(out.list.map((c) => c.donor.id), ["near", "far", "missed", "other"]);
});

test("distance widens with each wave, and skips ahead if nobody is close", () => {
  const list = [donor({ id: "a", ...north(4) }), donor({ id: "b", ...north(8) }), donor({ id: "c", ...north(40) })];
  const next = (wave, tried) => nextDonors(list, { group: "B-", hospital }, new Set(tried), wave, NOW);
  assert.equal(next(1, []).radius, 5);
  assert.equal(next(2, ["a"]).radius, 10);
  assert.equal(next(1, ["a", "b"]).radius, 50);
  assert.equal(next(9, ["a", "b", "c"]).list.length, 0);
});

test("O- donors are asked last, unless the patient is O-", () => {
  const list = [donor({ id: "o", group: "O-", ...north(1) }), donor({ id: "b", ...north(40) })];
  const ids = (group, tried = []) =>
    nextDonors(list, { group, hospital }, new Set(tried), 1, NOW).list.map((c) => c.donor.id);
  assert.deepEqual(ids("B-"), ["b"]);
  assert.deepEqual(ids("B-", ["b"]), ["o"]);
  assert.deepEqual(ids("O-"), ["o"]);
});

test("a donor's own travel limit is respected, and direction is only rough", () => {
  const list = [donor({ maxKm: 5, ...north(8) })];
  assert.equal(nextDonors(list, { group: "B-", hospital }, new Set(), 4, NOW).list.length, 0);
  assert.equal(roughDirection(hospital, { lat: 21.16, lon: 79.092 }) % 45, 0);
});
