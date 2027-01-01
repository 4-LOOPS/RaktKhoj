// Everything the website can do. Works with either store.
import { createHash, randomBytes } from "node:crypto";
import {
  ASKS_PER_MISSING, BRIDGE_MAX, BRIDGE_MIN, CAN_ASK, GROUPS, LAB_DAYS, PLAN_FROM, PLAN_TO, RARE, isRare,
  addDays, bridgeCandidates, distanceKm, indiaDate, isDate, isResting, nextDonors, placeAt, planTurns,
  restDays, restUntil, roughDirection, STOCK_KM, stockNearby, takeStock, targetFor, whyNotAble, whyNotAsked, whyNotReady,
} from "./domain.mjs";
import { sampleDonors } from "./seed.mjs";
import { deviceId, subscriptionOf } from "./push.mjs";
import { SAMPLE_CITY, centresOf, cityOf, hospitalsOf, isCity } from "./places.mjs";

export class UserError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const KEEP_SECONDS = 24 * 3600;
const MAX_REQUESTS = 20;
const MAX_JOINED = 10;
const MAX_BRIDGES = 3;
const GONE = "Former donor";
const TRIES = 12;
const CONNECT_SECONDS = 15 * 60;
const secret = (bytes) => randomBytes(bytes).toString("base64url");
const runKey = (run) => `RUN#${run}`;
/** Rows about one Telegram chat are found by a scrambled form of its number. */
export const chatKey = (chat) => `TELEGRAM#${createHash("sha256").update(String(chat)).digest("base64url")}`;
// The website sends one key each time a form is opened. If the answer is lost and the person sends again,
// the same key and details give the same id, so nothing is made twice. Changed details give a new id.
const idFor = (key, ...details) => (typeof key === "string" && /^[\w-]{16,64}$/.test(key)
  ? createHash("sha256").update([key, ...details].join("|")).digest() : randomBytes(6))
  .toString("base64url").slice(0, 8).replace(/[^A-Za-z0-9]/g, "x");
const dayText = (date) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(date));
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * `schedule` and `unschedule` plan the "you can give again" reminder: EventBridge Scheduler on AWS, a timer locally.
 * It is sent `reminderSeconds` after a donation, standing in for the real date, because demo data is deleted after 24 hours.
 */
