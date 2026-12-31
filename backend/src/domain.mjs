// The matching rules. Pure functions: no database, no clock, no network.

export const GROUPS = ["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"];

// Red cells only: patient group -> donor groups that can be asked.
// This chooses whom to ask. The blood centre decides what a patient receives.
export const CAN_ASK = {
  "O-": ["O-"],
  "O+": ["O+", "O-"],
  "A-": ["A-", "O-"],
  "A+": ["A+", "A-", "O+", "O-"],
  "B-": ["B-", "O-"],
  "B+": ["B+", "B-", "O+", "O-"],
  "AB-": ["AB-", "A-", "B-", "O-"],
  "AB+": GROUPS,
  // Bombay (Oh) patients can only be given Bombay blood. Ordinary groups never list it, so these rare donors are kept for them.
  "Oh+": ["Oh+", "Oh-"],
  "Oh-": ["Oh-"],
};
export const RARE = ["Oh+", "Oh-"];
export const isRare = (group) => RARE.includes(group);

export const RADII = [5, 10, 25, 50];
// A rare group starts at the widest distance, and may go farther: the blood centre arranges the travel.
export const RARE_RADII = [50, 150, 300];
export const ASKS_PER_MISSING = 3;
export const SPARE_DONORS = 1;
export const MISSED_LOWER = 2;
export const MISSED_PAUSE = 3;
// Planned treatment: blood is given this many days before, which leaves time for testing.
export const LAB_DAYS = 2;
export const PLAN_FROM = 3;
export const PLAN_TO = 30;
// Blood Bridge: a group of donors who take turns for one regular patient.
export const BRIDGE_MIN = 8;
export const BRIDGE_MAX = 10;
export const BRIDGE_TURNS = 6;
const ASK_GAP_MS = 24 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

export const HOSPITALS = [
  { id: "city", name: "City Hospital", phone: "555 0100", lat: 21.15, lon: 79.09 },
  { id: "lakeside", name: "Lakeside Clinic", phone: "555 0140", lat: 21.158, lon: 79.128 },
];

export const targetFor = (units) => units + SPARE_DONORS;

