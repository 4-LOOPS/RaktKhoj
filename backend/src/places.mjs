// The cities a demo can be set in. Hospitals and blood banks are real places from OpenStreetMap (places.json).
// Their phone numbers and blood stock are invented and marked as samples; every donor is invented.
import { readFileSync } from "node:fs";
import { HOSPITALS, placeAt } from "./domain.mjs";

const PLACES = JSON.parse(readFileSync(new URL("./places.json", import.meta.url)));

/** Every city's hospitals use the same ids, in order. The first two match the two staff sign-in groups, so they work in any city.
 * The others have no staff sign-in, so only the public demo offers them. Every phone number is an invented sample. */
const FIRST_SLOTS = [...HOSPITALS.map(({ id, phone }) => ({ id, phone })),
  { id: "h3", phone: "555 0120" }, { id: "h4", phone: "555 0130" }, { id: "h5", phone: "555 0150" }, { id: "h6", phone: "555 0160" }];
const hospitalSlot = (i) => FIRST_SLOTS[i] ?? { id: `h${i + 1}`, phone: `555 ${String(2000 + i).padStart(4, "0")}` };
const STAFFED = HOSPITALS.length;

// Blood banks in their place in the demo story: near with stock, a little farther, farther with old figures, beyond 25 km.
// A city with fewer real blood banks leaves some places empty; places.json gives each bank its place ("slot", 1 to 4).
// id, sample phone, minutes since it last reported, sample stock. Fresh B− is never enough near the hospital,
// so the main demo story still asks donors, while O+ is found in stock.
const BANK_SLOTS = [
  ["bank1", "555 0170", 40, { "O+": 6, "A+": 4, "B+": 5, "AB+": 2, "A-": 1 }],
  ["bank2", "555 0145", 120, { "O+": 2, "B+": 2, "A+": 1, "AB-": 1 }],
  ["bank3", "555 0188", 540, { "B-": 2, "O-": 1, "O+": 3, "A-": 1 }],
  ["bank4", "555 0110", 60, { "B-": 4, "O-": 3, "AB-": 2 }],
];

// The invented city that came before: tests and old links still use it. The website always picks a real city.
const SAMPLE_BANKS = [["civic", "Civic Blood Centre", 3.1, 60], ["lakeside-bc", "Lakeside Blood Centre", 6.4, 110], ["ringroad", "Ring Road Blood Bank", 13.5, 230], ["district", "District Blood Centre", 38, 300]];
const SAMPLE = {
  id: "sample", name: "Sample city", hi: "नमूना शहर", hospitals: HOSPITALS,
  banks: SAMPLE_BANKS.map(([id, name, km, dir], i) => ({ id, name, phone: BANK_SLOTS[i][1], slot: i, ...placeAt(HOSPITALS[0], km, dir) })),
};

// Real cities: sample stock that looks like a real blood bank's board. Each bank gets its own figures,
// the same every time (worked out from its name). Common groups in the tens, rare negative groups in ones.
// The demo story stays the same: near the hospital there is no fresh B− or O−, and O+ is plentiful.
const PROFILES = [
  { minutes: 40, stock: { "O+": 38, "B+": 34, "A+": 24, "AB+": 9, "O-": 1, "A-": 2, "B-": 0, "AB-": 1 } },
  { minutes: 120, stock: { "O+": 17, "B+": 15, "A+": 11, "AB+": 4, "O-": 0, "A-": 1, "B-": 1, "AB-": 0 } },
  { minutes: 540, stock: { "O+": 23, "B+": 20, "A+": 14, "AB+": 6, "O-": 2, "A-": 1, "B-": 3, "AB-": 1 } },
  { minutes: 60, stock: { "O+": 46, "B+": 41, "A+": 31, "AB+": 12, "O-": 5, "A-": 3, "B-": 6, "AB-": 2 } },
];
const RARE = ["O-", "A-", "B-", "AB-"];
function seeded(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) % 1000) / 1000;
}
function realStock(name, slot) {
  const next = seeded(name), { minutes, stock } = PROFILES[slot];
  const scale = 0.7 + next() * 0.6; // a bigger or smaller bank
  const units = Object.fromEntries(Object.entries(stock).map(([g, n]) =>
    [g, RARE.includes(g) ? Math.max(0, n + Math.floor(next() * 3) - 1) : Math.max(1, Math.round(n * scale + (next() - 0.5) * 4))]));
  if (slot < 2) { units["B-"] = 0; units["O-"] = 0; } // near the hospital there is no fresh B− or O−: the demo story asks donors
  // About half an hour either way, never crossing the 6-hour "old figures" line.
  return { minutes: Math.max(10, Math.round(minutes + (next() - 0.5) * 50)), stock: units };
}

const build = (c) => ({
  id: c.id, name: c.name, hi: c.hi, state: c.state, stateHi: c.stateHi,
  hospitals: c.hospitals.map((h, i) => ({ ...hospitalSlot(i), name: h.name, lat: h.lat, lon: h.lon })),
  banks: c.banks.map((b, i) => {
    const slot = (b.slot ?? i + 1) - 1;
    return { id: BANK_SLOTS[slot][0], name: b.name, phone: BANK_SLOTS[slot][1], slot, lat: b.lat, lon: b.lon, sample: realStock(b.name, slot) };
  }),
});

export const CITIES = PLACES.cities.map(build);
const ALL = [...CITIES, SAMPLE];
export const SAMPLE_CITY = "sample";

export const isCity = (id) => ALL.some((c) => c.id === id);
/** A demo made before cities existed has none, and is set in the sample city. */
export const cityOf = (id) => ALL.find((c) => c.id === id) ?? ALL.at(-1);

/** The hospitals a demo offers: in a team demo, only those whose staff can sign in. */
export const hospitalsOf = (meta) => cityOf(meta.city).hospitals.slice(0, meta.real ? STAFFED : undefined);

/** The city's blood banks with their sample stock, as each one last reported it. */
export const centresOf = (city, createdAt) => city.banks.map(({ slot, sample, ...b }) => {
  const { minutes, stock } = sample ?? { minutes: BANK_SLOTS[slot][2], stock: BANK_SLOTS[slot][3] }; // the invented sample city keeps its old figures
  return { ...b, updatedAt: new Date(Date.parse(createdAt) - minutes * 60 * 1000).toISOString(), stock };
});

/** For the website's city list. */
export const cityList = () => CITIES.map(({ id, name, hi, state, stateHi, hospitals }) => ({ id, name, hi, state, stateHi, hospitals: hospitals.length }));
