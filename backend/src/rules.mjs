// Live mode's medical rules, kept in one place so a clinician can review and change them.
// These rules only choose whom to ask. The blood centre screens every donor and decides
// what a patient is given. Nothing here is a medical clearance.
//
// Sources (checked 1 January 2027, not yet reviewed by a transfusion specialist):
// - Drugs and Cosmetics (Second Amendment) Rules, 2020, Schedule F Part XII-B: age 18 to 65,
//   weight at least 45 kg, at least 90 days between whole blood donations for men and 120 for women.
// - National Blood Transfusion Council, Guidelines for Blood Donor Selection and Blood Donor
//   Referral, 2017: 12 months' wait after a tattoo, piercing or major surgery; 12 months after
//   giving birth; 6 months after a minor procedure.
export const RULES = {
  reviewed: false,
  minAge: 18,
  maxAge: 65,
  firstTimeMaxAge: 60,
  minWeightKg: 45,
  gapDays: { M: 90, F: 120, other: 120 },
  // Questions asked again before each donation. Any "yes" stops the donor being asked for now.
  screening: [
    { id: "recent", months: 0, text: "Have you given blood in the last 3 months (4 months for women)?" },
    { id: "unwell", months: 0, text: "Do you have a fever, cold or any illness today?" },
    { id: "tattoo", months: 12, text: "A tattoo, piercing or major surgery in the last 12 months?" },
    { id: "birth", months: 12, text: "Pregnant, or given birth or breastfeeding in the last 12 months?" },
    { id: "medicine", months: 0, text: "Are you taking antibiotics or other medicines the blood centre should know about?" },
  ],
};

export const GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
export const RARE = ["Oh+", "Oh-"]; // Bombay, confirmed by the hospital's laboratory
export const ALL_GROUPS = [...GROUPS, ...RARE];
export const COMPONENTS = ["whole", "red-cells", "platelets", "plasma", "other"];
export const COMPONENT_NAME = {
  whole: "Whole blood", "red-cells": "Packed red blood cells", platelets: "Platelets", plasma: "Plasma", other: "Other (hospital-specified)",
};

// Red cells and whole blood: donor groups whose red cells a patient can usually receive.
const RED = {
  "O-": ["O-"], "O+": ["O+", "O-"],
  "A-": ["A-", "O-"], "A+": ["A+", "A-", "O+", "O-"],
  "B-": ["B-", "O-"], "B+": ["B+", "B-", "O+", "O-"],
  "AB-": ["AB-", "A-", "B-", "O-"], "AB+": GROUPS,
  "Oh+": ["Oh+", "Oh-"], "Oh-": ["Oh-"],
};
// Plasma goes the other way: AB plasma suits everyone, O plasma only O patients. Rh does not matter.
// Donor ABO group -> patient ABO groups its plasma suits.
const PLASMA_ABO = { AB: ["O", "A", "B", "AB"], A: ["A", "O"], B: ["B", "O"], O: ["O"] };
const abo = (g) => g.replace(/[+-]$/, "");

/**
 * Donor groups to ask, best first, for one patient group and component.
 * Returns [] when the group is unknown: donors are asked only after the hospital confirms it.
 * Platelets and "other" ask the same group only: the blood centre decides any exception.
 */
export function donorGroupsFor(group, component) {
  if (!ALL_GROUPS.includes(group)) return [];
  if (RARE.includes(group)) return RED[group]; // Bombay patients can only be given Bombay blood
  if (component === "whole" || component === "red-cells") {
    const list = RED[group];
    return [group, ...list.filter((g) => g !== group)];
  }
  if (component === "plasma") {
    const groups = GROUPS.filter((g) => PLASMA_ABO[abo(g)].includes(abo(group)));
    return [...groups.filter((g) => abo(g) === abo(group)), ...groups.filter((g) => abo(g) !== abo(group))];
  }
  return [group];
}

const DAY = 24 * 3600 * 1000;
export const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
export const indiaDate = (ms) => new Date(ms + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

/** First day this donor may give whole blood again, or null if no donation is recorded. */
export function nextDonation(donor) {
  if (!donor.lastDonation) return null;
  return addDays(donor.lastDonation, RULES.gapDays[donor.sex] ?? RULES.gapDays.other);
}

/** Why this donor should not be asked now, or null. Only simple declared facts; the centre screens properly. */
export function notEligible(donor, nowMs) {
  const today = indiaDate(nowMs);
  if (!donor.birthDate) return { code: "age", text: "Birth date missing" };
  const age = ageOn(donor.birthDate, today);
  if (age < RULES.minAge) return { code: "age", text: `Must be ${RULES.minAge} or older` };
  const max = donor.lastDonation ? RULES.maxAge : RULES.firstTimeMaxAge;
  if (age > max) return { code: "age", text: "Above the donor age limit" };
  if (!donor.weightOk) return { code: "weight", text: `Below ${RULES.minWeightKg} kg` };
  const next = nextDonation(donor);
  if (next && today < next) return { code: "resting", text: "Resting after a donation", until: next };
  if (donor.deferredUntil && today < donor.deferredUntil) return { code: "deferred", text: "Waiting after a screening answer", until: donor.deferredUntil };
  return null;
}

export function ageOn(birthDate, today) {
  const [y, m, d] = birthDate.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}

/** The screening answers that stop a donor now, with the date they may be asked again. */
export function screen(answers, today) {
  let until = null;
  const stops = [];
  for (const q of RULES.screening) {
    if (answers?.[q.id] !== true) continue;
    stops.push(q.id);
    if (q.months) {
      const d = new Date(`${today}T00:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() + q.months);
      const day = d.toISOString().slice(0, 10);
      if (!until || day > until) until = day;
    }
  }
  return { ok: stops.length === 0, stops, until };
}
