// Live mode: permanent donors, real places, hospital verification, real stock only.
// Kept apart from the demo: every key here starts with LIVE#, and nothing here reads RUN# keys.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { subscriptionOf } from "./push.mjs";
import { cellsAround, CELL, distanceKm, geohash, roughDirection, roughPlace, validPoint } from "./geo.mjs";
import {
  ALL_GROUPS, COMPONENTS, COMPONENT_NAME, donorGroupsFor, indiaDate, nextDonation, notEligible, RARE, RULES, screen,
} from "./rules.mjs";

export class LiveError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new LiveError(status, message); };

const PLACES = JSON.parse(readFileSync(new URL("./places.json", import.meta.url)));
const placeId = (kind, osm) => `${kind}-${osm.replace("/", "-")}`;
/** Every real hospital and blood bank, from OpenStreetMap. No phone numbers or stock: those come from staff. */
// A place near two cities is listed under both; keep it once, under the first.
export const ALL_PLACES = [...new Map(PLACES.cities.flatMap((c) => [
  ...c.hospitals.map((h) => ({ id: placeId("h", h.osm), kind: "hospital", name: h.name, lat: h.lat, lon: h.lon, city: c.name, state: c.state })),
  ...c.banks.map((b) => ({ id: placeId("b", b.osm), kind: "bank", name: b.name, lat: b.lat, lon: b.lon, city: c.name, state: c.state })),
]).reverse().map((p) => [p.id, p])).values()].reverse();
const PLACE = new Map(ALL_PLACES.map((p) => [p.id, p]));

const hash = (s) => createHash("sha256").update(String(s)).digest("base64url");
const token = (n = 18) => randomBytes(n).toString("base64url");
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const shortId = () => [...randomBytes(8)].map((b) => ALPHABET[b % ALPHABET.length]).join("");

export const OUTREACH = ["off", "inbox", "on"];
export const URGENCY = ["now", "today", "planned"];
const RADII = [5, 10, 25, 50];
const RARE_RADII = [50, 150, 300];
const ASKS_PER_MISSING = 3;
const SPARE = 1;
const ASK_GAP_MS = 24 * 3600 * 1000;
const FRESH_H = 6, OLD_H = 24;
const DAY = 24 * 3600 * 1000;

const text = (v, max) => typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "";
const phoneOf = (v) => {
  const digits = String(v ?? "").replace(/[^\d+]/g, "");
  return /^\+?\d{10,13}$/.test(digits) ? digits : "";
};
const isDay = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/**
 * @param store  the same store as the demo (memory or DynamoDB)
 * @param push   optional { send(subscription, payload, ttl) -> status }
 * @param tell   optional Telegram sender for live donors who linked a chat
 * @param outreach "off" | "inbox" | "on"
 */
/**
 * @param grant  optional async ({ username, group, description }): adds a staff account to a place's group.
 *               Only the admin page calls it, and never for the admins group itself.
 */
