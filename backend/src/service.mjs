// Everything the website can do. Works with either store.
import { createHash, randomBytes } from "node:crypto";
import {
  ASKS_PER_MISSING, CAN_ASK, GROUPS, HOSPITALS, distanceKm, indiaDate, isDate, isResting,
  nextDonors, restUntil, roughDirection, targetFor, whyNotAsked, whyNotReady,
} from "./domain.mjs";
import { sampleDonors } from "./seed.mjs";

export class UserError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const KEEP_SECONDS = 24 * 3600;
const MAX_REQUESTS = 20;
const TRIES = 12;
const secret = (bytes) => randomBytes(bytes).toString("base64url");
const runKey = (run) => `RUN#${run}`;
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

export function createService({ store, startWaves, notify = async () => {}, now = Date.now, waitSeconds = 20, teamKey = "" }) {
  const expires = () => Math.floor(now() / 1000) + KEEP_SECONDS;

  let sequence = 0; // keeps events from the same moment in order
  const rowEvent = (pk, requestId, text, kind = "info") => ({
    put: {
      pk, sk: `EVENT#${requestId}#${new Date(now()).toISOString()}#${String(sequence++).padStart(6, "0")}${secret(3)}`,
      at: new Date(now()).toISOString(), text, kind, expires: expires(),
    },
  });

  async function load(run) {
    if (!/^[\w-]{16}$/.test(run ?? "")) throw new UserError(404, "This demo was not found.");
    const rows = await store.list(runKey(run));
    const meta = rows.find((r) => r.sk === "META");
    if (!meta) throw new UserError(404, "This demo has ended. Please start a new one.");
    const of = (prefix) => rows.filter((r) => r.sk.startsWith(prefix));
    return { meta, donors: of("DONOR#"), requests: of("REQ#"), alerts: of("ALERT#"), events: of("EVENT#") };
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

  const reqKey = (r) => ({ pk: r.pk, sk: r.sk });
  const donorKey = (pk, id) => ({ pk, sk: `DONOR#${id}` });

  /** Let donors go who are no longer needed. People who said yes stay booked until closing. */
  async function release(run, requestId, includeAccepted) {
    const { alerts } = pick(await load(run), requestId);
    await Promise.all(alerts
      .filter((a) => !a.outcome && (a.reply !== "yes" || includeAccepted))
      .map((a) => store.transact([{
        ...donorKey(runKey(run), a.donorId), when: { openRequest: requestId }, set: { openRequest: null },
      }])));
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

  async function createDemo({ key } = {}) {
    if (key && (!teamKey || key !== teamKey)) throw new UserError(403, "That team key is not right.");
    const run = secret(12);
    const pk = runKey(run);
    await store.putMany([
      ...sampleDonors(now()).map((d) => ({ pk, sk: `DONOR#${d.id}`, ...d, expires: expires() })),
      { pk, sk: "META", real: Boolean(key), createdAt: new Date(now()).toISOString(), expires: expires() },
    ]);
    return { run };
  }

  async function overview(run, viewer = null) {
    const { meta, requests, alerts } = await load(run);
    return {
      staffOnly: meta.real,
      staffAt: viewer && HOSPITALS.filter((h) => worksAt(viewer, h.id)).map((h) => h.name),
      hospitals: HOSPITALS.map(({ id, name, phone }) => ({ id, name, phone })),
      requests: requests
        .filter((r) => !meta.real || worksAt(viewer, r.hospital.id))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((r) => publicRequest(r, alerts.filter((a) => a.requestId === r.id))),
    };
  }

  // ---- Requests ----

  function publicRequest(r, alerts) {
    return {
      id: r.id, group: r.group, units: r.units, target: r.target, accepted: r.accepted, donated: r.donated,
      status: r.status, wave: r.wave, radius: r.radius ?? null, nextCheckAt: r.nextCheckAt ?? null,
      neededBy: r.neededBy, createdAt: r.createdAt, waitSeconds,
      hospital: { id: r.hospital.id, name: r.hospital.name, phone: r.hospital.phone },
      counts: {
        asked: alerts.filter((a) => !a.failed).length,
        waiting: alerts.filter((a) => !a.failed && !a.reply).length,
        cannot: alerts.filter((a) => a.reply === "no" || a.reply === "resting" || a.outcome === "withdrew").length,
        failed: alerts.filter((a) => a.failed).length,
      },
    };
  }

  async function createRequest(run, body = {}) {
    const { requests } = await load(run);
    const { group, units, hospitalId, hours, key } = body;
    const hospital = HOSPITALS.find((h) => h.id === hospitalId);
    if (!GROUPS.includes(group)) throw new UserError(400, "Choose a blood group.");
    if (!Number.isInteger(units) || units < 1 || units > 6) throw new UserError(400, "Choose between 1 and 6 units.");
    if (!hospital) throw new UserError(400, "Choose a hospital.");
    if (![6, 12, 24, 48].includes(hours)) throw new UserError(400, "Choose when the blood is needed.");
    // The form sends one key each time it is opened. If the answer is lost and the family sends again,
    // the same key and details give the same id, so no second request is made. Changed details do.
    const sameAgain = typeof key === "string" && /^[\w-]{16,64}$/.test(key);
    const seed = sameAgain ? createHash("sha256").update([run, key, group, units, hospitalId, hours].join("|")).digest() : randomBytes(6);
    const id = seed.toString("base64url").slice(0, 8).replace(/[^A-Za-z0-9]/g, "x");
    if (requests.some((r) => r.id === id)) return { id };
    if (requests.length >= MAX_REQUESTS) throw new UserError(429, "This demo is full. Please start a new one.");
    const pk = runKey(run);
    const ops = [
      {
        put: {
          pk, sk: `REQ#${id}`, id, group, units, hospital, target: targetFor(units), accepted: 0, donated: 0,
          status: "waiting", wave: 0, starts: 0,
          neededBy: new Date(now() + hours * 3600 * 1000).toISOString(),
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
      direction: roughDirection(request.hospital, donor.get(a.donorId)),
    });
    // In a protected run, only that hospital's staff see who the donors are.
    const canManage = !data.meta.real || worksAt(viewer, request.hospital.id);
    const names = alerts.map((a) => a.name);
    const hideName = (text) => {
      const name = names.find((n) => text.startsWith(`${n} `));
      return name ? `A donor${text.slice(name.length)}` : text;
    };
    return {
      ...publicRequest(request, alerts),
      staffOnly: data.meta.real,
      canManage,
      coming: alerts.filter((a) => a.reply === "yes").map((a, i) => ({
        donorId: canManage ? a.donorId : `donor-${i + 1}`, name: canManage ? a.name : null, group: a.group, ...spot(a), outcome: a.outcome ?? null,
      })),
      waiting: alerts.filter((a) => !a.failed && !a.reply).map(spot), // no names before a yes
      events: events.map(({ at, text, kind }) => ({ at, text: canManage ? text : hideName(text), kind })).reverse(),
    };
  }

  async function confirmRequest(run, requestId) {
    const { request } = pick(await load(run), requestId);
    const ok = await begin(request, run, "waiting", {}, `${request.hospital.name} confirmed this request`);
    if (!ok) throw new UserError(409, "This request has already been checked.");
  }

  async function cancelRequest(run, requestId) {
    for (let i = 0; i < TRIES; i++) {
      const { request } = pick(await load(run), requestId);
      if (["closed", "cancelled"].includes(request.status)) throw new UserError(409, "This request has already ended.");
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

    const want = (request.target - request.accepted) * ASKS_PER_MISSING;
    const tried = new Set(alerts.map((a) => a.donorId));
    let sent = 0, failed = 0, unsent = 0, radius = null, keptForLast = false;
    let real = data.meta.real && wave === 1; // one real message per request, to the first donor

    while (sent === 0) {
      const next = nextDonors(data.donors, request, tried, wave, now());
      if (!next.list.length) break;
      ({ radius, keptForLast } = next);
      for (const { donor, km } of next.list) {
        if (sent >= want) break;
        tried.add(donor.id);
        const outcome = await askOne({ run, request, donor, km, wave, starts, real });
        if (outcome !== "skipped") real = false;
        if (outcome === "stopped") return { ...result, done: true };
        if (outcome === "sent") sent++;
        if (outcome === "failed") failed++;
        if (outcome === "unsent") unsent++;
      }
    }

    const active = { status: "asking", starts };
    if (sent === 0) {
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
    // A reply may update the request at the same moment, so try again if it does.
    for (let i = 0; i < TRIES; i++) {
      const ok = await store.transact([
        {
          ...reqKey(request), when: active,
          set: { wave, radius, nextCheckAt: new Date(now() + waitSeconds * 1000).toISOString() },
        },
        rowEvent(request.pk, requestId, `Asked ${sent} ${keptForLast ? "O− " : ""}${sent === 1 ? "donor" : "donors"} within ${radius} km${lastText}${failedText}${unsentText}`),
      ]);
      if (ok) break;
      const latest = await store.get(request.pk, request.sk);
      if (latest.status !== "asking" || latest.starts !== starts) return { ...result, done: true };
      await nap(10 * i);
    }
    return { ...result, done: false };
  }

  async function askOne({ run, request, donor, km, wave, starts, real }) {
    const { pk } = request;
    const sk = `ALERT#${request.id}#${donor.id}`;
    const code = [run, request.id, donor.id, secret(9)].join("~");
    const alert = {
      pk, sk, requestId: request.id, donorId: donor.id, name: donor.name, group: donor.group, km, wave, code,
      sentAt: new Date(now()).toISOString(), expires: expires(),
    };
    for (let i = 0; i < TRIES; i++) {
      // All or nothing: the request is still open, and the donor is free and not asked before.
      const ok = await store.transact([
        { ...reqKey(request), when: { status: "asking", starts } },
        { put: alert },
        { ...donorKey(pk, donor.id), when: { openRequest: null }, set: { openRequest: request.id, lastAskedAt: now() } },
      ]);
      if (ok) break;
      const [r, d, a] = await Promise.all([
        store.get(pk, request.sk), store.get(pk, `DONOR#${donor.id}`), store.get(pk, sk),
      ]);
      if (r.status !== "asking" || r.starts !== starts) return "stopped";
      if (a || d.openRequest || i === TRIES - 1) return "skipped";
      await nap(10 * i);
    }
    if (donor.numberWorks && !real) return "sent";
    if (donor.numberWorks) {
      try {
        await notify({
          code, name: donor.name, group: request.group, units: request.units, hospital: request.hospital.name,
          km: Math.max(1, Math.round(km)), neededBy: request.neededBy,
        });
        return "sent";
      } catch (error) {
        // Our messaging failed, so the donor's number is not to blame.
        console.error("Real message failed:", error.message);
        await store.transact([
          { pk, sk, set: { failed: true } },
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
    const { requestId, donorId, pk } = readCode(code);
    const [alert, request, donor, meta] = await Promise.all([
      store.get(pk, `ALERT#${requestId}#${donorId}`), store.get(pk, `REQ#${requestId}`), store.get(pk, `DONOR#${donorId}`),
      store.get(pk, "META"),
    ]);
    if (!alert || alert.code !== code || alert.failed) throw new UserError(404, "This link is not right, or it has expired.");
    return { alert, request, donor, demo: !meta?.real };
  }

  async function getAlert(code) {
    const { alert, request, donor, demo } = await loadAlert(code);
    const open = ["asking", "none_left"].includes(request.status);
    let state = alert.reply ?? (open ? "open" : "late");
    if (alert.outcome) state = alert.outcome;
    else if (state === "yes" && ["closed", "cancelled"].includes(request.status)) state = "ended";
    return {
      demo, state, name: donor.name, donorGroup: donor.group, group: request.group, units: request.units,
      hospital: { name: request.hospital.name, phone: request.hospital.phone },
      km: Math.max(1, Math.round(alert.km)), neededBy: request.neededBy, requestStatus: request.status,
      restUntil: ["resting", "donated"].includes(state) ? restUntil(donor) : null,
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
        { pk: alert.pk, sk: alert.sk, when: { reply: null }, set: { reply: value } },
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
        if (isResting({ ...donor, lastDonation: last }, today)) {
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
              set: { accepted, ...(full && { status: "enough", nextCheckAt: null }) },
            },
            rowEvent(alert.pk, request.id, `${donor.name} said yes (${accepted} of ${request.target})`, "good"),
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
    const { meta, alerts, requests } = await load(run);
    mustBeStaff(meta, viewer);
    const byId = new Map(requests.map((r) => [r.id, r]));
    return {
      messages: alerts.filter((a) => !a.failed && (!meta.real || worksAt(viewer, byId.get(a.requestId).hospital.id)))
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
    mustBeStaff(data.meta, viewer, request);
    const from = request?.hospital ?? HOSPITALS.find((h) => worksAt(viewer, h.id)) ?? HOSPITALS[0];
    return {
      group: request?.group ?? null,
      donors: data.donors
        .filter((d) => !request || CAN_ASK[request.group].includes(d.group))
        .map((d) => ({
          id: d.id, name: d.name, group: d.group, km: Math.max(1, Math.round(distanceKm(from, d))),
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
      const donated = request.donated + (gave ? 1 : 0);
      const closed = donated >= request.units;
      const accepted = request.accepted - (gave ? 0 : 1);
      const ok = await store.transact([
        { pk: alert.pk, sk: alert.sk, when: { outcome: null }, set: { outcome } },
        {
          ...donorKey(alert.pk, donorId),
          set: { openRequest: null, ...(gave && { lastDonation: indiaDate(now()) }) },
        },
        {
          ...reqKey(request), when: { status: request.status, accepted: request.accepted, donated: request.donated },
          set: { donated, accepted, ...(closed && { status: "closed", nextCheckAt: null }) },
        },
        rowEvent(request.pk, requestId, `${alert.name} ${text}`, gave ? "good" : "info"),
        ...(closed ? [rowEvent(request.pk, requestId, "All donations recorded. Request closed", "stop")] : []),
      ]);
      if (!ok) { await nap(10 * i); continue; }
      if (closed) await release(run, requestId, true);
      else if (request.status === "enough" && accepted < request.units) {
        // Spares are used up, so start asking again.
        await begin({ ...request, accepted }, run, "enough", {}, "Not enough donors now. Asking again");
      }
      return;
    }
    throw new UserError(503, "Please try again.");
  }

  return {
    checkStaff, createDemo, overview, createRequest, getRequest, confirmRequest, cancelRequest,
    ask, check, getAlert, reply, inbox, listDonors, confirmNumber, recordArrival, withdraw,
  };
}
