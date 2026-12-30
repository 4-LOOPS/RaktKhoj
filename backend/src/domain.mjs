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
};

export const RADII = [5, 10, 25, 50];
export const ASKS_PER_MISSING = 3;
export const SPARE_DONORS = 1;
export const MISSED_LOWER = 2;
export const MISSED_PAUSE = 3;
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

export function distanceKm(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** Compass direction rounded to 45 degrees, so a home cannot be pinpointed. */
export function roughDirection(from, to) {
  const y = (to.lon - from.lon) * Math.cos(rad(from.lat));
  const deg = (Math.atan2(y, to.lat - from.lat) * 180) / Math.PI;
  return ((Math.round(deg / 45) * 45) + 360) % 360;
}

/** Why this donor cannot be asked for anything right now, or null if ready. */
export function whyNotReady(donor, now) {
  const today = indiaDate(now);
  const year = Number(today.slice(0, 4));
  const oldestAge = year - donor.birthYear;
  if (!donor.consent) return { code: "no-consent", text: "Has not agreed to alerts" };
  if (donor.numberStatus === "bad") return { code: "bad-number", text: "Number not working" };
  if (oldestAge - 1 < 18) return { code: "age", text: "Must be 18 or older" };
  if (oldestAge > (donor.lastDonation ? 65 : 60)) return { code: "age", text: "Above the donor age limit" };
  if (!donor.weightOk) return { code: "weight", text: "Below 45 kg" };
  if (isResting(donor, today)) return { code: "resting", text: "Resting", until: restUntil(donor) };
  if (donor.openRequest) return { code: "busy", text: "Already helping or being asked" };
  if (donor.missed >= MISSED_PAUSE) return { code: "unconfirmed", text: "Not confirmed lately" };
  if (donor.lastAskedAt && now - donor.lastAskedAt < ASK_GAP_MS) return { code: "asked", text: "Asked recently" };
  return null;
}

/** Same check, plus group and distance for one request. */
export function whyNotAsked(donor, { group, hospital }, now) {
  if (!CAN_ASK[group].includes(donor.group)) return { code: "group", text: "Different blood group" };
  const reason = whyNotReady(donor, now);
  if (reason) return reason;
  const km = distanceKm(hospital, donor);
  if (km > donor.maxKm) return { code: "travel", text: `Travels up to ${donor.maxKm} km` };
  if (km > RADII.at(-1)) return { code: "far", text: "Too far away" };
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
  const start = Math.min(wave - 1, RADII.length - 1);
  for (const pool of pools) {
    for (const radius of RADII.slice(start)) {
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