export function createLive({ store, push, now = Date.now, outreach = "off", startWaves = async () => {}, waitSeconds = 300, tell, validSubscription = subscriptionOf, grant, botUrl = "", webUrl = "" }) {
  if (!OUTREACH.includes(outreach)) outreach = "off";
  const iso = (ms = now()) => new Date(ms).toISOString();
  const today = () => indiaDate(now());
  const reqPk = (id) => `LIVE#REQ#${id}`;
  const donorPk = (sub) => `LIVE#DONOR#${hash(sub)}`;
  const hospPk = (id) => `LIVE#HOSP#${id}`;
  const bankPk = (id) => `LIVE#BANK#${id}`;
  const event = (id, said, kind = "info") => ({ put: { pk: reqPk(id), sk: `EVENT#${iso()}#${token(4)}`, at: iso(), text: said, kind } });
  const audit = (who, action, target) => ({
    put: { pk: `LIVE#AUDIT#${iso().slice(0, 7)}`, sk: `${iso()}#${token(4)}`, who: who ? hash(who) : "system", action, target },
  });

  // ---- Limits: a small counter per window, so one person cannot flood hospitals or donors ----
  async function limit(key, max, windowSec) {
    const slot = Math.floor(now() / 1000 / windowSec);
    const pk = "LIVE#RATE", sk = `${key}#${slot}`;
    for (let i = 0; i < 5; i++) {
      const row = await store.get(pk, sk);
      if (!row) {
        if (await store.transact([{ put: { pk, sk, n: 1, expires: (slot + 2) * windowSec } }])) return;
      } else {
        if (row.n >= max) fail(429, "Too many tries. Please wait a little and try again.");
        if (await store.transact([{ pk, sk, when: { n: row.n }, set: { n: row.n + 1 } }])) return;
      }
    }
    fail(429, "Busy. Please try again.");
  }

  // ---- Places: real hospitals and blood banks, with details only their staff can add ----
  async function placeDetails() {
    const rows = await store.list("LIVE#PLACE");
    return new Map(rows.map((r) => [r.sk, r]));
  }
  const publicPlace = (p, details, from) => {
    const d = details.get(p.id);
    return {
      id: p.id, kind: p.kind, name: p.name, city: p.city, state: p.state, lat: p.lat, lon: p.lon,
      km: from ? Math.round(distanceKm(from, p) * 10) / 10 : null,
      address: d?.address ?? null, phone: d?.phone ?? null,
      verified: Boolean(d?.verified), staffed: Boolean(d?.staffed),
    };
  };
  async function nearby({ lat, lon, kind = "hospital", km = 25, max = 30 } = {}) {
    const from = { lat: Number(lat), lon: Number(lon) };
    if (!validPoint(from)) fail(400, "Choose a place in India.");
    km = Math.min(300, Math.max(1, Number(km) || 25));
    const details = await placeDetails();
    let list = ALL_PLACES.filter((p) => p.kind === kind).map((p) => ({ p, d: distanceKm(from, p) }))
      .filter((x) => x.d <= km).sort((a, b) => a.d - b.d).slice(0, Math.min(50, max));
    // Nothing close: show the nearest few anyway, so nobody is left with an empty page.
    if (!list.length) {
      list = ALL_PLACES.filter((p) => p.kind === kind).map((p) => ({ p, d: distanceKm(from, p) }))
        .sort((a, b) => a.d - b.d).slice(0, 5);
    }
    return { places: list.map(({ p }) => publicPlace(p, details, from)), widened: !list.length || list[0].d > km };
  }
  async function searchPlaces({ q = "", kind } = {}) {
    const words = text(q, 60).toLowerCase().split(" ").filter(Boolean);
    if (!words.length) return { places: [] };
    const details = await placeDetails();
    const found = ALL_PLACES.filter((p) => (!kind || p.kind === kind) &&
      words.every((w) => `${p.name} ${p.city} ${p.state}`.toLowerCase().includes(w))).slice(0, 20);
    return { places: found.map((p) => publicPlace(p, details)) };
  }
  const cities = () => ({ cities: PLACES.cities.map((c) => {
    const all = [...c.hospitals, ...c.banks];
    return { id: c.id, name: c.name, hi: c.hi, state: c.state, lat: all.reduce((s, p) => s + p.lat, 0) / all.length, lon: all.reduce((s, p) => s + p.lon, 0) / all.length };
  }) });

  // ---- Blood stock: only what a signed-in centre entered. Never invented. ----
  const stockKey = (component, group) => `STOCK#${component}#${group}`;
  function stateOf(row, need, nowMs) {
    if (!row) return { state: "unknown", units: null, updatedAt: null };
    const age = (nowMs - Date.parse(row.updatedAt)) / 3600000;
    const free = Math.max(0, (row.units ?? 0) - (row.reserved ?? 0));
    const base = { units: free, updatedAt: row.updatedAt };
    if (age > OLD_H) return { ...base, state: "outdated" };
    if (row.status === "unavailable" || free === 0) return { ...base, state: "unavailable" };
    if (age > FRESH_H) return { ...base, state: "call" };
    if (free < need) return { ...base, state: "limited" };
    return { ...base, state: "available" };
  }
  const RANK = { available: 0, limited: 1, call: 2, unknown: 3, outdated: 4, unavailable: 5 };
  async function banksFor({ lat, lon, group, component = "red-cells", units = 1, km = 25, only } = {}) {
    const { places, widened } = await nearby({ lat, lon, kind: "bank", km, max: 30 });
    const known = ALL_GROUPS.includes(group);
    const rows = await Promise.all(places.map((p) => known ? store.get(bankPk(p.id), stockKey(component, group)) : null));
    let list = places.map((p, i) => ({ ...p, group: known ? group : null, component, ...stateOf(rows[i], Number(units) || 1, now()) }));
    if (only === "available") list = list.filter((b) => ["available", "limited", "call"].includes(b.state));
    list.sort((a, b) => RANK[a.state] - RANK[b.state] || a.km - b.km);
    return { banks: list, widened, note: "Stock is shown only when the blood centre's own staff entered it. Always call before you go." };
  }

  // ---- The hospital makes a request. Donors nearby are then asked in waves until enough say yes ----
  function readRequest(body) {
    const group = ALL_GROUPS.includes(body.group) ? body.group : "";
    if (!group) fail(400, "Choose the patient's confirmed blood group.");
    const component = COMPONENTS.includes(body.component) ? body.component : "red-cells";
    const units = Math.round(Number(body.units));
    if (!(units >= 1 && units <= 10)) fail(400, "Choose 1 to 10 units.");
    const hospital = PLACE.get(body.hospitalId);
    if (!hospital || hospital.kind !== "hospital") fail(400, "Choose your hospital.");
    const urgency = URGENCY.includes(body.urgency) ? body.urgency : "today";
    const neededBy = Date.parse(body.neededBy);
    if (!Number.isFinite(neededBy) || neededBy < now() - 3600000 || neededBy > now() + 30 * DAY) fail(400, "Choose when the blood is needed, within 30 days.");
    return {
      group, component, units, urgency, neededBy: iso(neededBy),
      hospital: { id: hospital.id, name: hospital.name, lat: hospital.lat, lon: hospital.lon, city: hospital.city },
      patientRef: text(body.patientRef, 12).toUpperCase() || null,
      hospitalRef: text(body.hospitalRef, 40) || null, componentNote: component === "other" ? text(body.componentNote, 80) || null : null,
      // The ward or desk donors should come to and call. Shown to donors who said yes.
      contact: { name: text(body.contactName, 60) || null, phone: phoneOf(body.contactPhone) || null },
    };
  }

  /** Staff of a hospital make the request; it is confirmed by making it, so asking donors starts at once. */
  async function createRequest(viewer, body = {}) {
    if (!viewer?.sub) fail(401, "Please sign in.");
    if (!mayWork(viewer, body.hospitalId)) fail(403, "You can only ask for blood for your own hospital.");
    const key = typeof body.key === "string" && /^[\w-]{16,64}$/.test(body.key) ? body.key : null;
    if (key) {
      const seen = await store.get("LIVE#KEY", key);
      if (seen) return { id: seen.id, status: (await store.get(reqPk(seen.id), "META"))?.status ?? "pending" };
    }
    const r = readRequest(body);
    await limit(`staff#${hash(viewer.sub)}`, 20, 24 * 3600);
    const id = shortId();
    const createdAt = iso();
    const request = {
      pk: reqPk(id), sk: "META", id, ...r, status: "pending", createdAt, createdBy: hash(viewer.sub),
      wave: 0, starts: 0, accepted: 0, onWay: 0, donated: 0, target: r.units + SPARE,
      // Kept for 30 days after it is needed, then removed by the table's TTL.
      expires: Math.floor(Date.parse(r.neededBy) / 1000) + 30 * 86400,
    };
    const ok = await store.transact([
      { put: request },
      ...(key ? [{ put: { pk: "LIVE#KEY", sk: key, id, expires: Math.floor(now() / 1000) + 86400 } }] : []),
      { put: { pk: hospPk(r.hospital.id), sk: `REQ#${id}`, id, status: "pending", urgency: r.urgency, group: r.group, component: r.component,
        units: r.units, neededBy: r.neededBy, createdAt, expires: request.expires } },
      event(id, `Request made by ${r.hospital.name} staff`),
    ]);
    if (!ok) fail(409, "This request was already made.");
    const { status } = await decide(viewer, id, { action: "approve" });
    return { id, status };
  }

  // Staff who made their own account ask to join for one hospital or blood bank. The team checks
  // each one and adds the account to that place's group by hand (backend/dev/staff-requests.mjs).
  async function applyStaff(viewer, body = {}) {
    if (!viewer?.sub) fail(401, "Please sign in.");
    // The demo's two hospitals can be asked for too, so friends can try the hospital side of the demo.
    const DEMO = { city: "Sample desk: first hospital", lakeside: "Sample desk: second hospital" };
    const place = PLACE.get(body.placeId) ?? (DEMO[body.placeId] ? { id: body.placeId, name: DEMO[body.placeId], kind: "demo" } : null);
    if (!place) fail(400, "Choose your hospital or blood bank from the list.");
    const name = text(body.name, 80), role = text(body.role, 80), phone = text(body.phone, 20);
    if (!name || !role) fail(400, "Add your name and your role.");
    if (!/^\+?[\d\s-]{8,16}$/.test(phone)) fail(400, "Add a work phone number the team can call to check.");
    await limit(`apply#${hash(viewer.sub)}`, 5, 24 * 3600);
    const row = { pk: "LIVE#APPLY", sk: `${hash(viewer.sub)}#${place.id}`, sub: viewer.sub, username: viewer.username ?? null, email: viewer.email ?? null,
      placeId: place.id, placeName: place.name, kind: place.kind, name, role, phone, registration: text(body.registration, 60) || null,
      note: text(body.note, 300) || null, status: "waiting", at: iso() };
    await store.putMany([row]);
    return { status: "waiting" };
  }
  async function myApplications(viewer) {
    if (!viewer?.sub) fail(401, "Please sign in.");
    const rows = (await store.list("LIVE#APPLY")).filter((r) => r.sub === viewer.sub);
    return { applications: rows.map((r) => ({ placeId: r.placeId, placeName: r.placeName, kind: r.kind, status: r.status, reason: r.reason ?? null, at: r.at })) };
  }

  // ---- The Rakt Radar team (the "admins" staff group): check join requests and give access ----
  const DEMO_PLACES = ["city", "lakeside"];
  function mustBeAdmin(viewer) {
    if (!viewer?.sub) fail(401, "Please sign in.");
    if (!viewer.admin) fail(403, "Only the Rakt Radar team can open this page.");
  }
  async function adminApplications(viewer) {
    mustBeAdmin(viewer);
    const rows = (await store.list("LIVE#APPLY")).sort((a, b) => b.at.localeCompare(a.at));
    return { applications: rows.map((r) => ({
      id: r.sk, name: r.name, role: r.role, phone: r.phone, email: r.email ?? null, registration: r.registration ?? null, note: r.note ?? null,
      placeId: r.placeId, placeName: r.placeName, kind: r.kind, city: PLACE.get(r.placeId)?.city ?? null,
      status: r.status, reason: r.reason ?? null, at: r.at, decidedAt: r.decidedAt ?? null,
    })) };
  }
  async function decideApplication(viewer, { id, action, reason } = {}) {
    mustBeAdmin(viewer);
    const row = typeof id === "string" ? await store.get("LIVE#APPLY", id) : null;
    if (!row) fail(404, "This request was not found.");
    if (row.status !== "waiting") fail(409, "This request was already decided.");
    const decided = { decidedAt: iso(), decidedBy: hash(viewer.sub) };
    if (action === "approve") {
      // Only a real place or a demo hospital. The admins group can never be given from the website.
      if (!PLACE.has(row.placeId) && !DEMO_PLACES.includes(row.placeId)) fail(400, "This place is not on the list.");
      if (!grant) fail(503, "Approving from the website is not set up here. Use backend/dev/staff-requests.mjs.");
      await grant({ username: row.username ?? row.sub, group: row.placeId, description: row.placeName });
      await store.transact([{ pk: row.pk, sk: row.sk, set: { status: "approved", ...decided } }, audit(viewer.sub, "approve-staff", row.placeId)]);
    } else if (action === "reject") {
      const why = text(reason, 200);
      if (!why) fail(400, "Give a reason, so the person knows why.");
      await store.transact([{ pk: row.pk, sk: row.sk, set: { status: "rejected", reason: why, ...decided } }, audit(viewer.sub, "reject-staff", row.placeId)]);
    } else fail(400, "Unknown action.");
    return adminApplications(viewer);
  }

  async function loadRequest(id) {
    if (!/^[2-9A-Z]{8}$/.test(id ?? "")) fail(404, "Request not found.");
    const rows = await store.list(reqPk(id));
    const meta = rows.find((r) => r.sk === "META");
    if (!meta) fail(404, "Request not found.");
    const of = (p) => rows.filter((r) => r.sk.startsWith(p));
    return { request: meta, events: of("EVENT#"), matches: of("MATCH#"), messages: of("MSG#"), shares: of("SHARE#") };
  }
  // ---- Hospital staff ----
  const mayWork = (viewer, placeId) => Boolean(viewer?.places?.includes(placeId));
  async function staffRequest(viewer, id) {
    const data = await loadRequest(id);
    if (!mayWork(viewer, data.request.hospital.id)) fail(403, "Only this hospital's staff can open this request.");
    return data;
  }
  async function setStatus(request, status, set = {}, more = []) {
    return store.transact([
      { pk: request.pk, sk: "META", when: { status: request.status, starts: request.starts }, set: { status, ...set } },
      { pk: hospPk(request.hospital.id), sk: `REQ#${request.id}`, set: { status } },
      ...more,
    ]);
  }

  /** The places a signed-in staff member works at, so pages can offer them without asking for an id. */
  function mine(viewer) {
    return { places: (viewer?.places ?? []).filter((p) => PLACE.has(p)).map((p) => ({ id: p, kind: PLACE.get(p).kind, name: PLACE.get(p).name, city: PLACE.get(p).city })) };
  }

  async function queue(viewer) {
    const places = (viewer?.places ?? []).filter((p) => PLACE.get(p)?.kind === "hospital");
    if (!places.length) fail(403, "Your account is not linked to a hospital yet.");
    const rows = (await Promise.all(places.map((p) => store.list(hospPk(p))))).flat();
    const order = { now: 0, today: 1, planned: 2 };
    const open = rows.filter((r) => !["cancelled", "closed", "rejected", "expired"].includes(r.status));
    const waiting = open.filter((r) => ["pending", "info"].includes(r.status))
      .sort((a, b) => order[a.urgency] - order[b.urgency] || a.createdAt.localeCompare(b.createdAt));
    return {
      hospitals: places.map((p) => ({ id: p, name: PLACE.get(p).name })), outreach,
      waiting: waiting.map((r) => ({ ...strip(r), waitingMinutes: Math.round((now() - Date.parse(r.createdAt)) / 60000) })),
      active: open.filter((r) => !["pending", "info"].includes(r.status)).map(strip),
      history: rows.filter((r) => !open.includes(r)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 50).map(strip),
    };
  }
  const strip = ({ pk, sk, expires, ...r }) => r;

  async function staffView(viewer, id) {
    const { request, events, matches, messages } = await staffRequest(viewer, id);
    const { banks } = await banksFor({ ...request.hospital, group: request.group, component: request.component, units: request.units, km: 25 });
    return {
      ...strip(request), tokenHash: undefined, outreach,
      events: events.map((e) => ({ at: e.at, text: e.text, kind: e.kind })),
      donors: matches.map((m) => ({
        ref: m.ref, km: m.km, state: m.state, delivery: m.delivery, attempts: m.attempts ?? [], eta: m.eta ?? null,
        name: ["yes", "on-way", "arrived", "donated", "no-show"].includes(m.state) ? m.name : null,
        phone: ["yes", "on-way", "arrived"].includes(m.state) && m.sharePhone ? m.phone : null,
        canMessage: Boolean(m.messages) && !m.blocked && ["yes", "on-way", "arrived"].includes(m.state),
      })),
      messages: messages.map((x) => ({ at: x.at, from: x.from, ref: x.ref, text: x.text })),
      banks: banks.slice(0, 8),
    };
  }

  /** Starts asking donors for a request the hospital just made. */
  async function decide(viewer, id, { action, group, component, units } = {}) {
    const { request } = await staffRequest(viewer, id);
    const who = viewer.sub;
    if (request.status !== "pending") fail(409, "This request has already started.");
    if (action !== "approve") fail(400, "Unknown action.");
    // Staff may correct the need while confirming it. The group must be known before any donor is asked.
    const fixed = {
      group: ALL_GROUPS.includes(group) ? group : request.group,
      component: COMPONENTS.includes(component) ? component : request.component,
      units: Number(units) >= 1 && Number(units) <= 10 ? Math.round(Number(units)) : request.units,
    };
    if (!ALL_GROUPS.includes(fixed.group)) fail(400, "Confirm the patient's blood group first. Donors are asked only for a confirmed group.");
    const changed = ["group", "component", "units"].filter((k) => fixed[k] !== request[k]);
    const starts = request.starts + 1;
    const mode = outreach;
    const next = mode === "off" ? "approved" : "asking";
    const ok = await store.transact([
      { pk: request.pk, sk: "META", when: { status: request.status, starts: request.starts },
        set: { status: next, ...fixed, target: fixed.units + SPARE, checkedAt: iso(), starts, outreachMode: mode } },
      { pk: hospPk(request.hospital.id), sk: `REQ#${id}`, set: { status: next, group: fixed.group, units: fixed.units, component: fixed.component } },
      event(id, `Confirmed by the hospital${changed.length ? ` (corrected: ${changed.join(", ")})` : ""}`, "ok"),
      event(id, mode === "off" ? "Donor outreach is switched off on this website for now. Call the blood centres listed." :
        mode === "inbox" ? "Matching donors. They will see it on their own page; no outside messages are sent yet." : "Matching donors and telling the nearest first"),
      audit(who, "approve", id),
    ]);
    if (!ok) fail(409, "The request changed. Please reload.");
    if (mode !== "off") await startWaves({ live: true, requestId: id, wave: 1, starts, waitSeconds });
    return { status: next };
  }

  async function stopOutreach(viewer, id) {
    const { request, matches } = await staffRequest(viewer, id);
    if (request.status !== "asking") fail(409, "Donors are not being asked now.");
    if (!await setStatus(request, "approved", { nextCheckAt: null }, [event(id, "Staff stopped asking donors", "stop"), audit(viewer.sub, "stop", id)])) fail(409, "Please reload.");
    await standDown(request, matches, "This request no longer needs more donors. Thank you.", ["asked"]);
    return { status: "approved" };
  }

  async function closeRequest(viewer, id) {
    const { request, matches } = await staffRequest(viewer, id);
    if (["closed", "cancelled", "rejected"].includes(request.status)) return { status: request.status };
    if (!await setStatus(request, "closed", { nextCheckAt: null, closedAt: iso() }, [event(id, "Closed by the hospital", "ok"), audit(viewer.sub, "close", id)])) fail(409, "Please reload.");
    await standDown(request, matches, "This request is closed. Thank you for being ready to help.");
    return { status: "closed" };
  }

  /** Arrived, gave blood or did not come. A donation goes into the donor's own history. */
  async function recordDonor(viewer, id, { ref, outcome } = {}) {
    const { request, matches } = await staffRequest(viewer, id);
    const m = matches.find((x) => x.ref === ref);
    if (!m) fail(404, "Donor not found on this request.");
    if (!["arrived", "donated", "no-show"].includes(outcome)) fail(400, "Choose arrived, donated or did not come.");
    if (!["yes", "on-way", "arrived"].includes(m.state)) fail(409, "This donor is not coming for this request.");
    const day = today();
    const ops = [
      { pk: m.pk, sk: m.sk, when: { state: m.state }, set: { state: outcome, [`${outcome}At`]: iso() } },
      { pk: donorPk(m.sub), sk: `ASK#${id}`, set: { state: outcome } },
      event(id, outcome === "donated" ? `${m.ref} gave blood` : outcome === "arrived" ? `${m.ref} arrived` : `${m.ref} did not come`, outcome === "no-show" ? "stop" : "ok"),
      audit(viewer.sub, `donor-${outcome}`, id),
    ];
    if (outcome !== "arrived") ops.push({ pk: donorPk(m.sub), sk: "PROFILE", when: { openRequest: id }, set: { openRequest: null } });
    if (outcome === "donated") {
      ops.push({ pk: request.pk, sk: "META", when: { donated: request.donated }, set: { donated: request.donated + 1 } });
      ops.push({ put: { pk: donorPk(m.sub), sk: `GAVE#${day}#${id}`, date: day, requestId: id, hospital: request.hospital.name, component: request.component, recordedBy: "hospital" } });
    }
    if (!await store.transact(ops)) fail(409, "That changed. Please reload.");
    if (outcome === "donated") await store.transact([{ pk: donorPk(m.sub), sk: "PROFILE", set: { lastDonation: day } }]);
    return { ok: true };
  }

  // ---- Blood centre staff: their own stock ----
  async function setStock(viewer, bankId, { items } = {}) {
    if (!mayWork(viewer, bankId) || PLACE.get(bankId)?.kind !== "bank") fail(403, "Only this blood centre's staff can change its stock.");
    if (!Array.isArray(items) || !items.length || items.length > 40) fail(400, "Send the stock figures.");
    const at = iso();
    for (const it of items) {
      if (!COMPONENTS.includes(it.component) || !ALL_GROUPS.includes(it.group)) fail(400, "Check the component and blood group.");
      const units = Math.round(Number(it.units));
      if (!(units >= 0 && units <= 9999)) fail(400, "Units must be 0 or more.");
      const sk = stockKey(it.component, it.group);
      const old = await store.get(bankPk(bankId), sk);
      const reserved = Math.min(units, old?.reserved ?? 0);
      const row = { pk: bankPk(bankId), sk, component: it.component, group: it.group, units, reserved,
        status: it.unavailable ? "unavailable" : "available", updatedAt: at, by: hash(viewer.sub), low: units - reserved <= 2 };
      await store.putMany([row, { pk: bankPk(bankId), sk: `HIST#${at}#${token(3)}`, component: it.component, group: it.group, units, status: row.status, by: row.by, expires: Math.floor(now() / 1000) + 180 * 86400 }]);
    }
    await store.transact([audit(viewer.sub, "stock", bankId)]);
    return stock(viewer, bankId);
  }
  async function stock(viewer, bankId) {
    if (!mayWork(viewer, bankId)) fail(403, "Only this blood centre's staff can see its stock details.");
    const rows = await store.list(bankPk(bankId));
    return {
      bank: { id: bankId, name: PLACE.get(bankId)?.name },
      items: rows.filter((r) => r.sk.startsWith("STOCK#")).map((r) => ({ ...strip(r), ...stateOf(r, 1, now()) })),
      history: rows.filter((r) => r.sk.startsWith("HIST#")).slice(-40).reverse().map(strip),
    };
  }
  async function reserve(viewer, bankId, { component, group, units, release = false } = {}) {
    if (!mayWork(viewer, bankId)) fail(403, "Only this blood centre's staff can reserve its stock.");
    const sk = stockKey(component, group);
    const n = Math.round(Number(units));
    if (!(n >= 1)) fail(400, "Reserve at least one unit.");
    for (let i = 0; i < 5; i++) {
      const row = await store.get(bankPk(bankId), sk);
      if (!row) fail(404, "Enter this stock first.");
      const reserved = release ? Math.max(0, (row.reserved ?? 0) - n) : (row.reserved ?? 0) + n;
      if (reserved > row.units) fail(409, "Not enough units to reserve.");
      if (await store.transact([{ pk: row.pk, sk, when: { reserved: row.reserved ?? null }, set: { reserved } }, audit(viewer.sub, release ? "release" : "reserve", bankId)])) return stock(viewer, bankId);
    }
    fail(409, "Busy. Please try again.");
  }

  // ---- Donors: permanent accounts ----
  async function profileOf(sub) {
    const rows = await store.list(donorPk(sub));
    const p = rows.find((r) => r.sk === "PROFILE");
    return { rows, profile: p && !p.deleted ? p : null };
  }
  function availabilityActive(p, nowMs) {
    const a = p.availability ?? {};
    const t = indiaDate(nowMs);
    if (p.paused) return false;
    switch (a.mode) {
      case "now": return nowMs - Date.parse(a.confirmedAt) < 12 * 3600 * 1000;
      case "today": return indiaDate(Date.parse(a.confirmedAt)) === t;
      case "week": return nowMs - Date.parse(a.confirmedAt) < 7 * DAY;
      case "dates": return (a.dates ?? []).includes(t);
      case "away": return Boolean(a.until) && t >= a.until;
      case "any": return true;
      default: return false;
    }
  }
  function publicProfile(p, rows) {
    const gave = rows.filter((r) => r.sk.startsWith("GAVE#")).map(strip).sort((a, b) => b.date.localeCompare(a.date));
    const devices = rows.filter((r) => r.sk.startsWith("PUSH#")).map((r) => ({ id: r.sk.slice(5), label: r.label, addedAt: r.addedAt, lastOkAt: r.lastOkAt ?? null }));
    const asks = rows.filter((r) => r.sk.startsWith("ASK#")).map(strip).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30);
    const why = notEligible(p, now());
    return {
      name: p.name, email: p.email, phone: p.phone ?? null, birthDate: p.birthDate, sex: p.sex, group: p.group, weightOk: p.weightOk,
      lastDonation: p.lastDonation ?? null, nextDonation: nextDonation(p), city: p.city, locality: p.locality ?? null, pin: p.pin ?? null,
      place: p.place ?? null, maxKm: p.maxKm, preferredHospitals: p.preferredHospitals ?? [], regular: Boolean(p.regular),
      channels: p.channels ?? {}, quiet: p.quiet ?? null, availability: p.availability ?? null, available: availabilityActive(p, now()),
      paused: Boolean(p.paused), eligibility: why ? { ok: false, ...why } : { ok: true, text: "Can be asked. The blood centre checks you again before you give." },
      consent: p.consent, sharePhone: Boolean(p.sharePhone), referral: p.referral, referredCount: p.referredCount ?? 0,
      donations: gave, devices, requests: asks, openRequest: p.openRequest ?? null, createdAt: p.createdAt,
      badges: badges(gave.length), rulesReviewed: RULES.reviewed,
      telegram: Boolean(p.telegram), telegramReady: Boolean(botUrl), outreach, sampleDesk: Boolean(p.sampleDesk),
    };
  }
  const badges = (n) => [[1, "First donation"], [3, "Three donations"], [5, "Five donations"], [10, "Ten donations"]].filter(([k]) => n >= k).map(([, b]) => b);

  async function me(viewer) {
    if (!viewer?.donor) fail(401, "Please sign in as a donor.");
    const { rows, profile } = await profileOf(viewer.donor);
    return profile ? { registered: true, profile: publicProfile(profile, rows) } : { registered: false, email: viewer.email ?? null };
  }

  async function prepareGoogleLink(viewer) {
    if (!viewer?.donor) fail(401, "Please sign in as a donor.");
    const expires = Math.floor(now() / 1000) + 300;
    await store.putMany([{ pk: "LIVE#GOOGLE#" + viewer.donor, sk: "LINK", expires }]);
    return { expires };
  }

  function readProfile(body, old) {
    const name = text(body.name, 60);
    if (!name) fail(400, "Enter your name.");
    if (!isDay(body.birthDate)) fail(400, "Enter your date of birth.");
    if (!["M", "F", "other"].includes(body.sex)) fail(400, "Choose an option for sex. It sets the gap between donations.");
    const group = [...ALL_GROUPS, "unknown"].includes(body.group) ? body.group : fail(400, "Choose your blood group, or \"I don't know\".");
    if (RARE.includes(group) && !old?.group?.startsWith("Oh") && body.bombayConfirmed !== true) fail(400, "Bombay group needs a laboratory report. Tick that a lab confirmed it.");
    if (body.lastDonation && (!isDay(body.lastDonation) || body.lastDonation > today())) fail(400, "Check the date of your last donation.");
    const place = { lat: Number(body.place?.lat), lon: Number(body.place?.lon) };
    if (!validPoint(place)) fail(400, "Set your approximate location.");
    const maxKm = Math.round(Number(body.maxKm));
    if (!(maxKm >= 1 && maxKm <= 100)) fail(400, "Choose how far you can travel, 1 to 100 km.");
    const pin = body.pin ? String(body.pin).trim() : "";
    if (pin && !/^[1-9]\d{5}$/.test(pin)) fail(400, "A PIN code has 6 digits.");
    const quiet = body.quiet && /^\d{2}:\d{2}$/.test(body.quiet.from) && /^\d{2}:\d{2}$/.test(body.quiet.to) ? { from: body.quiet.from, to: body.quiet.to } : null;
    return {
      name, birthDate: body.birthDate, sex: body.sex, group, weightOk: body.weightOk === true,
      lastDonation: body.lastDonation || null, city: text(body.city, 60) || null, locality: text(body.locality, 60) || null, pin: pin || null,
      place: roughPlace(place), maxKm, regular: body.regular === true, phone: phoneOf(body.phone) || null,
      preferredHospitals: (Array.isArray(body.preferredHospitals) ? body.preferredHospitals : []).filter((h) => PLACE.get(h)?.kind === "hospital").slice(0, 5),
      channels: { push: body.channels?.push !== false, telegram: body.channels?.telegram === true, email: body.channels?.email === true },
      quiet, sharePhone: body.sharePhone === true,
    };
  }
  const geoKey = (p) => (p.consent?.matching && !p.deleted && ALL_GROUPS.includes(p.group) ? `GEO#${geohash(p.place.lat, p.place.lon, CELL)}` : null);

  async function saveProfile(viewer, body = {}) {
    if (!viewer?.donor) fail(401, "Please sign in as a donor.");
    const { profile: old } = await profileOf(viewer.donor);
    const fields = readProfile(body, old);
    if (!old && body.consent !== true) fail(400, "Please agree to be matched and contacted for nearby blood requests.");
    const pk = donorPk(viewer.donor);
    const consent = old?.consent ?? { matching: iso(), version: 1 };
    const next = { ...(old ?? {}), ...fields, consent, email: viewer.email ?? old?.email ?? null };
    next.gpk = geoKey(next);
    if (!old) {
      const referral = hash(viewer.donor).slice(0, 8);
      const refBy = typeof body.referredBy === "string" && /^[\w-]{8}$/.test(body.referredBy) && body.referredBy !== referral ? body.referredBy : null;
      const row = { pk, sk: "PROFILE", ...next, sub: viewer.donor, referral, referredBy: refBy, createdAt: iso(), availability: { mode: "any", confirmedAt: iso() } };
      row.gpk = geoKey(row);
      const ok = await store.transact([
        { put: row },
        { put: { pk, sk: `CONSENT#${iso()}#${token(3)}`, purpose: "matching", given: true, version: 1 } },
        { put: { pk: `LIVE#REFCODE#${referral}`, sk: "OWNER", owner: pk } },
      ]);
      if (!ok) fail(409, "Your profile was just made. Please reload.");
      if (refBy) {
        const owner = await store.get(`LIVE#REFCODE#${refBy}`, "OWNER");
        if (owner) await store.transact([{ put: { pk: `LIVE#REFCODE#${refBy}`, sk: `JOINED#${hash(pk)}`, at: iso() } }]);
      }
      return me(viewer);
    }
    await store.putMany([{ ...next, pk, sk: "PROFILE" }]);
    return me(viewer);
  }

  async function setAvailability(viewer, { mode, dates, until, paused } = {}) {
    const { profile } = await profileOf(viewer?.donor);
    if (!profile) fail(404, "Make your donor profile first.");
    const a = { mode, confirmedAt: iso() };
    if (!["now", "today", "week", "dates", "away", "any"].includes(mode)) fail(400, "Choose when you are available.");
    if (mode === "dates") {
      a.dates = (Array.isArray(dates) ? dates : []).filter(isDay).filter((d) => d >= today()).slice(0, 31);
      if (!a.dates.length) fail(400, "Choose at least one date.");
    }
    if (mode === "away") a.until = isDay(until) ? until : null;
    await store.transact([{ pk: profile.pk, sk: "PROFILE", set: { availability: a, paused: paused === true ? true : null } }]);
    return me(viewer);
  }

  async function setConsent(viewer, { matching } = {}) {
    const { profile } = await profileOf(viewer?.donor);
    if (!profile) fail(404, "Make your donor profile first.");
    const consent = { ...profile.consent, matching: matching ? iso() : null };
    const next = { ...profile, consent };
    const ok = await store.transact([
      { pk: profile.pk, sk: "PROFILE", set: { consent, gpk: geoKey(next) } },
      { put: { pk: profile.pk, sk: `CONSENT#${iso()}#${token(3)}`, purpose: "matching", given: Boolean(matching), version: 1 } },
    ]);
    if (!ok) fail(409, "That did not save. Please try again.");
    return me(viewer);
  }

  async function addDonation(viewer, { date } = {}) {
    const { profile } = await profileOf(viewer?.donor);
    if (!profile) fail(404, "Make your donor profile first.");
    if (!isDay(date) || date > today()) fail(400, "Check the date.");
    await store.transact([
      { put: { pk: profile.pk, sk: `GAVE#${date}#self-${token(3)}`, date, recordedBy: "donor" } },
      ...(!profile.lastDonation || date > profile.lastDonation ? [{ pk: profile.pk, sk: "PROFILE", set: { lastDonation: date } }] : []),
    ]);
    return me(viewer);
  }

  async function exportData(viewer) {
    const { rows, profile } = await profileOf(viewer?.donor);
    if (!profile) fail(404, "No donor profile.");
    return { exportedAt: iso(), records: rows.map(({ pk, gpk, ...r }) => (r.sk.startsWith("PUSH#") ? { sk: r.sk, label: r.label, addedAt: r.addedAt } : r)) };
  }

  async function deleteAccount(viewer) {
    const { rows, profile } = await profileOf(viewer?.donor);
    if (!profile) return { deleted: true };
    if (profile.openRequest) {
      const data = await loadRequest(profile.openRequest).catch(() => null);
      const m = data?.matches.find((x) => x.sub === viewer.donor);
      if (m && ["asked", "yes", "on-way"].includes(m.state)) {
        await store.transact([{ pk: m.pk, sk: m.sk, set: { state: "withdrew" } }, event(data.request.id, `${m.ref} can no longer come`, "stop")]);
        await recount(data.request.id);
      }
    }
    // Everything about the donor goes. Request rows keep only an anonymous reference ("Donor B").
    for (const a of rows.filter((r) => r.sk.startsWith("ASK#"))) {
      await store.transact([{ pk: reqPk(a.requestId), sk: `MATCH#${hash(profile.pk)}`, set: { name: null, phone: null, sharePhone: false, messages: false, sub: `deleted-${token(6)}` } }]);
    }
    for (const r of rows) await store.remove(r.pk, r.sk);
    if (profile.referral) await store.remove(`LIVE#REFCODE#${profile.referral}`, "OWNER");
    if (profile.telegram) await store.remove(tgChat(profile.telegram), "OWNER");
    await leaveSampleDesks(rows, { deleted: true });
    await store.remove("LIVE#SAMPLEDESK", profile.pk);
    return { deleted: true };
  }

  // ---- Telegram: a real donor links their own chat with a one-time link (the bot's /start) ----
  // The chat number is stored only as a hash in the key that finds its donor; the profile keeps it to send to.
  const TG_LINK_SECONDS = 15 * 60;
  const tgChat = (chat) => `LIVE#TGCHAT#${hash(String(chat))}`;
  async function connectTelegram(viewer) {
    const { profile } = await profileOf(viewer?.donor);
    if (!profile) fail(404, "Make your donor profile first.");
    if (!botUrl) fail(403, "Telegram is not set up here.");
    const t = token(18);
    await store.putMany([{ pk: `LIVE#TGLINK#${t}`, sk: "LINK", donor: profile.pk, expires: Math.floor(now() / 1000) + TG_LINK_SECONDS }]);
    return { url: `${botUrl}?start=${t}` };
  }
  /** The donor pressed Start in Telegram. Returns their name, or null if the link is not a live one, used or old. */
  async function linkChat(t, chat) {
    const link = await store.get(`LIVE#TGLINK#${t}`, "LINK");
    if (!link || link.used || link.expires <= now() / 1000) return null;
    const profile = await store.get(link.donor, "PROFILE");
    if (!profile || profile.deleted) return null;
    const before = await store.get(tgChat(chat), "OWNER");
    if (before?.donor && before.donor !== profile.pk) await unlinkChat(chat); // one chat speaks for one donor
    if (profile.telegram && profile.telegram !== String(chat)) await store.remove(tgChat(profile.telegram), "OWNER");
    const ok = await store.transact([
      { pk: link.pk, sk: link.sk, when: { used: null }, set: { used: true } },
      { pk: profile.pk, sk: "PROFILE", when: { deleted: null }, set: { telegram: String(chat) } },
      { put: { pk: tgChat(chat), sk: "OWNER", donor: profile.pk } },
    ]);
    return ok ? profile.name : null;
  }
  /** /stop in Telegram. Returns whether this chat belonged to a real donor. */
  async function unlinkChat(chat) {
    const owner = await store.get(tgChat(chat), "OWNER");
    if (!owner) return false;
    await store.transact([{ pk: owner.donor, sk: "PROFILE", when: { telegram: String(chat) }, set: { telegram: null } }]);
    await store.remove(owner.pk, owner.sk);
    await leaveSampleDesks(await store.list(owner.donor), { telegram: null }); // no sample desk writes to them either
    return true;
  }
  // ---- The sample desk: a real donor may choose to appear on new sample desks, e.g. to show judges ----
  // They appear with their first name, group and rough age, about 3 km from the desk's hospital, and
  // sample requests may message their own connected Telegram chat. Turning it off takes them off every desk.
  async function setSampleDesk(viewer, { on } = {}) {
    const { rows, profile } = await profileOf(viewer?.donor);
    if (!profile) fail(404, "Make your donor profile first.");
    if (on === true) {
      if (!ALL_GROUPS.includes(profile.group)) fail(400, "Set your blood group first. The sample desk needs it.");
      await store.putMany([{ pk: "LIVE#SAMPLEDESK", sk: profile.pk, at: iso() }]);
    } else {
      await store.remove("LIVE#SAMPLEDESK", profile.pk);
      await leaveSampleDesks(rows, { deleted: true });
    }
    await store.transact([{ pk: profile.pk, sk: "PROFILE", set: { sampleDesk: on === true ? iso() : null } }]);
    return me(viewer);
  }
  /** For a new sample desk: the opted-in donors who can be shown. */
  async function sampleDeskDonors() {
    const out = [];
    for (const m of (await store.list("LIVE#SAMPLEDESK")).slice(0, 20)) {
      const p = await store.get(m.sk, "PROFILE");
      if (!p || p.deleted || !p.sampleDesk || !ALL_GROUPS.includes(p.group)) continue;
      const first = String(p.name).normalize("NFC").split(/\s+/)[0].replace(/[^\p{L}\p{M}.'-]/gu, "").slice(0, 20) || "Donor";
      out.push({
        owner: p.pk, key: hash(p.pk).slice(0, 10), name: first, group: p.group, sex: p.sex === "M" || p.sex === "F" ? p.sex : "X",
        birthYear: Number(String(p.birthDate).slice(0, 4)), lastDonation: p.lastDonation ?? null, weightOk: p.weightOk === true, telegram: p.telegram ?? null,
      });
    }
    return out;
  }
  /** Remembers which sample desks hold a copy, so turning it off or /stop reaches them. */
  async function sampleDeskCopied(items) {
    await store.putMany(items.map((c) => ({ pk: c.owner, sk: `SAMPLECOPY#${c.run}`, run: c.run, id: c.id, expires: c.expires })));
  }
  async function leaveSampleDesks(rows, set) {
    for (const c of rows.filter((r) => r.sk.startsWith("SAMPLECOPY#"))) {
      const change = set.deleted ? { deleted: true, telegram: null, consent: false, secret: null } : set;
      await store.transact([{ pk: `RUN#${c.run}`, sk: `DONOR#${c.id}`, when: { id: c.id }, set: change }]).catch(() => false); // never make a row for an ended desk
      if (set.deleted) await store.remove(c.pk, c.sk);
    }
  }

  /** Sends one test message to the donor's own connected chat. */
  async function testTelegram(viewer) {
    const { profile } = await profileOf(viewer?.donor);
    if (!profile) fail(404, "Make your donor profile first.");
    if (!profile.telegram) fail(400, "Connect Telegram first.");
    if (!tell) fail(503, "Telegram messages are not set up here.");
    await limit(`tgtest#${hash(viewer.donor)}`, 3, 600);
    try {
      await tell({ chat: profile.telegram, kind: "live-test", text: `Test successful, ${profile.name}. Blood requests near you can reach you in this chat. To stop, send /stop.` });
    } catch { fail(502, "Telegram did not take the message. Please try again in a minute."); }
    return { sent: true };
  }
  async function disconnectTelegram(viewer) {
    const { profile } = await profileOf(viewer?.donor);
    if (!profile) fail(404, "Make your donor profile first.");
    if (profile.telegram) await unlinkChat(profile.telegram);
    return me(viewer);
  }

  // ---- Devices for Web Push ----
  async function addDevice(viewer, { subscription, label, lang } = {}) {
    const { rows, profile } = await profileOf(viewer?.donor);
    if (!profile) fail(404, "Make your donor profile first.");
    const valid = validSubscription(subscription);
    if (!valid) fail(400, "This browser's notification address could not be used.");
    subscription = valid;
    const id = hash(subscription.endpoint).slice(0, 24);
    if (rows.filter((r) => r.sk.startsWith("PUSH#")).length >= 5 && !rows.some((r) => r.sk === `PUSH#${id}`)) fail(429, "Remove an old device first (at most 5).");
    await store.putMany([{ pk: profile.pk, sk: `PUSH#${id}`, subscription, label: text(label, 40) || "This device", lang: lang === "hi" ? "hi" : "en", addedAt: iso() }]);
    return me(viewer);
  }
  async function removeDevice(viewer, id) {
    const { profile } = await profileOf(viewer?.donor);
    if (!profile) fail(404, "No donor profile.");
    await store.remove(profile.pk, `PUSH#${id}`);
    return me(viewer);
  }
  async function pushTo(donorRows, payload, ttl) {
    const devices = donorRows.filter((r) => r.sk.startsWith("PUSH#"));
    const attempts = [];
    if (!push) return attempts;
    for (const d of devices) {
      let status = 0;
      try { status = await push.send(d.subscription, payload, ttl); } catch { status = 0; }
      const ok = status >= 200 && status < 300;
      attempts.push({ at: iso(), via: "push", device: d.sk.slice(5), result: ok ? "provider-accepted" : "failed", status });
      if (status === 404 || status === 410) await store.remove(d.pk, d.sk); // the browser dropped it
      else if (ok) await store.transact([{ pk: d.pk, sk: d.sk, set: { lastOkAt: iso() } }]);
    }
    return attempts;
  }
  async function testPush(viewer) {
    const { rows, profile } = await profileOf(viewer?.donor);
    if (!profile) fail(404, "No donor profile.");
    await limit(`test#${hash(viewer.donor)}`, 3, 600);
    const attempts = await pushTo(rows, { kind: "test", code: `live-test~${token(4)}`, lang: "en", until: now() + 60000 }, 60);
    if (!attempts.length) fail(400, "Turn on notifications on this device first.");
    return { attempts };
  }

  // ---- Matching and waves ----
  function inQuiet(p, ms) {
    if (!p.quiet) return false;
    const t = new Date(ms + 5.5 * 3600 * 1000).toISOString().slice(11, 16);
    return p.quiet.from < p.quiet.to ? t >= p.quiet.from && t < p.quiet.to : t >= p.quiet.from || t < p.quiet.to;
  }
  /** Donors who may be asked for this request, nearest first, within `km` of the hospital. */
  async function candidates(request, km, tried) {
    const groups = donorGroupsFor(request.group, request.component);
    if (!groups.length) return [];
    const rows = (await Promise.all(cellsAround(request.hospital, km).map((c) => store.byIndex(`GEO#${c}`)))).flat();
    const nowMs = now();
    const list = [];
    for (const p of rows) {
      if (p.sk !== "PROFILE" || p.deleted || tried.has(p.pk)) continue;
      if (!groups.includes(p.group) || !p.consent?.matching) continue;
      const d = distanceKm(request.hospital, p.place);
      if (d > km || d > p.maxKm) continue;
      if (!availabilityActive(p, nowMs) || notEligible(p, nowMs)) continue;
      if (p.openRequest || (p.lastAskedAt && nowMs - p.lastAskedAt < ASK_GAP_MS)) continue;
      // Scarce O− donors are kept for O− patients until the last wave.
      list.push({ p, km: Math.round(d * 10) / 10, rank: groups.indexOf(p.group) });
    }
    return list.sort((a, b) => a.rank - b.rank || a.km - b.km);
  }

  async function ask({ requestId, wave, starts }) {
    const result = { live: true, requestId, wave, starts, waitSeconds };
    const { request, matches } = await loadRequest(requestId);
    if (request.status !== "asking" || request.starts !== starts) return { ...result, done: true };
    if (request.waveStart === starts && request.wave >= wave) return { ...result, done: false };
    const rare = RARE.includes(request.group);
    const radii = rare ? RARE_RADII : RADII;
    const want = rare ? 50 : Math.max(0, (request.target - request.accepted) * ASKS_PER_MISSING);
    const tried = new Set(matches.map((m) => donorPk(m.sub)));
    let asked = 0, told = 0, radius = null;
    for (let i = Math.min(wave - 1, radii.length - 1); i < radii.length && asked === 0; i++) {
      radius = radii[i];
      for (const { p, km } of await candidates(request, radius, tried)) {
        if (asked >= want) break;
        tried.add(p.pk);
        const r = await askOne(request, p, km, wave, starts, matches.length + asked);
        if (r === "stopped") return { ...result, done: true };
        if (r) { asked++; if (r === "told") told++; }
      }
      if (asked) { wave = i + 1; break; }
    }
    if (!asked) {
      await setStatus(request, "none_left", { nextCheckAt: null }, [event(requestId, "No more suitable donors found nearby. Please call the blood centres listed.", "stop")]);
      return { ...result, done: true };
    }
    const dash = asked - told;
    await store.transact([
      { pk: request.pk, sk: "META", when: { status: "asking", starts }, set: { wave, waveStart: starts, radius, nextCheckAt: iso(now() + waitSeconds * 1000) } },
      event(requestId, `Matched ${asked} ${asked === 1 ? "donor" : "donors"} within ${radius} km${told ? `. ${told} told by notification` : ""}${dash ? `. ${dash} only on their own page` : ""}`),
    ]);
    return { ...result, wave, done: false };
  }

  const refName = (n) => `Donor ${n < 26 ? "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[n] : n + 1}`;
  async function askOne(request, p, km, wave, starts, n) {
    const sub = p.sub;
    const ref = refName(n);
    const match = {
      pk: request.pk, sk: `MATCH#${hash(p.pk)}`, sub, ref, name: p.name, phone: p.phone, sharePhone: Boolean(p.sharePhone), km, wave,
      state: "asked", delivery: "queued", attempts: [], at: iso(), messages: false, expires: request.expires,
    };
    const ok = await store.transact([
      { pk: request.pk, sk: "META", when: { status: "asking", starts } },
      { put: match },
      { pk: p.pk, sk: "PROFILE", when: { openRequest: null, deleted: null }, set: { openRequest: request.id, lastAskedAt: now() } },
      { put: { pk: p.pk, sk: `ASK#${request.id}`, requestId: request.id, at: iso(), state: "asked", km, group: request.group, component: request.component,
        units: request.units, hospital: request.hospital.name, hospitalId: request.hospital.id, neededBy: request.neededBy, urgency: request.urgency, expires: request.expires } },
    ]);
    if (!ok) {
      const latest = await store.get(request.pk, "META");
      return latest.status !== "asking" || latest.starts !== starts ? "stopped" : null;
    }
    // Only the website, if outreach is "inbox", during quiet hours for a planned need, or if the donor turned push off.
    if (outreach !== "on" || p.channels?.push === false || (request.urgency !== "now" && inQuiet(p, now()))) {
      await store.transact([{ pk: match.pk, sk: match.sk, set: { delivery: "dashboard" } }]);
      return "inbox";
    }
    await store.transact([{ pk: match.pk, sk: match.sk, set: { delivery: "sending" } }]);
    const rows = await store.list(p.pk);
    const ttl = Math.max(60, Math.min(24 * 3600, Math.floor((Date.parse(request.neededBy) - now()) / 1000)));
    const attempts = await pushTo(rows, { kind: "live", code: `live~${request.id}`, requestId: request.id, lang: "en", until: now() + ttl * 1000 }, ttl);
    let delivery = attempts.some((a) => a.result === "provider-accepted") ? "provider-accepted" : null;
    if (!delivery && tell && p.telegram) {
      try {
        await tell({ chat: p.telegram, kind: "live-ask", group: request.group, hospital: request.hospital.name, km, requestId: request.id,
          text: `Blood donation request nearby: ${request.group} blood is needed about ${km} km from you, at ${request.hospital.name}. Open your donor page to answer: ${webUrl}/#/donor/request/${request.id}` });
        attempts.push({ at: iso(), via: "telegram", result: "telegram-sent" });
        delivery = "telegram-sent";
      } catch { attempts.push({ at: iso(), via: "telegram", result: "failed" }); }
    }
    delivery ??= attempts.length ? "failed" : "dashboard";
    await store.transact([{ pk: match.pk, sk: match.sk, set: { delivery, attempts } }]);
    return delivery === "provider-accepted" || delivery === "telegram-sent" ? "told" : "inbox";
  }

  async function recount(requestId) {
    for (let i = 0; i < 5; i++) {
      const { request, matches } = await loadRequest(requestId);
      const accepted = matches.filter((m) => ["yes", "on-way", "arrived", "donated"].includes(m.state)).length;
      const onWay = matches.filter((m) => m.state === "on-way").length;
      const enough = request.status === "asking" && accepted >= request.target;
      const ok = await store.transact([
        { pk: request.pk, sk: "META", when: { accepted: request.accepted, status: request.status },
          set: { accepted, onWay, ...(enough && { status: "enough", nextCheckAt: null }) } },
        ...(enough ? [{ pk: hospPk(request.hospital.id), sk: `REQ#${requestId}`, set: { status: "enough" } }, event(requestId, "Enough donors said yes. Asking stopped.", "ok")] : []),
      ]);
      if (ok) {
        if (enough) await standDown(request, matches, "Enough donors are coming. Thank you, you are not needed this time.", ["asked"]);
        return;
      }
    }
  }

  /** After the wait: note who did not answer, then stop or ask the next few. */
  async function check({ requestId, wave, starts }) {
    const result = { live: true, requestId, wave: wave + 1, starts, waitSeconds };
    const { request, matches } = await loadRequest(requestId);
    if (request.status !== "asking" || request.starts !== starts) return { ...result, done: true };
    for (const m of matches.filter((x) => x.state === "asked" && x.wave === wave)) {
      await store.transact([
        { pk: m.pk, sk: m.sk, when: { state: "asked" }, set: { state: "expired" } },
        { pk: donorPk(m.sub), sk: `ASK#${requestId}`, set: { state: "expired" } },
        { pk: donorPk(m.sub), sk: "PROFILE", when: { openRequest: requestId }, set: { openRequest: null } },
      ]);
    }
    const latest = await store.get(request.pk, "META");
    return { ...result, done: latest.status !== "asking" || latest.accepted >= latest.target };
  }

  /** Tell donors still waiting that they are not needed, and free them. */
  async function standDown(request, matches, said, states = ["asked", "yes", "on-way"]) {
    for (const m of matches.filter((x) => states.includes(x.state))) {
      await store.transact([
        { pk: m.pk, sk: m.sk, when: { state: m.state }, set: { state: "cancelled" } },
        { pk: donorPk(m.sub), sk: `ASK#${request.id}`, set: { state: "cancelled", note: said } },
        { pk: donorPk(m.sub), sk: "PROFILE", when: { openRequest: request.id }, set: { openRequest: null } },
      ]);
      if (outreach === "on" && ["yes", "on-way"].includes(m.state)) {
        const rows = await store.list(donorPk(m.sub));
        await pushTo(rows, { kind: "live-closed", code: `live~${request.id}`, closed: true, requestId: request.id, lang: "en", until: now() + 3600000 }, 3600);
      }
    }
  }

  // ---- The donor's answer ----
  async function donorMatch(viewer, requestId) {
    if (!viewer?.donor) fail(401, "Please sign in as a donor.");
    const data = await loadRequest(requestId);
    const m = data.matches.find((x) => x.sub === viewer.donor);
    if (!m) fail(404, "This request was not sent to you.");
    return { ...data, m };
  }
  async function invitation(viewer, requestId) {
    const { request, m } = await donorMatch(viewer, requestId);
    if (m.delivery !== "viewed" && !m.viewedAt) await store.transact([{ pk: m.pk, sk: m.sk, set: { viewedAt: iso() } }]);
    const open = request.status === "asking" || (["enough", "approved"].includes(request.status) && ["yes", "on-way", "arrived"].includes(m.state));
    return {
      requestId, state: m.state, open, status: request.status,
      hospital: { id: request.hospital.id, name: request.hospital.name, city: request.hospital.city, lat: request.hospital.lat, lon: request.hospital.lon },
      hospitalPhone: (await placeDetails()).get(request.hospital.id)?.phone ?? null, verified: true,
      group: request.group, component: request.component, componentName: COMPONENT_NAME[request.component], units: request.units,
      neededBy: request.neededBy, urgency: request.urgency, km: m.km, direction: null, eta: m.eta ?? null,
      screening: RULES.screening.map(({ id, text: q }) => ({ id, text: q })), messages: Boolean(m.messages), sharePhone: Boolean(m.sharePhone),
    };
  }
  async function shown(viewer, requestId) {
    const { m } = await donorMatch(viewer, requestId);
    if (m.delivery === "provider-accepted") await store.transact([{ pk: m.pk, sk: m.sk, when: { delivery: "provider-accepted" }, set: { delivery: "shown", shownAt: iso() } }]);
    return { ok: true };
  }

  async function respond(viewer, requestId, { answer, screening, eta, messages, sharePhone, until } = {}) {
    const { request, m } = await donorMatch(viewer, requestId);
    const donor = donorPk(viewer.donor);
    if (answer === "later") {
      if (m.state !== "asked") fail(409, "You already answered.");
      await store.transact([{ pk: m.pk, sk: m.sk, set: { later: iso() } }]);
      return invitation(viewer, requestId);
    }
    if (answer === "no") {
      if (!["asked", "yes", "on-way"].includes(m.state)) fail(409, "You already answered.");
      await store.transact([
        { pk: m.pk, sk: m.sk, when: { state: m.state }, set: { state: m.state === "asked" ? "no" : "withdrew", answeredAt: iso() } },
        { pk: donor, sk: `ASK#${requestId}`, set: { state: m.state === "asked" ? "no" : "withdrew" } },
        { pk: donor, sk: "PROFILE", when: { openRequest: requestId }, set: { openRequest: null } },
        event(requestId, m.state === "asked" ? `${m.ref} cannot come` : `${m.ref} can no longer come`, "stop"),
      ]);
      if (isDay(until)) await store.transact([{ pk: donor, sk: "PROFILE", set: { availability: { mode: "away", until, confirmedAt: iso() } } }]);
      await recount(requestId);
      return invitation(viewer, requestId);
    }
    if (answer !== "yes") fail(400, "Choose an answer.");
    if (m.state !== "asked") fail(409, "You already answered.");
    if (request.status !== "asking") fail(409, "This request no longer needs donors. Thank you.");
    const result = screen(screening, today());
    if (!result.ok) {
      await store.transact([
        { pk: m.pk, sk: m.sk, when: { state: "asked" }, set: { state: "screened-out", answeredAt: iso() } },
        { pk: donor, sk: `ASK#${requestId}`, set: { state: "screened-out" } },
        { pk: donor, sk: "PROFILE", when: { openRequest: requestId }, set: { openRequest: null, ...(result.until && { deferredUntil: result.until }) } },
        event(requestId, `${m.ref} cannot give this time`, "stop"),
      ]);
      await recount(requestId);
      return { ...(await invitation(viewer, requestId)), screenedOut: true, until: result.until };
    }
    const minutes = Math.round(Number(eta));
    const ok = await store.transact([
      { pk: request.pk, sk: "META", when: { status: "asking" } },
      { pk: m.pk, sk: m.sk, when: { state: "asked" }, set: { state: "yes", answeredAt: iso(), eta: minutes >= 5 && minutes <= 600 ? minutes : null, messages: messages === true, sharePhone: sharePhone === true && Boolean(m.phone) } },
      { pk: donor, sk: `ASK#${requestId}`, set: { state: "yes" } },
      event(requestId, `${m.ref} can come${minutes >= 5 ? `, about ${minutes} minutes away` : ""}`, "ok"),
    ]);
    if (!ok) fail(409, "This request no longer needs donors. Thank you.");
    await recount(requestId);
    return invitation(viewer, requestId);
  }

  async function onTheWay(viewer, requestId, { eta } = {}) {
    const { m } = await donorMatch(viewer, requestId);
    if (m.state !== "yes") fail(409, "Say you can come first.");
    const minutes = Math.round(Number(eta));
    await store.transact([
      { pk: m.pk, sk: m.sk, when: { state: "yes" }, set: { state: "on-way", onWayAt: iso(), ...(minutes >= 1 && { eta: minutes }) } },
      { pk: donorPk(viewer.donor), sk: `ASK#${requestId}`, set: { state: "on-way" } },
      event(requestId, `${m.ref} is on the way`, "ok"),
    ]);
    await recount(requestId);
    return invitation(viewer, requestId);
  }

  // ---- Messages between the hospital and a donor who chose to allow them ----
  async function staffMessage(viewer, id, { ref, text: said } = {}) {
    const { request, matches } = await staffRequest(viewer, id);
    const m = matches.find((x) => x.ref === ref);
    if (!m?.messages || m.blocked) fail(403, "This donor has not allowed messages.");
    const words = text(said, 500);
    if (!words) fail(400, "Write a message.");
    await limit(`msg#${id}`, 30, 3600);
    await store.transact([{ put: { pk: request.pk, sk: `MSG#${iso()}#${token(3)}`, at: iso(), from: "hospital", ref, text: words, expires: request.expires } }]);
    return staffView(viewer, id);
  }
  async function donorMessages(viewer, requestId) {
    const { messages, m } = await donorMatch(viewer, requestId);
    return { messages: messages.filter((x) => x.ref === m.ref).map((x) => ({ at: x.at, from: x.from, text: x.text })), blocked: Boolean(m.blocked) };
  }
  async function donorMessage(viewer, requestId, { text: said, block } = {}) {
    const { request, m } = await donorMatch(viewer, requestId);
    if (block) {
      await store.transact([{ pk: m.pk, sk: m.sk, set: { blocked: true, messages: false } }, { put: { pk: "LIVE#REPORT", sk: `${iso()}#${token(4)}`, requestId, from: "donor", text: "Donor blocked messages" } }]);
      return donorMessages(viewer, requestId);
    }
    if (!m.messages || m.blocked) fail(403, "Messages are off for this request.");
    const words = text(said, 500);
    if (!words) fail(400, "Write a message.");
    await limit(`msg#${requestId}#${m.ref}`, 30, 3600);
    await store.transact([{ put: { pk: request.pk, sk: `MSG#${iso()}#${token(3)}`, at: iso(), from: "donor", ref: m.ref, text: words, expires: request.expires } }]);
    return donorMessages(viewer, requestId);
  }

  // ---- For the owner: which places have staff and checked phone numbers ----
  async function setPlace(placeId, { phone, address, staffed, verified } = {}) {
    if (!PLACE.get(placeId)) fail(404, "No such place.");
    await store.putMany([{ pk: "LIVE#PLACE", sk: placeId, phone: phoneOf(phone) || null, address: text(address, 160) || null, staffed: staffed === true, verified: verified === true, at: iso() }]);
    return { ok: true };
  }

  const info = async () => ({ outreach, pushKey: push?.publicKey ? await push.publicKey() : null, rules: { reviewed: RULES.reviewed, minAge: RULES.minAge, maxAge: RULES.maxAge, minWeightKg: RULES.minWeightKg, gapDays: RULES.gapDays },
    components: COMPONENTS.map((c) => ({ id: c, name: COMPONENT_NAME[c] })) });

  return {
    info, cities, nearby, searchPlaces, banksFor, createRequest, prepareGoogleLink,
    connectTelegram, disconnectTelegram, testTelegram, linkChat, unlinkChat, setSampleDesk, sampleDeskDonors, sampleDeskCopied,
    queue, mine, applyStaff, myApplications, adminApplications, decideApplication, staffView, decide, stopOutreach, closeRequest, recordDonor, setStock, stock, reserve,
    me, saveProfile, setAvailability, setConsent, addDonation, exportData, deleteAccount, addDevice, removeDevice, testPush,
    ask, check, invitation, shown, respond, onTheWay, staffMessage, donorMessages, donorMessage, setPlace,
    _direction: roughDirection,
  };
}
