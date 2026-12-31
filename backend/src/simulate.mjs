// The proof page: many invented requests, asked two ways, with the real matching rules.
// Pure and seeded: the same inputs always give the same answer.
import { CAN_ASK, ASKS_PER_MISSING, GROUPS, HOSPITALS, addDays, indiaDate, nextDonors, placeAt, targetFor, whyNotAsked } from "./domain.mjs";

export const LIMITS = { requests: [100, 300], donors: [500, 1500], yes: [10, 80], miss: [0, 50] };
export const DEFAULTS = { requests: 300, donors: 1500, yes: 30, miss: 20, seed: 1 };
// The only choices the page offers. Their answers are worked out ahead of time, in proof-results.json,
// because one takes 10 to 20 seconds on Lambda. Remake that file with: node src/simulate.mjs
export const PAGE = { yes: [10, 30, 50, 80], miss: [0, 20, 50] };
export const pageKey = (yes, miss) => `${yes}-${miss}`;
const WAVE_MINUTES = 5; // real use waits about 5 minutes between waves
const REPLY_MINUTES = 8; // the usual time to answer, for those who answer at all
const FIRST_REPLY_MINUTES = 2; // nobody reads, decides and answers sooner than this

/** A small seeded random number source, so a result can be checked by anyone. */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Roughly how common each group is in India, in percent.
const SHARE = { "O+": 32, "B+": 32, "A+": 22, "AB+": 8, "O-": 2, "B-": 2, "A-": 1, "AB-": 1 };
const choose = (r, weights) => {
  let x = r() * Object.values(weights).reduce((a, b) => a + b, 0);
  for (const [key, w] of Object.entries(weights)) if ((x -= w) < 0) return key;
  return Object.keys(weights).at(-1);
};

function city(r, size, now) {
  const today = indiaDate(now);
  return Array.from({ length: size }, (_, i) => ({
    id: `s${i}`, group: choose(r, SHARE), sex: r() < 0.5 ? "M" : "F", birthYear: 1966 + Math.floor(r() * 40),
    ...placeAt(HOSPITALS[0], 50 * Math.sqrt(r()), r() * 360), // spread evenly over the area, so most live farther out
    maxKm: Number(choose(r, { 5: 1, 10: 2, 25: 3, 50: 4 })),
    weightOk: true, consent: true, numberStatus: "ok", missed: 0, openRequest: null, lastAskedAt: null,
    lastDonation: r() < 0.25 ? addDays(today, -Math.floor(r() * 120)) : null, // a quarter gave recently
  }));
}

/** Each asked donor: whether they answer, after how long, and what they say. Decided once, for both ways. */
function answers(r, { yes, miss }) {
  const memo = new Map();
  return (id) => {
    if (!memo.has(id)) {
      const answered = r() >= miss / 100;
      memo.set(id, answered ? { at: FIRST_REPLY_MINUTES - (REPLY_MINUTES - FIRST_REPLY_MINUTES) * Math.log(1 - r()), yes: r() < yes / 100 } : null);
    }
    return memo.get(id);
  };
}

/** Rakt Radar: a few at a time, widening, and stop as soon as enough said yes. */
function inWaves(pool, request, answerOf, now) {
  const tried = new Set();
  const yeses = [];
  let wave = 0;
  for (;;) {
    wave += 1;
    const start = (wave - 1) * WAVE_MINUTES;
    const before = yeses.filter((t) => t <= start).length;
    if (before >= request.target) break;
    const { list } = nextDonors(pool, request, tried, wave, now);
    if (!list.length) break;
    for (const { donor } of list.slice(0, (request.target - before) * ASKS_PER_MISSING)) {
      tried.add(donor.id);
      const a = answerOf(donor.id);
      if (a?.yes) yeses.push(start + a.at);
    }
  }
  return outcome(tried.size, yeses, request);
}

