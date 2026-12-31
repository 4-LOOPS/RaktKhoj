// The cities a demo can be set in. Hospitals and blood banks are real places from OpenStreetMap (places.json).
// Their phone numbers and blood stock are invented and marked as samples; every donor is invented.
import { readFileSync } from "node:fs";
import { HOSPITALS, placeAt } from "./domain.mjs";

const PLACES = JSON.parse(readFileSync(new URL("./places.json", import.meta.url)));

/** Every city's hospitals use the same ids. The first two match the two staff sign-in groups, so they work in any city.
 * The others have no staff sign-in, so only the public demo offers them. */
const HOSPITAL_SLOTS = [...HOSPITALS.map(({ id, phone }) => ({ id, phone })),
  { id: "h3", phone: "555 0120" }, { id: "h4", phone: "555 0130" }, { id: "h5", phone: "555 0150" }, { id: "h6", phone: "555 0160" }];
const STAFFED = HOSPITALS.length;

// Blood banks in their place in the demo story: near with stock, a little farther, farther with old figures, beyond 25 km.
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
  banks: SAMPLE_BANKS.map(([id, name, km, dir], i) => ({ id, name, phone: BANK_SLOTS[i][1], ...placeAt(HOSPITALS[0], km, dir) })),
};

const build = (c) => ({
  id: c.id, name: c.name, hi: c.hi,
  hospitals: c.hospitals.map((h, i) => ({ ...HOSPITAL_SLOTS[i], name: h.name, lat: h.lat, lon: h.lon })),
  banks: c.banks.map((b, i) => ({ id: BANK_SLOTS[i][0], name: b.name, phone: BANK_SLOTS[i][1], lat: b.lat, lon: b.lon })),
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
export const centresOf = (city, createdAt) => city.banks.map((b, i) => ({
  ...b, updatedAt: new Date(Date.parse(createdAt) - BANK_SLOTS[i][2] * 60 * 1000).toISOString(), stock: BANK_SLOTS[i][3],
}));

/** For the website's city list. */
export const cityList = () => CITIES.map(({ id, name, hi }) => ({ id, name, hi }));