export function createService({
  store, startWaves, notify = async () => {}, tell = async () => {}, now = Date.now, waitSeconds = 20, teamKey = "", botUrl = "",
  schedule = async () => {}, unschedule = async () => {}, reminderSeconds = 120, sandbox, push,
  // Real donor accounts that chose to appear on new sample desks: { list(), copied(items) }.
  realDonors,
}) {
  const expires = () => Math.floor(now() / 1000) + KEEP_SECONDS;

  let sequence = 0; // keeps events from the same moment in order
  const rowEvent = (pk, requestId, text, kind = "info", donorId = null) => ({
    put: {
      pk, sk: `EVENT#${requestId}#${new Date(now()).toISOString()}#${String(sequence++).padStart(6, "0")}${secret(3)}`,
      at: new Date(now()).toISOString(), text, kind, donorId, expires: expires(),
    },
  });

  async function load(run) {
    if (!/^(?:w_)?[\w-]{16}$/.test(run ?? "")) throw new UserError(404, "This demo was not found.");
    const rows = await store.list(runKey(run));
    const meta = rows.find((r) => r.sk === "META");
    if (meta?.workspace && meta.expires <= now() / 1000) throw new UserError(404, "This session ended. Choose a city again.");
    if (!meta) throw new UserError(404, "This demo has ended. Please start a new one.");
    const of = (prefix) => rows.filter((r) => r.sk.startsWith(prefix));
    const data = { meta, donors: of("DONOR#"), requests: of("REQ#"), alerts: of("ALERT#"), events: of("EVENT#"), bridges: of("BRIDGE#") };
    for (const bridge of data.bridges) {
      bridge.turns = planTurns(bridge, data.donors, data.requests, now());
      // Note each donor's next turn, so an emergency request does not use them just before it.
      for (const t of bridge.turns) {
        const d = !t.done && data.donors.find((x) => x.id === t.donorId);
        if (d && (!d.turnOn || t.giveBy < d.turnOn)) d.turnOn = t.giveBy;
      }
    }
    return data;
  }

  const ENDED = ["closed", "cancelled", "from_stock"];

  /** Stock left at each centre after the units this demo already took. */
  function stockFor(data, request) {
    const used = {};
    for (const r of data.requests) {
      if (!r.fromStock) continue;
      used[r.fromStock.id] ??= {};
      for (const [g, n] of Object.entries(r.fromStock.units)) used[r.fromStock.id][g] = (used[r.fromStock.id][g] ?? 0) + n;
    }
    return stockNearby(centresOf(cityOf(data.meta.city), data.meta.createdAt), request, used, now());
  }

  function pick(data, requestId) {
    const request = data.requests.find((r) => r.id === requestId);
    if (!request) throw new UserError(404, "This request was not found.");
    return {
      request,
      alerts: data.alerts.filter((a) => a.requestId === requestId),
      events: data.events.filter((e) => e.sk.startsWith(`EVENT#${requestId}#`)),
    };
  }

  // ---- Hospital staff ----
  // A run that sends real messages needs signed-in staff. The public demo does not.
  // `viewer` is null, or { hospitals: ["city"] } for someone who signed in.

  const worksAt = (viewer, hospitalId) => Boolean(viewer?.hospitals.includes(hospitalId));

  function mustBeStaff(meta, viewer, request) {
    if (!meta.real) return;
    if (!viewer) throw new UserError(401, "Hospital staff need to sign in.");
    if (!viewer.hospitals.length) throw new UserError(403, "Your account is not linked to a hospital yet.");
    if (request && !worksAt(viewer, request.hospital.id)) {
      throw new UserError(403, "This request is for another hospital.");
    }
  }

  /** Stop here unless this person may act for the hospital. */
  async function checkStaff(run, viewer, requestId) {
    const data = await load(run);
    mustBeStaff(data.meta, viewer, requestId ? pick(data, requestId).request : null);
  }

  // The hospital's own work needs a sign-in in the public demo too. Its people are invented,
  // so there any staff account may act for any hospital.
  function mustBeHospital(meta, viewer, request) {
    if (!meta.real && !viewer) throw new UserError(401, "Hospital staff need to sign in.");
    mustBeStaff(meta, viewer, request);
  }
  async function checkHospital(run, viewer, requestId) {
    const data = await load(run);
    mustBeHospital(data.meta, viewer, requestId ? pick(data, requestId).request : null);
  }

  const reqKey = (r) => ({ pk: r.pk, sk: r.sk });
  const donorKey = (pk, id) => ({ pk, sk: `DONOR#${id}` });

  /** Let donors go who are no longer needed. People who said yes stay booked until closing. */
  async function release(run, requestId, includeAccepted) {
    const data = await load(run);
    const { request, alerts } = pick(data, requestId);
    await Promise.all(alerts
      .filter((a) => !a.outcome && (a.reply !== "yes" || includeAccepted))
      .map(async (a) => {
        const freed = await store.transact([{
          ...donorKey(runKey(run), a.donorId), when: { openRequest: requestId }, set: { openRequest: null },
        }]);
        // Each donor is freed once, so they are told once. If nobody else is left to ask, a late yes still helps.
        if (!freed || request.status === "none_left") return;
        const person = data.donors.find((d) => d.id === a.donorId);
        if (person.push && await tryPush(person, a.code, true)) return;
        const chat = person.telegram;
        if (!a.sandbox && !chat) return;
        const details = { saidYes: a.reply === "yes", group: request.group, hospital: request.hospital.name };
        try {
          if (a.sandbox) {
            if (!sandbox) throw new Error("Sandbox disabled");
            await sandbox.send(a.sandbox, details);
          } else await tell({ chat, ...details });
        } catch (error) {
          console.error("Donor notice failed:", error.message);
          const failure = a.sandbox ? `${a.name} could not be told by WhatsApp that this has ended`
            : `${a.name} could not be told by Telegram that this has ended`;
          if (a.reply === "yes") await store.transact([rowEvent(a.pk, requestId, failure, "stop", a.donorId)]);
        }
      }));
  }

  async function begin(request, run, from, extra, text) {
    const starts = (request.starts ?? 0) + 1;
    const ok = await store.transact([
      { ...reqKey(request), when: { status: from }, set: { status: "asking", starts, ...extra } },
      rowEvent(request.pk, request.id, text, "good"),
    ]);
    if (!ok) return false;
    try {
      await startWaves({ run, requestId: request.id, wave: 1, starts });
    } catch (error) {
      await store.transact([{ ...reqKey(request), when: { status: "asking", starts }, set: { status: from } }]);
      throw error;
    }
    return true;
  }

  // ---- Demo runs ----

  /** `city`: where the demo is set, from places.mjs. Without one it is the invented sample city. */
  async function createDemo({ key, city = SAMPLE_CITY } = {}) {
    if (key && (!teamKey || key !== teamKey)) throw new UserError(403, "That team key is not right.");
    if (!isCity(city)) throw new UserError(400, "Choose a city.");
    const run = secret(12);
    const pk = runKey(run);
    const hospital = cityOf(city).hospitals[0];
    const real = await realCopies(run, hospital, []);
    await store.putMany([
      ...sampleDonors(now(), hospital).map((d) => ({ pk, sk: `DONOR#${d.id}`, ...d, expires: expires() })),
      ...real.map(({ owner, ...row }) => row),
      { pk, sk: "META", real: Boolean(key), city, createdAt: new Date(now()).toISOString(), expires: expires() },
    ]);
    if (real.length) await realDonors.copied(real.map((r) => ({ owner: r.owner, run, id: r.id, expires: r.expires })));
    return { run };
  }

  /** A real donor who opted in joins a sample desk about 3 km from its first hospital, with their own Telegram chat. */
  async function realCopies(run, hospital, donors) {
    if (!realDonors) return [];
    const have = new Set(donors.filter((d) => !d.deleted).map((d) => d.id)); // a donor who came back replaces their old, removed copy
    return (await realDonors.list().catch(() => [])).filter((r) => !have.has(`r${r.key}`)).map((r) => ({
      pk: runKey(run), sk: `DONOR#r${r.key}`, id: `r${r.key}`, name: r.name, group: r.group, sex: r.sex, birthYear: r.birthYear, maxKm: 25,
      lastDonation: r.lastDonation, weightOk: r.weightOk, consent: true, regular: false, joined: true, realAccount: true,
      numberStatus: "ok", numberWorks: true, missed: 0, openRequest: null, lastAskedAt: null, telegram: r.telegram,
      secret: secret(12), ...placeAt(hospital, 3, Math.random() * 360), expires: expires(), owner: r.owner,
    }));
  }
  // Desks opened before a donor turned the switch on get them at the next request.
  async function addRealDonors(run, meta, donors) {
    if (meta.real || meta.workspace) return;
    const real = await realCopies(run, cityOf(meta.city).hospitals[0], donors);
    if (!real.length) return;
    await store.putMany(real.map(({ owner, ...row }) => row));
    await realDonors.copied(real.map((r) => ({ owner: r.owner, run, id: r.id, expires: r.expires })));
  }

  // One shared, unseeded sample workspace per city. Concurrent visitors
  // must see the same run, including when a 24-hour session rolls over.
  async function workspace(city) {
    if (!isCity(city) || city === SAMPLE_CITY) throw new UserError(400, "Choose a city.");
    const pointer = { pk: "WORKSPACE", sk: city };
    for (let i = 0; i < TRIES; i++) {
      const prev = await store.get(pointer.pk, city);
      if (prev && prev.expires > now() / 1000) return { run: prev.run };
      const run = "w_" + secret(12);
      const next = { run, expires: expires() };
      if (await store.transact([
        prev ? { ...pointer, when: { run: prev.run }, set: next } : { put: { ...pointer, ...next } },
        { put: { pk: runKey(run), sk: "META", real: true, workspace: true, city, expires: next.expires, createdAt: new Date(now()).toISOString() } },
      ])) return { run };
    }
    throw new UserError(409, "Please choose your city again.");
  }

  const owns = (viewer, request) => Boolean(viewer?.family && viewer.family === request.owner);
  async function overview(run, viewer = null) {
    const { meta, requests, alerts, bridges } = await load(run);
    const city = cityOf(meta.city);
    return {
      city: { id: city.id, name: city.name, hi: city.hi },
      bridges: bridges.filter((b) => !meta.real || worksAt(viewer, b.hospital.id))
        .map((b) => ({ id: b.id, group: b.group, hospital: b.hospital.name })),
      staffOnly: meta.real,
      staffAt: viewer && city.hospitals.filter((h) => worksAt(viewer, h.id)).map((h) => h.name),
      hospitals: hospitalsOf(meta).map(({ id, name, phone }) => ({ id, name, phone })),
      requests: requests
        .filter((r) => !meta.real || worksAt(viewer, r.hospital.id) || owns(viewer, r))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((r) => publicRequest(r, alerts.filter((a) => a.requestId === r.id))),
    };
  }

  // ---- Requests ----

  function publicRequest(r, alerts) {
    return {
      id: r.id, group: r.group, units: r.units, target: r.target, accepted: r.accepted, donated: r.donated,
      status: r.status, wave: r.wave, radius: r.radius ?? null, nextCheckAt: r.nextCheckAt ?? null, rare: isRare(r.group),
      fromStock: r.fromStock ? { name: r.fromStock.name, phone: r.fromStock.phone, units: r.fromStock.units } : null,
      neededBy: r.neededBy, giveBy: r.giveBy ?? null, createdAt: r.createdAt, waitSeconds,
      hospital: { id: r.hospital.id, name: r.hospital.name, phone: r.hospital.phone },
      counts: {
        asked: alerts.filter((a) => !a.failed).length,
        waiting: alerts.filter((a) => !a.failed && !a.reply).length,
        cannot: alerts.filter((a) => a.reply === "no" || a.reply === "resting" || a.outcome === "withdrew").length,
        failed: alerts.filter((a) => a.failed).length,
      },
    };
  }

  function mustBePlannable(date) {
    const today = indiaDate(now());
    if (!isDate(date) || date < addDays(today, PLAN_FROM) || date > addDays(today, PLAN_TO)) {
      throw new UserError(400, `Choose a date from ${PLAN_FROM} to ${PLAN_TO} days ahead.`);
    }
  }

  /** `exclude`: donors who already said they cannot come. Only Blood Bridge uses it. */
  async function createRequest(run, body = {}, exclude = null, owner = null) {
    const { meta, requests, donors } = await load(run);
    if (meta.workspace && !owner && !exclude) throw new UserError(403, "Open your Family dashboard first.");
    await addRealDonors(run, meta, donors);
    if (!meta.workspace && owner) throw new UserError(403, "Use Demo Mode for this request.");
    const { group, units, hospitalId, hours, date = null, key } = body;
    const hospital = hospitalsOf(meta).find((h) => h.id === hospitalId);
    if (!GROUPS.includes(group)) throw new UserError(400, "Choose a blood group.");
    if (!Number.isInteger(units) || units < 1 || units > 6) throw new UserError(400, "Choose between 1 and 6 units.");
    if (!hospital) throw new UserError(400, "Choose a hospital.");
    if (date !== null) mustBePlannable(date);
    else if (![6, 12, 24, 48].includes(hours)) throw new UserError(400, "Choose when the blood is needed.");
    const id = idFor(key, run, group, units, hospitalId, date ?? hours, ...(owner ? [owner] : []));
    if (requests.some((r) => r.id === id)) return { id };
    if (requests.length >= MAX_REQUESTS) throw new UserError(429, "This demo is full. Please start a new one.");
    const pk = runKey(run);
    const ops = [
      {
        put: {
          pk, sk: `REQ#${id}`, id, group, units, hospital, target: targetFor(units), accepted: 0, donated: 0,
          status: "waiting", wave: 0, starts: 0, ...(owner && { owner }),
          neededBy: new Date(date ? Date.parse(`${date}T10:00:00+05:30`) : now() + hours * 3600 * 1000).toISOString(),
          giveBy: date && addDays(date, -LAB_DAYS), exclude, // only for a planned treatment
          createdAt: new Date(now()).toISOString(), expires: expires(),
        },
      },
      rowEvent(pk, id, `Request sent to ${hospital.name} to check`),
    ];
    for (let i = 0; i < TRIES; i++) {
      if (await store.transact(ops) || await store.get(pk, `REQ#${id}`)) return { id };
      await nap(10 * i);
    }
    throw new UserError(503, "Please try again.");
  }

  async function getRequest(run, requestId, viewer = null) {
    const data = await load(run);
    const { request, alerts, events } = pick(data, requestId);
    const donor = new Map(data.donors.map((d) => [d.id, d]));
    const spot = (a) => ({
      km: Math.max(1, Math.round(a.km)),
      direction: donor.get(a.donorId).deleted ? 0 : roughDirection(request.hospital, donor.get(a.donorId)),
    });
    // In a protected run, only that hospital's staff see who the donors are.
    const canManage = !data.meta.real || worksAt(viewer, request.hospital.id);
    const own = owns(viewer, request);
    if (data.meta.workspace && !canManage && !own) throw new UserError(403, "This request belongs to another dashboard.");
    const names = alerts.map((a) => a.name).sort((a, b) => b.length - a.length); // "Asha K" before "Asha"
    const hideName = (text) => {
      const name = names.find((n) => text.startsWith(`${n} `));
      return name ? `A donor${text.slice(name.length)}` : text;
    };
    return {
      ...publicRequest(request, alerts),
      staffOnly: data.meta.real, ...(own && { own }),
      canManage,
      coming: alerts.filter((a) => a.reply === "yes").map((a, i) => ({
        donorId: canManage ? a.donorId : `donor-${i + 1}`, name: canManage ? a.name : null, group: a.group, ...spot(a), outcome: a.outcome ?? null, onWay: Boolean(a.onWayAt),
        // Health details are for this hospital's staff only.
        ...(canManage && { levels: a.levels ?? null, certificate: Boolean(a.certificate), groupUnsure: Boolean(a.groupUnsure) }),
      })),
      waiting: alerts.filter((a) => !a.failed && !a.reply).map(spot), // no names before a yes
      // Only for urgent requests: a planned date is days away, and today's stock says little about it.
      stock: canManage && !request.giveBy && request.status !== "waiting" && !ENDED.includes(request.status) ? stockFor(data, request)
        .map(({ id, name, phone, km, updatedAt, old, units, enough }) => ({ id, name, phone, km: Math.max(1, Math.round(km)), updatedAt, old, units, enough })) : [],
      events: events.map(({ at, text, kind }) => ({ at, text: canManage ? text : hideName(text), kind })).reverse(),
    };
  }

  /** The hospital confirms. Blood centres are checked first, and donors are asked only if none has enough. */
  async function confirmRequest(run, requestId) {
    const data = await load(run);
    const { request } = pick(data, requestId);
    if (request.status !== "waiting") throw new UserError(409, "This request has already been checked.");
    const confirmedAt = new Date(now()).toISOString();
    const confirmed = `${request.hospital.name} confirmed this request`;
    if (!request.giveBy) {
      const found = stockFor(data, request).find((c) => c.enough);
      if (found) {
        const km = Math.max(1, Math.round(found.km));
        const ok = await store.transact([
          { ...reqKey(request), when: { status: "waiting" }, set: { status: "stock", confirmedAt } },
          rowEvent(request.pk, requestId, confirmed, "good"),
          rowEvent(request.pk, requestId, `${found.name} reports enough stock, about ${km} km away. No donor asked yet`),
        ]);
        if (!ok) throw new UserError(409, "This request has already been checked.");
        return;
      }
      await store.transact([rowEvent(request.pk, requestId, `No blood centre within ${STOCK_KM} km reports enough stock. Asking donors`)]);
    }
    const ok = await begin(request, run, "waiting", { confirmedAt }, confirmed);
    if (!ok) throw new UserError(409, "This request has already been checked.");
  }

  /**
   * The hospital's lab found the Bombay (Oh) group. An ordinary test can report it as O, so only the hospital can mark it,
   * and only on an O request that has not been confirmed yet.
   */
  async function markBombay(run, requestId) {
    const { request } = pick(await load(run), requestId);
    if (request.status !== "waiting") throw new UserError(409, "Mark the Bombay group before you confirm the request.");
    if (!["O+", "O-"].includes(request.group)) throw new UserError(400, "A Bombay patient's report usually shows group O. Check the request.");
    const group = request.group === "O+" ? "Oh+" : "Oh-";
    const ok = await store.transact([
      { ...reqKey(request), when: { status: "waiting", group: request.group }, set: { group } },
      rowEvent(request.pk, requestId, "Lab confirmed the Bombay (Oh) group. Only Bombay donors will be asked", "stop"),
    ]);
    if (!ok) throw new UserError(409, "This request has changed. Please look again.");
  }

  /** The hospital takes the blood from a centre, so no donor is disturbed. */
  async function useStock(run, requestId, { centreId } = {}) {
    for (let i = 0; i < TRIES; i++) {
      const data = await load(run);
      const { request } = pick(data, requestId);
      if (!["stock", "asking", "enough", "none_left"].includes(request.status)) throw new UserError(409, "This request has changed. Please look again.");
      const centre = stockFor(data, request).find((c) => c.id === centreId);
      const units = centre && !centre.old && takeStock(centre, request);
      if (!units) throw new UserError(409, "That blood centre no longer reports enough stock.");
      const ok = await store.transact([
        {
          ...reqKey(request), when: { status: request.status, starts: request.starts },
          set: { status: "from_stock", nextCheckAt: null, fromStock: { id: centre.id, name: centre.name, phone: centre.phone, units } },
        },
        rowEvent(request.pk, requestId, `Blood reserved from ${centre.name}. Request closed`, "stop"),
      ]);
      if (ok) return release(run, requestId, true);
      await nap(10 * i);
    }
    throw new UserError(503, "Please try again.");
  }

  /** The stock is too far, too old or not confirmed by phone, so ask donors as usual. */
  async function askAnyway(run, requestId) {
    const { request } = pick(await load(run), requestId);
    const ok = await begin(request, run, "stock", {}, `${request.hospital.name} chose to ask donors`);
    if (!ok) throw new UserError(409, "This request has changed. Please look again.");
  }

  async function cancelRequest(run, requestId) {
    for (let i = 0; i < TRIES; i++) {
      const { request } = pick(await load(run), requestId);
      if (ENDED.includes(request.status)) throw new UserError(409, "This request has already ended.");
      const ok = await store.transact([
        { ...reqKey(request), when: { status: request.status }, set: { status: "cancelled", nextCheckAt: null } },
        rowEvent(request.pk, requestId, "Request cancelled. No more donors will be asked", "stop"),
      ]);
      if (ok) return release(run, requestId, true);
      await nap(10 * i);
    }
    throw new UserError(503, "Please try again.");
  }

  // ---- Alert waves, run by Step Functions on AWS ----

  /** Ask the next few donors. */
  async function ask({ run, requestId, wave, starts }) {
    const data = await load(run);
    const { request, alerts } = pick(data, requestId);
    const result = { run, requestId, wave, starts, waitSeconds };
    if (request.status !== "asking" || request.starts !== starts) return { ...result, done: true };
    // A retried Step Functions task must not advance past a wave already sent.
    if (request.waveStart === starts && request.wave >= wave) return { ...result, done: false };

    // So few people have a rare group that everyone found is asked at once.
    const want = isRare(request.group) ? Infinity : (request.target - request.accepted) * ASKS_PER_MISSING;
    const tried = new Set(alerts.map((a) => a.donorId));
    let sent = 0, inbox = 0, failed = 0, unsent = 0, radius = null, keptForLast = false;
    // Private Telegram connections take priority. Only a team demo can address
    // sandbox roles. Keep the original team fallback when nobody is connected.
    const recipientFor = (d) => {
      if (!data.meta.real || data.meta.workspace || !sandbox || d.telegram) return;
      const id = d.joined ? `${run}~${d.id}` : d.id;
      return sandbox.ids.has(id) ? id : undefined;
    };
    const connected = data.donors.some((d) => d.telegram || recipientFor(d));
    let toTeam = data.meta.real && !data.meta.workspace && wave === 1 && !connected;

    while (sent + inbox === 0) {
      const next = nextDonors(data.donors, request, tried, wave, now());
      if (!next.list.length) break;
      ({ radius, keptForLast } = next);
      for (const { donor, km } of next.list) {
        if (sent + inbox >= want) break;
        tried.add(donor.id);
        const outcome = await askOne({ run, request, donor, km, wave, starts, real: toTeam || Boolean(donor.telegram), recipient: recipientFor(donor) });
        if (outcome !== "skipped") toTeam = false;
        if (outcome === "stopped") return { ...result, done: true };
        if (outcome === "sent") sent++;
        if (outcome === "inbox") inbox++;
        if (outcome === "failed") failed++;
        if (outcome === "unsent") unsent++;
      }
    }

    const active = { status: "asking", starts };
    if (sent + inbox === 0) {
      const ended = await store.transact([
        { ...reqKey(request), when: active, set: { status: "none_left", nextCheckAt: null } },
        rowEvent(request.pk, requestId, "No more suitable donors to ask. Call the blood centre", "stop"),
      ]);
      if (ended) await release(run, requestId, false);
      return { ...result, done: true };
    }
    const failedText = failed ? `. ${failed} ${failed === 1 ? "number" : "numbers"} did not work` : "";
    const lastText = keptForLast ? ", kept until last because O− is scarce" : "";
    const unsentText = unsent ? ". The real message could not be sent" : "";
    const inboxText = inbox ? `. ${inbox} only on the website: no outside message reached them` : "";
    const asked = sent + inbox;
    // A reply may update the request at the same moment, so try again if it does.
    for (let i = 0; i < TRIES; i++) {
      const ok = await store.transact([
        {
          ...reqKey(request), when: active,
          set: { wave, waveStart: starts, radius, nextCheckAt: new Date(now() + waitSeconds * 1000).toISOString() },
        },
        rowEvent(request.pk, requestId, `Asked ${asked} ${keptForLast ? "O− " : ""}${asked === 1 ? "donor" : "donors"} within ${radius} km${lastText}${failedText}${unsentText}${inboxText}`),
      ]);
      if (ok) break;
      const latest = await store.get(request.pk, request.sk);
      if (latest.status !== "asking" || latest.starts !== starts) return { ...result, done: true };
      await nap(10 * i);
    }
    return { ...result, done: false };
  }

  async function askOne({ run, request, donor, km, wave, starts, real, recipient }) {
    const { pk } = request;
    const sk = `ALERT#${request.id}#${donor.id}`;
    const code = [run, request.id, donor.id, secret(9)].join("~");
    const alert = {
      pk, sk, requestId: request.id, donorId: donor.id, name: donor.name, group: donor.group, km, wave, code,
      sentAt: new Date(now()).toISOString(), expires: expires(),
      ...(recipient && { sandbox: recipient }),
    };
    for (let i = 0; i < TRIES; i++) {
      // All or nothing: the request is still open, and the donor is free and not asked before.
      const ok = await store.transact([
        { ...reqKey(request), when: { status: "asking", starts } },
        { put: alert },
        { ...donorKey(pk, donor.id), when: { openRequest: null, paused: null, deleted: null }, set: { openRequest: request.id, lastAskedAt: now() } },
      ]);
      if (ok) break;
      const [r, d, a] = await Promise.all([
        store.get(pk, request.sk), store.get(pk, `DONOR#${donor.id}`), store.get(pk, sk),
      ]);
      if (r.status !== "asking" || r.starts !== starts) return "stopped";
      if (a || d.openRequest || d.paused || d.deleted || i === TRIES - 1) return "skipped";
      await nap(10 * i);
    }
    // Say how the donor was told. Only a real hand-over to push or Telegram counts as told outside the
    // website; a push service accepting a message is not proof it was shown.
    const delivered = async (via) => {
      await store.transact([{ pk, sk, set: { delivery: via } }]);
      return via === "dashboard" ? "inbox" : "sent";
    };
    if (push && donor.push && donor.numberWorks) {
      const current = await store.get(pk, donor.sk);
      const latest = await store.get(pk, request.sk);
      if (current?.openRequest !== request.id || current.deleted || current.paused ||
          latest?.status !== "asking" || latest.starts !== starts) return delivered("dashboard");
      if (await tryPush(current, code, false, request.neededBy)) return delivered("push-accepted");
      // Keep the in-app invitation even if push fails. Only a linked personal
      // Telegram chat may receive the backup, never the team's default chat.
      if (!current.telegram) return delivered("dashboard");
      const after = await store.get(pk, request.sk);
      if (after?.status !== "asking" || after.starts !== starts) return delivered("dashboard");
      donor = current;
      real = true;
    }
    // Sample donors in a demo: the message is only pretended.
    if (donor.numberWorks && !real && !recipient) return delivered(donor.joined ? "dashboard" : "simulated");
    if (donor.numberWorks) {
      // They may have disconnected a moment ago. Then no message goes out, and it waits on their page.
      const chat = donor.telegram ? (await store.get(pk, `DONOR#${donor.id}`))?.telegram : "";
      if (donor.telegram && !chat) return delivered("dashboard");
      try {
        const message = {
          chat, code, name: donor.name, group: request.group, units: request.units, hospital: request.hospital.name,
          km: Math.max(1, Math.round(km)), neededBy: request.neededBy,
        };
        if (recipient) await sandbox.send(recipient, { ...message, giveBy: request.giveBy });
        else await notify(message);
        return delivered(chat ? "telegram-sent" : recipient ? "sandbox-sent" : "team-sent");
      } catch (error) {
        // Our messaging failed, so the donor's number is not to blame.
        console.error("Real message failed:", error.message);
        await store.transact([
          { pk, sk, set: { failed: true, delivery: "failed" } },
          { ...donorKey(pk, donor.id), set: { openRequest: null } },
        ]);
        return "unsent";
      }
    }
    await store.transact([
      { pk, sk, set: { failed: true } },
      { ...donorKey(pk, donor.id), set: { numberStatus: "bad", openRequest: null } },
    ]);
    return "failed";
  }

  /** After the wait: note who has not answered, and say whether to continue. */
  async function check({ run, requestId, wave, starts }) {
    const data = await load(run);
    const { request, alerts } = pick(data, requestId);
    const done = request.status !== "asking" || request.starts !== starts;
    if (!done) {
      const donor = new Map(data.donors.map((d) => [d.id, d]));
      await Promise.all(alerts.filter((a) => !a.reply && !a.failed && !a.missed).map((a) => {
        const { missed } = donor.get(a.donorId);
        return store.transact([
          { pk: a.pk, sk: a.sk, when: { reply: null, missed: null }, set: { missed: true } },
          { ...donorKey(a.pk, a.donorId), when: { missed }, set: { missed: missed + 1 } },
        ]);
      }));
    }
    return { run, requestId, wave: wave + 1, starts, done };
  }

  // ---- Donors ----

  function readCode(code) {
    const parts = String(code).split("~");
    if (parts.length !== 4) throw new UserError(404, "This link is not right.");
    const [run, requestId, donorId] = parts;
    return { run, requestId, donorId, pk: runKey(run) };
  }

  async function loadAlert(code) {
    const { run, requestId, donorId, pk } = readCode(code);
    const [alert, request, donor, meta] = await Promise.all([
      store.get(pk, `ALERT#${requestId}#${donorId}`), store.get(pk, `REQ#${requestId}`), store.get(pk, `DONOR#${donorId}`),
      store.get(pk, "META"),
    ]);
    if (!alert || alert.code !== code || alert.failed || !donor || donor.deleted || !request ||
        (run.length === 18 && (!meta || meta.expires <= now() / 1000))) throw new UserError(404, "This link is not right, or it has expired.");
    // A donor who connected Telegram got a real message, even in the public demo.
    return { alert, request, donor, demo: !meta?.real && !donor.telegram };
  }

  async function getAlert(code) {
    const { alert, request, donor, demo } = await loadAlert(code);
    const open = ["asking", "none_left"].includes(request.status);
    let state = alert.reply ?? (open ? "open" : "late");
    if (alert.outcome) state = alert.outcome;
    else if (state === "yes" && ENDED.includes(request.status)) state = "ended";
    return {
      demo, state, name: donor.name, donorGroup: donor.group, group: request.group, units: request.units,
      hospital: { name: request.hospital.name, phone: request.hospital.phone },
      km: Math.max(1, Math.round(alert.km)), neededBy: request.neededBy, requestStatus: request.status,
      restUntil: ["resting", "donated"].includes(state) ? restUntil(donor) : null,
      giveBy: request.giveBy ?? null,
      // For a planned treatment, a donor may still be resting today.
      giveFrom: request.giveBy && isResting(donor, indiaDate(now())) ? restUntil(donor) : null,
      onWay: Boolean(alert.onWayAt), settledOn: alert.settledOn ?? null,
      reminder: state === "donated" ? reminderOf(donor) : null,
      today: indiaDate(now()),
    };
  }

  async function reply(code, body = {}) {
    const { answer, lastDonation = null } = body;
    const first = await loadAlert(code);
    if (!["yes", "no"].includes(answer)) throw new UserError(400, "Choose yes or no.");
    const today = indiaDate(now());
    if (answer === "yes" && lastDonation !== null && (!isDate(lastDonation) || lastDonation > today)) {
      throw new UserError(400, "Enter the date you last gave blood. It cannot be in the future.");
    }

    for (let i = 0; i < TRIES; i++) {
      const { alert, request, donor } = i ? await loadAlert(code) : first;
      if (alert.reply) return getAlert(code); // the same reply sent twice counts once
      const dk = donorKey(alert.pk, donor.id);
      const settle = (value, set = {}) => [
        { pk: alert.pk, sk: alert.sk, when: { reply: null }, set: { reply: value, repliedAt: new Date(now()).toISOString() } },
        { ...dk, when: { openRequest: donor.openRequest ?? null }, set: { missed: 0, openRequest: null, ...set } },
      ];
      if (donor.openRequest && donor.openRequest !== request.id) {
        throw new UserError(409, "You are already helping with another request.");
      }

      let ops, full = false;
      if (answer === "no") {
        ops = settle("no");
      } else {
        // Trust the later of what the donor says and what a hospital recorded.
        const last = [lastDonation, donor.lastDonation].filter(Boolean).sort().at(-1) ?? null;
        if (isResting({ ...donor, lastDonation: last }, request.giveBy ?? today)) {
          ops = settle("resting", { lastDonation: last });
        } else if (!["asking", "none_left"].includes(request.status) || request.accepted >= request.target) {
          ops = settle("late", { lastDonation: last });
        } else {
          const accepted = request.accepted + 1;
          full = accepted >= request.target;
          ops = [
            ...settle("yes", { lastDonation: last, openRequest: request.id }),
            // Only counts if nobody else took this place first.
            {
              ...reqKey(request), when: { accepted: request.accepted, status: request.status },
              set: { accepted, ...(full && { status: "enough", nextCheckAt: null, enoughAt: request.enoughAt ?? new Date(now()).toISOString() }) },
            },
            rowEvent(alert.pk, request.id, `${donor.name} said yes (${accepted} of ${request.target})`, "good", donor.id),
            ...(full ? [rowEvent(alert.pk, request.id, "Enough donors. Asking has stopped", "stop")] : []),
          ];
        }
      }
      if (await store.transact(ops)) {
        if (full) await release(readCode(code).run, request.id, false);
        return getAlert(code);
      }
      await nap(Math.random() * 20 * (i + 1));
    }
    throw new UserError(503, "Many people are answering. Please try again.");
  }

  async function inbox(run, viewer = null) {
    const { meta, alerts, requests, donors } = await load(run);
    mustBeStaff(meta, viewer);
    // In a team demo, people who joined answer for themselves. Staff cannot open their messages.
    const gone = new Set(donors.filter((d) => d.deleted || (meta.real && d.joined)).map((d) => d.id));
    const byId = new Map(requests.map((r) => [r.id, r]));
    return {
      messages: alerts.filter((a) => !a.failed && !gone.has(a.donorId) && (!meta.real || worksAt(viewer, byId.get(a.requestId).hospital.id)))
        .sort((a, b) => b.sentAt.localeCompare(a.sentAt) || a.km - b.km)
        .map((a) => {
          const r = byId.get(a.requestId);
          const open = ["asking", "none_left"].includes(r.status);
          return {
            code: a.code, name: a.name, group: a.group, km: Math.max(1, Math.round(a.km)), sentAt: a.sentAt,
            need: r.group, hospital: r.hospital.name, state: a.outcome === "withdrew" ? "no" : a.reply ?? (open ? "open" : "late"),
          };
        }),
    };
  }

  // ---- Hospital desk ----

  async function listDonors(run, requestId, viewer = null) {
    const data = await load(run);
    const request = requestId ? pick(data, requestId).request : null;
    mustBeHospital(data.meta, viewer, request);
    const hospitals = hospitalsOf(data.meta);
    const from = request?.hospital ?? hospitals.find((h) => worksAt(viewer, h.id)) ?? hospitals[0];
    return {
      group: request?.group ?? null,
      donors: data.donors
        .filter((d) => !d.deleted && (!request || CAN_ASK[request.group].includes(d.group)))
        .map((d) => ({
          id: d.id, name: d.name, group: d.group, joined: Boolean(d.joined), km: Math.max(1, Math.round(distanceKm(from, d))),
          missed: d.missed, reason: request ? whyNotAsked(d, request, now()) : whyNotReady(d, now()),
        }))
        .sort((a, b) => Boolean(a.reason) - Boolean(b.reason) || a.km - b.km),
    };
  }

  /** Staff rang the donor and the number works. */
  async function confirmNumber(run, donorId) {
    const donor = (await load(run)).donors.find((d) => d.id === donorId);
    if (!donor) throw new UserError(404, "This donor was not found.");
    await store.transact([{ pk: donor.pk, sk: donor.sk, set: { numberStatus: "ok", numberWorks: true, missed: 0 } }]);
  }

  async function recordArrival(run, requestId, { donorId, outcome } = {}) {
    if (!["donated", "no-show"].includes(outcome)) throw new UserError(400, "Choose donated or did not come.");
    await settleYes(run, requestId, donorId, outcome);
  }

  /** A donor who said yes can no longer come. Pressing it twice counts once. */
  async function withdraw(code) {
    const { alert } = await loadAlert(code);
    if (alert.reply !== "yes") throw new UserError(409, "You have not said yes to this request.");
    const { run, requestId, donorId } = readCode(code);
    try {
      if (!alert.outcome) await settleYes(run, requestId, donorId, "withdrew");
    } catch (error) {
      if (error.status !== 409) throw error; // already settled a moment ago, so show how
    }
    return getAlert(code);
  }

  /** Record what became of a yes. If a place is freed and the spares are used up, ask more donors. */
  async function settleYes(run, requestId, donorId, outcome) {
    const text = { donated: "donated and is now resting", "no-show": "did not come", withdrew: "can no longer come" }[outcome];
    for (let i = 0; i < TRIES; i++) {
      const data = await load(run);
      const { request, alerts } = pick(data, requestId);
      const alert = alerts.find((a) => a.donorId === donorId && a.reply === "yes");
      if (!alert) throw new UserError(404, "This donor has not said yes to this request.");
      if (alert.outcome) throw new UserError(409, "This has already been recorded.");
      if (!["asking", "enough", "none_left"].includes(request.status)) throw new UserError(409, "This request has ended.");
      const gave = outcome === "donated";
      const giver = data.donors.find((d) => d.id === donorId);
      if (gave && isResting(giver, indiaDate(now()))) {
        throw new UserError(409, `${giver.name} is still resting and can give from ${dayText(restUntil(giver))}.`);
      }
      const donated = request.donated + (gave ? 1 : 0);
      const closed = donated >= request.units;
      const accepted = request.accepted - (gave ? 0 : 1);
      const ok = await store.transact([
        { pk: alert.pk, sk: alert.sk, when: { outcome: null }, set: { outcome, settledOn: indiaDate(now()), ...(!gave && { levels: null, certificate: null }) } },
        {
          ...donorKey(alert.pk, donorId),
          set: { openRequest: null, ...(gave && { lastDonation: indiaDate(now()) }) },
        },
        {
          ...reqKey(request), when: { status: request.status, accepted: request.accepted, donated: request.donated },
          set: { donated, accepted, ...(closed && { status: "closed", nextCheckAt: null }) },
        },
        rowEvent(request.pk, requestId, `${alert.name} ${text}`, gave ? "good" : "info", donorId),
        ...(closed ? [rowEvent(request.pk, requestId, "All donations recorded. Request closed", "stop")] : []),
      ]);
      if (!ok) { await nap(10 * i); continue; }
      if (gave) await planReminder(run, giver);
      if (closed) await release(run, requestId, true);
      else if (request.status === "enough" && accepted < request.units) {
        // Spares are used up, so start asking again.
        await begin({ ...request, accepted }, run, "enough", {}, "Not enough donors now. Asking again");
      }
      return;
    }
    throw new UserError(503, "Please try again.");
  }

  // ---- "You can give again" ----

  async function planReminder(run, donor) {
    const on = restUntil({ ...donor, lastDonation: indiaDate(now()) });
    const at = new Date(now() + reminderSeconds * 1000).toISOString();
    await store.transact([{ ...donorKey(runKey(run), donor.id), set: { reminder: { on, at, sent: false } } }]);
    // A reminder that cannot be planned must not undo the donation that was just recorded.
    try { await schedule({ run, donorId: donor.id, at }); } catch (error) { console.error("Reminder not planned:", error.message); }
  }

  /** Runs once, when the schedule is due. Nothing is sent to a donor who paused, deleted themselves or has gone. */
  async function remind({ run, donorId } = {}) {
    const donor = await store.get(runKey(run), `DONOR#${donorId}`);
    if (!donor?.reminder || donor.reminder.sent || donor.deleted) return { sent: false };
    const ok = await store.transact([{
      ...donorKey(runKey(run), donorId), when: { deleted: null }, set: { reminder: { ...donor.reminder, sent: true, sentAt: new Date(now()).toISOString() } },
    }]);
    if (!ok || donor.paused) return { sent: false };
    if (donor.telegram) {
      try { await tell({ chat: donor.telegram, again: donor.reminder.on }); } catch (error) { console.error("Reminder not sent:", error.message); }
    }
    return { sent: true };
  }

  const reminderOf = (donor) => donor.reminder ? { on: donor.reminder.on, sent: donor.reminder.sent, telegram: Boolean(donor.telegram) } : null;

  /** The donor has left home. Pressing it twice counts once. */
  async function onWay(code) {
    for (let i = 0; i < TRIES; i++) {
      const { alert, request, donor } = await loadAlert(code);
      if (alert.onWayAt) break;
      if (alert.reply !== "yes" || alert.outcome || ENDED.includes(request.status)) {
        throw new UserError(409, "You are not expected for this request.");
      }
      if (isResting(donor, indiaDate(now()))) throw new UserError(409, "Your body still needs rest. Please come after your rest ends.");
      const ok = await store.transact([
        { pk: alert.pk, sk: alert.sk, when: { onWayAt: null, outcome: null }, set: { onWayAt: new Date(now()).toISOString() } },
        rowEvent(alert.pk, request.id, `${donor.name} is on the way`, "good", donor.id),
      ]);
      if (ok) break;
      await nap(10 * i);
    }
    return getAlert(code);
  }

  // ---- The WhatsApp conversation ----
  // One question at a time. The website shows it as a simulated chat. A real WhatsApp number would use the same steps.
  // The place is saved as soon as the needed questions are answered. The optional ones come after.

  const LEVELS = { haemoglobin: [3, 25], platelets: [5_000, 2_000_000], wbc: [100, 500_000] };

  const chatStep = ({ alert, request }) => {
    if (!alert.reply) return ["asking", "none_left"].includes(request.status) ? alert.chatStep ?? "start" : "end";
    const expected = alert.reply === "yes" && !alert.outcome && !ENDED.includes(request.status);
    return expected && ["levels", "certificate"].includes(alert.chatStep) ? alert.chatStep : "end";
  };

  async function getChat(code) {
    const found = await loadAlert(code);
    const { alert, donor } = found;
    return {
      ...await getAlert(code), step: chatStep(found), log: alert.chatLog ?? [], end: alert.chatEnd ?? null,
      restDays: restDays(donor.sex), haemoglobin: alert.levels?.haemoglobin ?? null,
    };
  }

  async function chat(code, { step: asked, value = null } = {}) {
    for (let i = 0; i < TRIES; i++) {
      const found = await loadAlert(code);
      const { alert, request, donor } = found;
      const step = chatStep(found);
      if (asked !== step || step === "end") return getChat(code); // an old button, or pressed twice
      const key = { pk: alert.pk, sk: alert.sk };
      const dk = donorKey(alert.pk, donor.id);
      const log = (said) => [...(alert.chatLog ?? []), { step, said }];
      const next = (chatStep, said, set = {}, more = []) => store.transact([
        { ...key, when: { chatStep: alert.chatStep ?? null, reply: alert.reply ?? null }, set: { chatStep, chatLog: log(said), ...set } }, ...more,
      ]);
      const stop = async (why, said, donorSet) => {
        await reply(code, { answer: "no" });
        await store.transact([{ ...key, set: { chatStep: "end", chatEnd: why, chatLog: log(said) } }]);
        if (donorSet) await store.transact([{ ...dk, when: { deleted: null }, set: donorSet }]);
        return getChat(code);
      };

      let ok;
      if (step === "start") {
        if (!["yes", "no"].includes(value)) throw new UserError(400, "Choose yes or no.");
        if (value === "no") return stop("no", "no");
        ok = await next("group", "yes");
      } else if (step === "group") {
        if (value !== "unsure" && !GROUPS.includes(value)) throw new UserError(400, "Choose a blood group.");
        const changed = value !== "unsure" && value !== donor.group; // correct our record
        if (changed && !CAN_ASK[request.group].includes(value)) return stop("group", value, { group: value });
        ok = await next("weight", value, { groupUnsure: value === "unsure" || null, ...(changed && { group: value }) },
          changed ? [{ ...dk, set: { group: value } }] : []);
      } else if (step === "weight") {
        if (typeof value !== "number" || !(value >= 20 && value <= 300)) throw new UserError(400, "Enter your weight in kg.");
        if (value < 45) return stop("weight", "low", { weightOk: false });
        ok = await next("recent", "ok"); // the number itself is not kept
      } else if (step === "recent") {
        const today = indiaDate(now());
        if (value !== "no" && (!isDate(value) || value > today)) throw new UserError(400, "Enter the date you last gave blood. It cannot be in the future.");
        if (value !== "no" && isResting({ ...donor, lastDonation: value }, request.giveBy ?? today)) {
          await reply(code, { answer: "yes", lastDonation: value }); // settles as resting
          await store.transact([{ ...key, set: { chatStep: "end", chatLog: log(value) } }]);
          return getChat(code);
        }
        ok = await next("illness", value, { chatLast: value === "no" ? null : value });
      } else if (step === "illness") {
        if (!["yes", "no", "centre"].includes(value)) throw new UserError(400, "Choose an answer.");
        if (value === "yes") {
          // Nothing about this answer is written down: only "no", and a pause, which can have many reasons.
          await reply(code, { answer: "no" });
          await store.transact([{ ...dk, when: { deleted: null }, set: { paused: true } }]);
          return { ...await getChat(code), end: "private" };
        }
        await reply(code, { answer: "yes", lastDonation: alert.chatLast ?? null });
        await store.transact([{ ...key, when: { chatStep: "illness" }, set: { chatStep: "levels", chatLog: log("private") } }]);
        return getChat(code);
      } else if (step === "levels") {
        const levels = {};
        for (const [name, [low, high]] of Object.entries(LEVELS)) {
          const n = value?.[name] ?? null;
          if (n === null) continue;
          if (typeof n !== "number" || !(n >= low && n <= high)) throw new UserError(400, "Check the numbers and units, or leave them empty.");
          levels[name] = n;
        }
        const given = Object.keys(levels).length > 0;
        ok = await next("certificate", given ? "given" : "skip", { levels: given ? levels : null });
      } else {
        ok = await next("end", value === true ? "given" : "skip", { certificate: value === true || null });
      }
      if (ok) return getChat(code);
      await nap(10 * i);
    }
    throw new UserError(503, "Please try again.");
  }

  // ---- Joining as a donor ----

  /** Asks for as little as possible: no phone number and no address. */
  async function join(run, body = {}) {
    const data = await load(run);
    const { group, sex, birthYear, km, maxKm, lastDonation = null, weightOk, consent, regular = false, key } = body;
    const name = typeof body.name === "string" ? body.name.normalize("NFC").replace(/\s+/g, " ").trim() : "";
    const today = indiaDate(now());
    if (!/^[\p{L}\p{M}][\p{L}\p{M} .'-]{0,19}$/u.test(name)) throw new UserError(400, "Enter a first name of up to 20 letters.");
    if (!GROUPS.includes(group) && !RARE.includes(group)) throw new UserError(400, "Choose a blood group.");
    if (!["M", "F", "X"].includes(sex)) throw new UserError(400, "Choose an answer for the rest time.");
    if (!Number.isInteger(birthYear) || birthYear < 1900 || birthYear > Number(today.slice(0, 4))) throw new UserError(400, "Enter the year you were born.");
    if (![2, 5, 10, 20].includes(km)) throw new UserError(400, "Choose how far you live from the hospital.");
    if (![5, 10, 25, 50].includes(maxKm)) throw new UserError(400, "Choose how far you can travel.");
    if (lastDonation !== null && (!isDate(lastDonation) || lastDonation > today)) {
      throw new UserError(400, "Enter the date you last gave blood. It cannot be in the future.");
    }
    if (consent !== true) throw new UserError(400, "We can add you only if you agree to be asked.");
    const donor = {
      name, group, sex, birthYear, maxKm, lastDonation, weightOk: weightOk === true, consent: true, regular: regular === true,
      joined: true, numberStatus: "ok", numberWorks: true, missed: 0, openRequest: null, lastAskedAt: null,
    };
    const unable = whyNotAble(donor, now());
    if (unable) throw new UserError(400, unable.code === "weight" ? "Donors must weigh at least 45 kg. Thank you for wanting to help." : "Donors must be 18 to 65, or up to 60 the first time. Thank you for wanting to help.");

    const id = `j${idFor(key, run, name, group, sex, birthYear, km, maxKm, lastDonation, regular)}`;
    const code = (d) => ({ code: [run, id, d.secret].join("~") });
    const again = data.donors.find((d) => d.id === id && !d.deleted);
    if (again) return code(again);
    if (data.donors.filter((d) => d.joined).length >= MAX_JOINED) throw new UserError(429, "This demo has enough new donors. Please start a new one.");
    // Only a rough place is kept: the distance they chose, in a random direction.
    const row = { pk: runKey(run), sk: `DONOR#${id}`, id, ...donor, secret: secret(12), ...placeAt(cityOf(data.meta.city).hospitals[0], km, Math.random() * 360), expires: expires() };
    if (await store.transact([{ put: row }])) return code(row);
    return code(await store.get(row.pk, row.sk)); // the same form arrived twice at once
  }

  async function loadMe(code) {
    const [run, id, pass, extra] = String(code).split("~");
    const wrong = new UserError(404, "This link is not right, or this donor has been deleted.");
    if (!pass || extra !== undefined) throw wrong;
    const data = await load(run);
    const donor = data.donors.find((d) => d.id === id);
    if (!donor?.joined || donor.deleted || donor.secret !== pass) throw wrong;
    return { run, data, donor };
  }

  async function pushSettings(code, body) {
    const { donor, data } = await loadMe(code);
    if (!data.meta.workspace || (!push && !body?.off)) throw new UserError(403, "Push is unavailable here.");
    if (!body) return { publicKey: await push.publicKey(), device: donor.pushId ?? null };
    const off = body.off === true;
    if (off && body.device !== (donor.pushId ?? null)) throw new UserError(409, "Device changed. Refresh and try again.");
    const subscription = off ? null : subscriptionOf(body.subscription);
    if (!off && !subscription) throw new UserError(400, "Invalid push subscription.");
    const pushId = subscription ? deviceId(subscription.endpoint) : null;
    const ok = await store.transact([{
      pk: donor.pk, sk: donor.sk, when: { deleted: null, secret: donor.secret, pushId: donor.pushId ?? null },
      set: { push: subscription, pushId, pushLang: off ? null : body.lang === "hi" ? "hi" : "en" },
    }]);
    if (!ok) throw new UserError(409, "Profile changed. Refresh and try again.");
    return { device: pushId };
  }

  // Only the profile's current device can be targeted. Never start a wave or use a backup.
  async function testPush(code, { device }) {
    const { donor, data } = await loadMe(code);
    if (!data.meta.workspace || !push || !donor.push || donor.pushId !== device)
      throw new UserError(409, "Enable alerts on this device first.");
    const at = now();
    if (donor.testAt > at - 60000 || !await store.transact([{
      pk: donor.pk, sk: donor.sk, when: { deleted: null, pushId: device, testAt: donor.testAt ?? null },
      set: { testAt: at },
    }])) throw new UserError(429, "Wait a minute before testing again.");
    if (!await tryPush(donor, "test", false, new Date(at + 60000).toISOString()))
      throw new UserError(502, "Push test failed. Check notification permission and reconnect.");
    return { accepted: true };
  }

  async function tryPush(donor, code, closed, deadline) {
    if (!push || !donor.push || donor.deleted) return false;
    const ttl = Math.min(60, donor.expires - Math.ceil(now() / 1000),
      closed ? 60 : Math.floor((Date.parse(deadline) - now()) / 1000));
    if (!(ttl > 0)) return false;
    try {
      const status = await push.send(donor.push, { code, closed, lang: donor.pushLang, until: now() + ttl * 1000 }, ttl);
      if (status >= 200 && status < 300) return true;
      if (status === 404 || status === 410) await store.transact([{
        pk: donor.pk, sk: donor.sk, when: { pushId: donor.pushId },
        set: { push: null, pushId: null, pushLang: null },
      }]);
    } catch { console.warn("Push unavailable. Checking backup channel."); }
    return false;
  }

  async function getMe(code) {
    const { run, data, donor } = await loadMe(code);
    const requests = new Map(data.requests.map((r) => [r.id, r]));
    const alerts = data.alerts.filter((a) => a.donorId === donor.id && !a.failed);
    return {
      ...(data.meta.workspace && push && { pushAvailable: true, pushDevice: donor.pushId ?? null }),
      ...(data.meta.workspace && { history: alerts.filter(a => a.outcome === "donated")
        .map(a => ({ code: a.code, hospital: requests.get(a.requestId).hospital.name, date: a.settledOn })) }),
      run, name: donor.name, group: donor.group, maxKm: donor.maxKm, paused: Boolean(donor.paused), regular: donor.regular,
      telegram: botUrl ? (donor.telegram ? "on" : "off") : null,
      reason: whyNotReady(donor, now()), restUntil: isResting(donor, indiaDate(now())) ? restUntil(donor) : null, reminder: reminderOf(donor),
      messages: alerts.filter((a) => !a.outcome && ["asking", "enough", "none_left"].includes(requests.get(a.requestId).status))
        .filter((a) => a.reply === "yes" || (!a.reply && requests.get(a.requestId).status !== "enough"))
        .map((a) => ({ code: a.code, group: requests.get(a.requestId).group, hospital: requests.get(a.requestId).hospital.name, said: a.reply ?? null })),
      turns: data.bridges.flatMap((b) => b.turns.filter((t) => !t.done && t.donorId === donor.id)
        .map((t) => ({ bridgeId: b.id, date: t.date, giveBy: t.giveBy, hospital: b.hospital.name }))),
    };
  }

  async function changeMe(code, { paused, maxKm } = {}) {
    const { donor } = await loadMe(code);
    const set = {};
    if (typeof paused === "boolean") set.paused = paused || null;
    if ([5, 10, 25, 50].includes(maxKm)) set.maxKm = maxKm;
    if (!Object.keys(set).length) throw new UserError(400, "Choose what to change.");
    if (!await store.transact([{ pk: donor.pk, sk: donor.sk, when: { deleted: null }, set }])) throw new UserError(404, "This donor has been deleted.");
    return getMe(code);
  }

  /** Free any place they hold, then remove everything that describes them. */
  async function deleteMe(code) {
    for (let i = 0; i < TRIES; i++) {
      const { run, data, donor } = await loadMe(code);
      const mine = data.alerts.filter((a) => a.donorId === donor.id);
      const open = mine.find((a) => a.requestId === donor.openRequest);
      if (open?.reply === "yes" && !open.outcome) {
        try { await settleYes(run, open.requestId, donor.id, "withdrew"); } catch (error) { if (![404, 409].includes(error.status)) throw error; }
        continue;
      }
      if (open && !open.reply && !open.failed) { await reply(open.code, { answer: "no" }); continue; }
      await Promise.all([
        ...mine.map((a) => store.transact([{ pk: a.pk, sk: a.sk, set: { name: GONE, levels: null, certificate: null, chatLog: null, chatLast: null, chatEnd: null } }])),
        ...data.events.filter((e) => e.donorId === donor.id && e.text.startsWith(donor.name))
          .map((e) => store.transact([{ pk: e.pk, sk: e.sk, set: { text: GONE + e.text.slice(donor.name.length) } }])),
      ]);
      const ok = await store.transact([{
        pk: donor.pk, sk: donor.sk, when: { openRequest: null },
        set: {
          deleted: true, name: GONE, consent: false, secret: null, sex: null, birthYear: null, lastDonation: null,
          weightOk: null, regular: null, lat: null, lon: null, maxKm: null, paused: null, telegram: null, reminder: null,
          push: null, pushId: null, pushLang: null,
        },
      }]);
      if (ok) {
        if (donor.reminder && !donor.reminder.sent) {
          try { await unschedule({ run, donorId: donor.id }); } catch (error) { console.error("Reminder not removed:", error.message); }
        }
        if (donor.telegram) await forgetChat(donor.telegram, code);
        return { deleted: true };
      }
      await nap(10 * i);
    }
    throw new UserError(503, "Please try again.");
  }

  // ---- Telegram: each donor who joined a demo can connect their own chat. Only they get its messages. ----

  /** A link that works once, for 15 minutes. Pressing Start in the bot sends its last part back to us. */
  async function connectTelegram(code) {
    await loadMe(code);
    if (!botUrl) throw new UserError(403, "Telegram is not set up here.");
    const token = secret(18);
    await store.putMany([{ pk: `CONNECT#${token}`, sk: "LINK", code, expires: Math.floor(now() / 1000) + CONNECT_SECONDS }]);
    return { url: `${botUrl}?start=${token}` };
  }

  /** The donor pressed Start. Returns their name, or null if the link is used, old or wrong. */
  async function linkChat(token, chat) {
    const link = await store.get(`CONNECT#${token}`, "LINK");
    if (!link || link.used || link.expires <= now() / 1000) return null;
    let me;
    try { me = await loadMe(link.code); } catch (error) { if (error instanceof UserError) return null; throw error; }
    const { donor } = me;
    const before = await store.get(chatKey(chat), "ME");
    if (before?.code && before.code !== link.code) await unlinkChat(chat); // one chat speaks for one donor
    const ok = await store.transact([
      { pk: link.pk, sk: link.sk, when: { used: null }, set: { used: true } },
      { pk: donor.pk, sk: donor.sk, when: { deleted: null, secret: donor.secret }, set: { telegram: String(chat) } },
    ]);
    if (!ok) return null;
    await store.putMany([{ pk: chatKey(chat), sk: "ME", code: link.code, expires: expires() }]);
    return donor.name;
  }

  const forgetChat = (chat, code) => store.transact([{ pk: chatKey(chat), sk: "ME", when: { code }, set: { code: null } }]);

  /** Stop messages to this chat. Returns whether it was connected. */
  async function unlinkChat(chat) {
    const { code } = await store.get(chatKey(chat), "ME") ?? {};
    if (!code) return false;
    const [run, id] = code.split("~");
    const ok = await store.transact([{ ...donorKey(runKey(run), id), when: { telegram: String(chat) }, set: { telegram: null } }]);
    await forgetChat(chat, code);
    return ok;
  }

  async function disconnectTelegram(code) {
    const { donor } = await loadMe(code);
    if (donor.telegram) {
      await store.transact([{ pk: donor.pk, sk: donor.sk, when: { telegram: donor.telegram }, set: { telegram: null } }]);
      await forgetChat(donor.telegram, code);
    }
    return getMe(code);
  }

  /** For someone who joined, only their own connected chat may answer. Invented donors have no chat of their own. */
  async function mayAnswer(code, chat) {
    const { donorId, pk } = readCode(code);
    const donor = await store.get(pk, `DONOR#${donorId}`);
    return !donor?.joined || donor.telegram === String(chat);
  }

  // ---- Blood Bridge: a group of donors who take turns for one regular patient ----

  // `ownTurn`: a donor giving up their own turn, already known by their private link.
  async function loadBridge(run, bridgeId, viewer, ownTurn = false) {
    const data = await load(run);
    const bridge = data.bridges.find((b) => b.id === bridgeId);
    if (!bridge) throw new UserError(404, "This Blood Bridge was not found.");
    if (!ownTurn) mustBeHospital(data.meta, viewer, bridge);
    return { data, bridge };
  }

  async function createBridge(run, body = {}, viewer = null) {
    const { group, hospitalId, everyDays, firstDate, key } = body;
    const data = await load(run);
    const hospital = hospitalsOf(data.meta).find((h) => h.id === hospitalId);
    if (!GROUPS.includes(group)) throw new UserError(400, "Choose a blood group.");
    if (!hospital) throw new UserError(400, "Choose a hospital.");
    mustBeHospital(data.meta, viewer, { hospital });
    if (![15, 20, 30].includes(everyDays)) throw new UserError(400, "Choose how often blood is needed.");
    mustBePlannable(firstDate);
    const id = idFor(key, run, group, hospitalId, everyDays, firstDate);
    if (data.bridges.some((b) => b.id === id)) return { id };
    if (data.bridges.length >= MAX_BRIDGES) throw new UserError(429, "This demo has enough groups. Please start a new one.");
    const bridge = { id, group, hospital, everyDays, firstDate, members: [], marks: {}, version: 0 };
    const taken = new Set(data.bridges.flatMap((b) => b.members));
    bridge.members = bridgeCandidates(bridge, data.donors.filter((d) => !taken.has(d.id)), now()).slice(0, BRIDGE_MAX).map((d) => d.id);
    if (!bridge.members.length) throw new UserError(409, "No suitable donors were found for this group.");
    const pk = runKey(run);
    await store.transact([{ put: { pk, sk: `BRIDGE#${id}`, ...bridge, expires: expires() } }]);
    return { id };
  }

  async function getBridge(run, bridgeId, viewer = null) {
    const { data, bridge } = await loadBridge(run, bridgeId, viewer);
    const donor = new Map(data.donors.map((d) => [d.id, d]));
    const requests = new Map(data.requests.map((r) => [r.id, r]));
    const person = (id) => id && { id, name: donor.get(id).name };
    const next = bridge.turns.find((t) => !t.done)?.date;
    const members = bridge.members.map((id) => donor.get(id)).filter((d) => !d.deleted);
    const taken = new Set(data.bridges.flatMap((b) => b.members));
    return {
      id: bridge.id, group: bridge.group, hospital: bridge.hospital.name, everyDays: bridge.everyDays, atLeast: BRIDGE_MIN,
      turns: bridge.turns.map((t) => ({
        date: t.date, giveBy: t.giveBy, done: t.done, next: t.date === next, donor: person(t.donorId), backup: person(t.backupId),
        request: t.requestId && { id: t.requestId, status: requests.get(t.requestId).status },
        canAsk: !t.done && !t.donorId && !t.requestId && t.date <= addDays(indiaDate(now()), PLAN_TO),
      })),
      members: members.map((d) => ({
        id: d.id, name: d.name, km: Math.max(1, Math.round(distanceKm(bridge.hospital, d))), joined: Boolean(d.joined),
        turnOn: d.turnOn ?? null, away: whyNotAble(d, now())?.text ?? null,
        restUntil: isResting(d, indiaDate(now())) ? restUntil(d) : null,
      })),
      canAdd: members.filter((d) => !whyNotAble(d, now())).length >= BRIDGE_MAX ? []
        : bridgeCandidates(bridge, data.donors.filter((d) => !taken.has(d.id)), now()).slice(0, 3).map((d) => person(d.id)),
    };
  }

  /** Save a change to the group, unless someone else changed it first. */
  const saveBridge = (bridge, set, more = []) => store.transact([
    { ...reqKey(bridge), when: { version: bridge.version }, set: { ...set, version: bridge.version + 1 } }, ...more,
  ]);

  const changeTurn = (run, bridgeId, body, viewer = null) => updateTurn(run, bridgeId, body, viewer, false);
  async function updateTurn(run, bridgeId, { date, action, donorId } = {}, viewer, ownTurn) {
    if (!["skip", "donated", "ask"].includes(action)) throw new UserError(400, "Choose what happened.");
    for (let i = 0; i < TRIES; i++) {
      const { data, bridge } = await loadBridge(run, bridgeId, viewer, ownTurn);
      const turn = bridge.turns.find((t) => t.date === date);
      if (!turn) throw new UserError(404, "This turn was not found.");
      const mark = bridge.marks[date] ?? {};
      const mine = turn.donorId === donorId && Boolean(donorId);
      const view = () => ownTurn ? null : getBridge(run, bridgeId, viewer); // the donor sees their own page instead
      const save = (change, more) => saveBridge(bridge, { marks: { ...bridge.marks, [date]: { ...mark, ...change } } }, more);
      let ok;
      if (action === "skip") {
        if (mark.skip?.includes(donorId)) return view(); // pressed twice
        if (turn.done || !mine) throw new UserError(409, "This turn has changed. Please look again.");
        ok = await save({ skip: [...(mark.skip ?? []), donorId] });
      } else if (action === "donated") {
        if (turn.done && mine) return view();
        if (turn.done || !mine) throw new UserError(409, "This turn has changed. Please look again.");
        if (bridge.turns.find((t) => !t.done).date !== date) throw new UserError(409, "Record the earlier turn first.");
        const { lastDonation = null } = data.donors.find((d) => d.id === donorId);
        ok = await save({ donorId }, [{ ...donorKey(runKey(run), donorId), when: { lastDonation }, set: { lastDonation: turn.giveBy, missed: 0 } }]);
      } else {
        if (turn.requestId) return view();
        if (turn.done || turn.donorId) throw new UserError(409, "This turn has changed. Please look again.");
        // Someone outside the group: an ordinary planned request, which the hospital still confirms.
        const { id } = await createRequest(run, {
          group: bridge.group, units: 1, hospitalId: bridge.hospital.id, date, key: `${bridge.id}-${date}-${bridge.version}`,
        }, mark.skip ?? []);
        ok = await save({ requestId: id });
      }
      if (ok) return view();
      await nap(10 * i);
    }
    throw new UserError(503, "Please try again.");
  }

  async function addMember(run, bridgeId, { donorId } = {}, viewer = null) {
    for (let i = 0; i < TRIES; i++) {
      const { data, bridge } = await loadBridge(run, bridgeId, viewer);
      if (bridge.members.includes(donorId)) break;
      const { canAdd } = await getBridge(run, bridgeId, viewer);
      if (!canAdd.some((d) => d.id === donorId)) throw new UserError(409, "This donor cannot be added now.");
      if (await saveBridge(bridge, { members: [...bridge.members, donorId] })) break;
      await nap(10 * i);
    }
    return getBridge(run, bridgeId, viewer);
  }

  /** A donor who joined can give up their own turn. */
  async function skipMyTurn(code, { bridgeId, date } = {}) {
    const { run, data, donor } = await loadMe(code);
    const turn = data.bridges.find((b) => b.id === bridgeId)?.turns.find((t) => t.date === date);
    if (turn?.donorId === donor.id && !turn.done) await updateTurn(run, bridgeId, { date, action: "skip", donorId: donor.id }, null, true);
    return getMe(code);
  }

  // ---- Results ----

  /** What happened, counted from this demo's own records. Nothing here is estimated. */
  async function results(run, viewer = null) {
    const data = await load(run);
    mustBeHospital(data.meta, viewer);
    const mayRead = (hospital) => !data.meta.real || worksAt(viewer, hospital.id);
    const seconds = (from, to) => from && to ? Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000)) : null;
    const requests = data.requests.filter((r) => r.confirmedAt && mayRead(r.hospital))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => {
        const alerts = data.alerts.filter((a) => a.requestId === r.id && !a.failed);
        const yes = alerts.filter((a) => a.reply === "yes");
        return {
          id: r.id, group: r.group, units: r.units, hospital: r.hospital.name, status: r.status,
          asked: alerts.length, saidYes: yes.length, came: yes.filter((a) => a.outcome === "donated").length,
          didNotCome: yes.filter((a) => ["no-show", "withdrew"].includes(a.outcome)).length,
          firstYes: seconds(r.confirmedAt, yes.map((a) => a.repliedAt).filter(Boolean).sort()[0]),
          enough: seconds(r.confirmedAt, r.enoughAt),
        };
      });
    const total = (field) => requests.reduce((sum, r) => sum + r[field], 0);
    const bridges = data.bridges.filter((b) => mayRead(b.hospital));
    return {
      waitSeconds, requests,
      totals: { asked: total("asked"), saidYes: total("saidYes"), came: total("came"), didNotCome: total("didNotCome"),
        fromStock: requests.filter((r) => r.status === "from_stock").length },
      bridgeTurnsDone: bridges.flatMap((b) => b.turns).filter((t) => t.done).length, bridges: bridges.length,
    };
  }

  return {
    testPush, pushSettings, connectTelegram, disconnectTelegram, linkChat, unlinkChat, mayAnswer,
    getChat, chat, onWay, join, getMe, changeMe, deleteMe, skipMyTurn, createBridge, getBridge, changeTurn, addMember, results,
    checkStaff, checkHospital, createDemo, workspace, overview, createRequest, getRequest, confirmRequest, cancelRequest, useStock, askAnyway, markBombay,
    ask, check, getAlert, reply, inbox, listDonors, confirmNumber, recordArrival, withdraw, remind,
  };
}