/** Calling everyone: every suitable donor within 50 km, all at once. */
function everyone(pool, request, answerOf, now) {
  const { list: all } = allSuitable(pool, request, now);
  const yeses = all.map(({ donor }) => answerOf(donor.id)).filter((a) => a?.yes).map((a) => a.at);
  return outcome(all.length, yeses, request);
}

function allSuitable(pool, request, now) {
  const list = [];
  const tried = new Set();
  for (let wave = 1; ; wave++) { // the same rules, with nobody held back: keep taking until nobody is left
    const next = nextDonors(pool, request, tried, Math.max(wave, 4), now);
    if (!next.list.length) return { list };
    for (const c of next.list) { tried.add(c.donor.id); list.push(c); }
  }
}

function outcome(asked, yeses, request) {
  yeses.sort((a, b) => a - b);
  const enoughAt = yeses.length >= request.target ? yeses[request.target - 1] : null;
  // Someone who says yes after enough have, has to be told they are not needed.
  const notNeeded = enoughAt === null ? 0 : yeses.filter((t) => t > enoughAt).length;
  return { asked, enoughAt, notNeeded, found: yeses.length >= request.units };
}

const clamp = (value, [lo, hi], fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && value !== "" && value !== null ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
};

/** Reads the page's choices, keeping each one inside its limits so the work stays small. */
export function readChoices(query = {}) {
  const pick = (k) => clamp(query[k] ?? DEFAULTS[k], LIMITS[k], DEFAULTS[k]);
  const seed = clamp(query.seed ?? DEFAULTS.seed, [1, 999_999], DEFAULTS.seed);
  return { requests: pick("requests"), donors: pick("donors"), yes: pick("yes"), miss: pick("miss"), seed };
}

export function simulate(choices, now = Date.parse("2027-01-15T06:30:00Z")) {
  const c = readChoices(choices);
  const r = random(c.seed);
  const donors = city(r, c.donors, now);
  // Only donors who could give to each group are looked at, which keeps the work small.
  const byGroup = Object.fromEntries(GROUPS.map((g) => [g, donors.filter((d) => CAN_ASK[g].includes(d.group))]));
  const totals = { waves: [], everyone: [] };
  for (let i = 0; i < c.requests; i++) {
    const group = choose(r, SHARE);
    const units = 1 + Math.floor(r() * 3);
    const request = { group, units, target: targetFor(units), hospital: HOSPITALS[0] };
    const answerOf = answers(r, c);
    // Who may be asked does not change during one request, so check each donor once. The waves still use the real order.
    const pool = byGroup[group].filter((d) => !whyNotAsked(d, request, now));
    totals.waves.push(inWaves(pool, request, answerOf, now));
    totals.everyone.push(everyone(pool, request, answerOf, now));
  }
  const sum = (list) => {
    const found = list.filter((x) => x.enoughAt !== null);
    const times = found.map((x) => x.enoughAt).sort((a, b) => a - b);
    return {
      disturbed: round(avg(list.map((x) => x.asked))),
      notNeeded: round(avg(list.map((x) => x.notNeeded))),
      minutes: times.length ? round(times[Math.floor(times.length / 2)]) : null, // the middle request, so a few slow ones do not hide the usual
      enoughShare: round((100 * found.length) / list.length),
      noneShare: round((100 * list.filter((x) => !x.found).length) / list.length),
    };
  };
  return { choices: c, waveMinutes: WAVE_MINUTES, replyMinutes: REPLY_MINUTES, firstReplyMinutes: FIRST_REPLY_MINUTES, waves: sum(totals.waves), everyone: sum(totals.everyone) };
}

const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const round = (x) => Math.round(x * 10) / 10;

// Run directly to remake the answers the page uses.
const { pathToFileURL } = await import("node:url");
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { writeFileSync } = await import("node:fs");
  const out = {};
  for (const yes of PAGE.yes) for (const miss of PAGE.miss) out[pageKey(yes, miss)] = simulate({ yes, miss });
  writeFileSync(new URL("./proof-results.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
  console.log(`Wrote ${Object.keys(out).length} results to src/proof-results.json`);
}