/** Calendar date in India, as YYYY-MM-DD. */
export const indiaDate = (ms) => new Date(ms + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

export const addDays = (date, days) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** A real calendar date in YYYY-MM-DD form. */
export const isDate = (s) =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && addDays(s, 0) === s;

// 2020 rules: 90 days for men, 120 for women. Anyone else gets the longer gap.
export const restDays = (sex) => (sex === "M" ? 90 : 120);

/** First date the donor may give again, or null if they have never donated. */
export const restUntil = ({ sex, lastDonation }) =>
  lastDonation ? addDays(lastDonation, restDays(sex)) : null;

export const isResting = (donor, today) => {
  const until = restUntil(donor);
  return until !== null && today < until;
};

const rad = (d) => (d * Math.PI) / 180;

// ---- Blood centre stock, checked before any donor is asked ----
export const STOCK_KM = 25;
export const STOCK_OLD_HOURS = 6;

/**
 * Centres within STOCK_KM that report red cells this patient can be given, nearest first.
 * `used`: units already taken from each centre, as { centreId: { group: units } }.
 * A figure older than STOCK_OLD_HOURS is marked old: it is shown, but never counts as enough by itself.
 */
export function stockNearby(centres, request, used, now) {
  const groups = CAN_ASK[request.group] ?? [];
  return centres
    .map((c) => {
      const units = Object.fromEntries(groups
        .map((g) => [g, Math.max(0, (c.stock[g] ?? 0) - (used[c.id]?.[g] ?? 0))])
        .filter(([, n]) => n > 0));
      const total = Object.values(units).reduce((a, b) => a + b, 0);
      const old = now - Date.parse(c.updatedAt) > STOCK_OLD_HOURS * 3600 * 1000;
      return { id: c.id, name: c.name, phone: c.phone, km: distanceKm(request.hospital, c), updatedAt: c.updatedAt, old, units, total };
    })
    .filter((c) => c.km <= STOCK_KM && c.total > 0)
    .sort((a, b) => a.km - b.km)
    .map((c) => ({ ...c, enough: !c.old && c.total >= request.units }));
}

/** Which units to take: the patient's own group first, then the others in the matching order. */
export function takeStock(centre, request) {
  const take = {};
  let left = request.units;
  for (const g of CAN_ASK[request.group]) {
    const n = Math.min(left, centre.units[g] ?? 0);
    if (n) { take[g] = n; left -= n; }
  }
  return left ? null : take;
}

export function distanceKm(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** The place this many km from a point, in this direction. */
export function placeAt({ lat, lon }, km, degrees) {
  const a = rad(degrees);
  return { lat: lat + (km * Math.cos(a)) / 111.2, lon: lon + (km * Math.sin(a)) / (111.2 * Math.cos(rad(lat))) };
}

/** Compass direction rounded to 45 degrees, so a home cannot be pinpointed. */
export function roughDirection(from, to) {
  const y = (to.lon - from.lon) * Math.cos(rad(from.lat));
  const deg = (Math.atan2(y, to.lat - from.lat) * 180) / Math.PI;
  return ((Math.round(deg / 45) * 45) + 360) % 360;
}

/** Why this donor cannot be on the list at all for now, whatever the date of giving. */
export function whyNotAble(donor, now) {
  const year = Number(indiaDate(now).slice(0, 4));
  const oldestAge = year - donor.birthYear;
  if (!donor.consent) return { code: "no-consent", text: "Has not agreed to alerts" };
  if (donor.paused) return { code: "paused", text: "Paused by the donor" };
  if (donor.numberStatus === "bad") return { code: "bad-number", text: "Number not working" };
  if (oldestAge - 1 < 18) return { code: "age", text: "Must be 18 or older" };
  if (oldestAge > (donor.lastDonation ? 65 : 60)) return { code: "age", text: "Above the donor age limit" };
  if (!donor.weightOk) return { code: "weight", text: "Below 45 kg" };
  return null;
}

/** Why this donor cannot be asked right now, or null if ready. `on` is the day they would give blood. */
export function whyNotReady(donor, now, on = indiaDate(now)) {
  const unable = whyNotAble(donor, now);
  if (unable) return unable;
  if (isResting(donor, on)) return { code: "resting", text: "Resting", until: restUntil(donor) };
  if (donor.openRequest) return { code: "busy", text: "Already helping or being asked" };
  // Giving now would leave them resting on their turn for a regular patient.
  if (donor.turnOn && addDays(on, restDays(donor.sex)) > donor.turnOn) return { code: "bridge", text: "Saved for a regular patient" };
  if (donor.missed >= MISSED_PAUSE) return { code: "unconfirmed", text: "Not confirmed lately" };
  if (donor.lastAskedAt && now - donor.lastAskedAt < ASK_GAP_MS) return { code: "asked", text: "Asked recently" };
  return null;
}

/** Same check, plus group and distance for one request. */
export function whyNotAsked(donor, { group, hospital, giveBy, exclude }, now) {
  if (!CAN_ASK[group].includes(donor.group)) return { code: "group", text: "Different blood group" };
  if (exclude?.includes(donor.id)) return { code: "turn", text: "Already said they cannot come that day" };
  const reason = whyNotReady(donor, now, giveBy ?? undefined);
  if (reason) return reason;
  const km = distanceKm(hospital, donor);
  if (km > donor.maxKm) return { code: "travel", text: `Travels up to ${donor.maxKm} km` };
  if (km > (isRare(group) ? RARE_RADII : RADII).at(-1)) return { code: "far", text: "Too far away" };
  return null;
}

/**
 * The next group of donors to try, best first.
 * Starts at the wave's distance and widens until someone is found.
 * O- donors are held back until nobody else is left, unless the patient is O-.
 */
export function nextDonors(donors, request, alreadyAsked, wave, now) {
  const ready = donors
    .filter((d) => !alreadyAsked.has(d.id) && !whyNotAsked(d, request, now))
    .map((donor) => ({ donor, km: distanceKm(request.hospital, donor) }));
  const held = (d) => d.group === "O-" && request.group !== "O-";
  const pools = [ready.filter((c) => !held(c.donor)), ready.filter((c) => held(c.donor))];
  const radii = isRare(request.group) ? RARE_RADII : RADII;
  const start = isRare(request.group) ? radii.length - 1 : Math.min(wave - 1, radii.length - 1);
  for (const pool of pools) {
    for (const radius of radii.slice(start)) {
      const list = pool.filter((c) => c.km <= radius);
      if (!list.length) continue;
      const rank = ({ donor, km }) => [
        donor.group === request.group ? 0 : 1,
        donor.missed >= MISSED_LOWER ? 1 : 0,
        km,
      ];
      list.sort((a, b) => {
        const x = rank(a), y = rank(b);
        return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
      });
      return { radius, list, keptForLast: pool === pools[1] };
    }
  }
  return { radius: null, list: [] };
}

// ---- Blood Bridge ----

/** Donors who could join this group, nearest first. Same blood group only. */
export const bridgeCandidates = (bridge, donors, now) => donors
  .filter((d) => d.group === bridge.group && d.regular !== false && !bridge.members.includes(d.id) &&
    !whyNotAble(d, now) && d.missed < MISSED_PAUSE && distanceKm(bridge.hospital, d) <= Math.min(d.maxKm, RADII.at(-1)))
  .sort((a, b) => distanceKm(bridge.hospital, a) - distanceKm(bridge.hospital, b));

/**
 * Who gives on each date. Worked out again every time from what is known, so it is never out of date.
 * Each turn goes to the member who has been ready longest. Changing one turn never changes an earlier one.
 */
export function planTurns(bridge, donors, requests, now) {
  const members = donors.filter((d) => bridge.members.includes(d.id) && d.group === bridge.group && !whyNotAble(d, now));
  const last = new Map(members.map((d) => [d.id, d.lastDonation ?? null]));
  const turns = [];
  for (let i = 0, open = 0; open < BRIDGE_TURNS; i++) {
    const date = addDays(bridge.firstDate, i * bridge.everyDays);
    const giveBy = addDays(date, -LAB_DAYS);
    const mark = bridge.marks[date] ?? {};
    const outside = mark.requestId ? requests.find((r) => r.id === mark.requestId && r.status !== "cancelled") : null;
    const turn = { date, giveBy, donorId: null, backupId: null, requestId: outside?.id ?? null, done: false };
    if (mark.donorId || outside?.status === "closed") {
      turns.push({ ...turn, donorId: mark.donorId ?? null, done: true });
      continue;
    }
    open++;
    if (!outside) {
      const until = (d) => restUntil({ sex: d.sex, lastDonation: last.get(d.id) }) ?? "";
      const [first, second] = members
        .filter((d) => !mark.skip?.includes(d.id) && until(d) <= giveBy)
        .sort((a, b) => until(a).localeCompare(until(b)) || distanceKm(bridge.hospital, a) - distanceKm(bridge.hospital, b));
      if (first) last.set(first.id, giveBy);
      turn.donorId = first?.id ?? null;
      turn.backupId = second?.id ?? null;
    }
    turns.push(turn);
  }
  return turns;
}
