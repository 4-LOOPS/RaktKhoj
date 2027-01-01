import { createHash, timingSafeEqual } from "node:crypto";
import { HOSPITALS } from "./domain.mjs";
import { cityList } from "./places.mjs";
import { UserError } from "./service.mjs";
import { LiveError } from "./live.mjs";
import { readFileSync } from "node:fs";
import { PAGE, pageKey } from "./simulate.mjs";

// The proof page's answers, worked out ahead of time from simulate.mjs. A test checks that they still match.
const PROOFS = JSON.parse(readFileSync(new URL("./proof-results.json", import.meta.url), "utf8"));
const nearest = (list, value) => list.reduce((best, x) => (Math.abs(x - value) < Math.abs(best - value) ? x : best));
function proof(query) {
  const yes = nearest(PAGE.yes, Number(query.yes) || 30), miss = nearest(PAGE.miss, Number(query.miss ?? 20) || 0);
  return PROOFS[pageKey(yes, miss)];
}

/** Who signed in, from claims that API Gateway has already checked. Groups are hospital ids. */
export function viewerFrom(claims) {
  if (!claims) return null;
  const groups = String(claims["cognito:groups"] ?? "").split(/[\s,[\]"]+/); // may arrive as "[city lakeside]"
  return {
    hospitals: HOSPITALS.map((h) => h.id).filter((id) => groups.includes(id)),
    // Live mode: groups named after a real hospital or blood bank, such as "h-way-158038115".
    places: groups.filter((g) => /^[hb]-(node|way|relation)-\d+$/.test(g)), sub: claims.sub ?? null,
    username: claims["cognito:username"] ?? claims.username ?? null, email: claims.email ?? null,
  };
}

/** A signed-in donor, from the donor pool's checked claims. */
const donorFrom = (claims) => claims?.sub ? { donor: String(claims.sub), email: claims.email ?? null } : null;

// Live mode. Family links carry their secret in the body, never in the address.
const liveRoutes = (l) => [
  ["GET", "/live/info", () => l.info()],
  ["GET", "/live/cities", () => l.cities()],
  ["GET", "/live/places", (_, __, q) => l.nearby(q)],
  ["GET", "/live/places/search", (_, __, q) => l.searchPlaces(q)],
  ["GET", "/live/banks", (_, __, q) => l.banksFor(q)],
  ["POST", "/live/requests", (_, b, __, ___, ____, ip) => l.createRequest(b, { ip })], // refuses: no account
  ["POST", `/live/requests/${ID}/track`, ([id], b) => l.track(id, b.token)],
  ["POST", `/live/requests/${ID}/share`, ([id], b) => l.shareLink(id, b.token)],
  ["POST", `/live/requests/${ID}/unshare`, ([id], b) => l.revokeShares(id, b.token)],
  ["POST", `/live/requests/${ID}/shared`, ([id], b) => l.shared(id, b.share)],
  ["POST", `/live/requests/${ID}/cancel`, ([id], b) => l.cancel(id, b.token, b)],
  ["POST", `/live/requests/${ID}/answer`, ([id], b) => l.answerQuestion(id, b.token, b)],
  ["POST", `/live/requests/${ID}/report`, ([id], b) => l.report(id, b.token, b)],
  ["POST", `/live/requests/${ID}/message`, ([id], b) => l.familyMessage(id, b.token, b)],
  // Hospital and blood centre staff, behind /staff.
  ["GET", "/live/queue", (_, __, ___, who) => l.queue(who)],
  ["GET", "/live/mine", (_, __, ___, who) => l.mine(who)],
  ["GET", "/live/apply", (_, __, ___, who) => l.myApplications(who)],
  ["POST", "/live/apply", (_, b, __, who) => l.applyStaff(who, b)],
  ["GET", `/live/desk/${ID}`, ([id], _, __, who) => l.staffView(who, id)],
  ["POST", `/live/desk/${ID}/decide`, ([id], b, __, who) => l.decide(who, id, b)],
  ["POST", `/live/desk/${ID}/stop`, ([id], _, __, who) => l.stopOutreach(who, id)],
  ["POST", `/live/desk/${ID}/close`, ([id], _, __, who) => l.closeRequest(who, id)],
  ["POST", `/live/desk/${ID}/donors`, ([id], b, __, who) => l.recordDonor(who, id, b)],
  ["GET", `/live/stock/${ID}`, ([id], _, __, who) => l.stock(who, id)],
  ["POST", `/live/stock/${ID}`, ([id], b, __, who) => l.setStock(who, id, b)],
  ["POST", `/live/stock/${ID}/reserve`, ([id], b, __, who) => l.reserve(who, id, b)],
].map(([method, path, run]) => ({ method, path: new RegExp(`^${path}$`), run }));

// Signed-in donors, behind /donor. `who` here is the donor.
const donorRoutes = (l) => [
  // A family's own requests: sending one needs an account.
  ["GET", "/family/requests", (_, __, ___, who) => l.myRequests(who)],
  ["POST", "/family/requests", (_, b, __, who, ____, ip) => l.createRequest(b, { ip, owner: who })],
  ["GET", "/me", (_, __, ___, who) => l.me(who)],
  ["POST", "/me", (_, b, __, who) => l.saveProfile(who, b)],
  ["POST", "/me/availability", (_, b, __, who) => l.setAvailability(who, b)],
  ["POST", "/me/consent", (_, b, __, who) => l.setConsent(who, b)],
  ["POST", "/me/donations", (_, b, __, who) => l.addDonation(who, b)],
  ["GET", "/me/export", (_, __, ___, who) => l.exportData(who)],
  ["POST", "/me/delete", (_, __, ___, who) => l.deleteAccount(who)],
  ["POST", "/me/devices", (_, b, __, who) => l.addDevice(who, b)],
  ["POST", "/me/devices/test", (_, __, ___, who) => l.testPush(who)],
  ["POST", `/me/devices/${ID}/remove`, ([id], _, __, who) => l.removeDevice(who, id)],
  ["GET", `/requests/${ID}`, ([id], _, __, who) => l.invitation(who, id)],
  ["POST", `/requests/${ID}/shown`, ([id], _, __, who) => l.shown(who, id)],
  ["POST", `/requests/${ID}/respond`, ([id], b, __, who) => l.respond(who, id, b)],
  ["POST", `/requests/${ID}/on-way`, ([id], b, __, who) => l.onTheWay(who, id, b)],
  ["GET", `/requests/${ID}/messages`, ([id], _, __, who) => l.donorMessages(who, id)],
  ["POST", `/requests/${ID}/messages`, ([id], b, __, who) => l.donorMessage(who, id, b)],
].map(([method, path, run]) => ({ method, path: new RegExp(`^${path}$`), run }));

// Checks the person before the action. `isRequest`: the second part of the path is a request.
// `family`: the family may do it too in the public demo, such as cancelling their own request.
const staffFirst = (s) => (action, isRequest = true, family = false) => async (args, body, query, who) => {
  await (family ? s.checkStaff : s.checkHospital)(args[0], who, isRequest ? args[1] : undefined);
  return action(args, body);
};

const MAX_BODY = 10_000; // every real request is far smaller
const ID = "([^/]+)";
// A family session grants access only to its requests. Never inherit staff
// permissions here, even if this browser is also signed in as a hospital.
function family(headers) {
  const key = headers["x-family-key"];
  if (!/^[a-f0-9]{32}$/.test(key ?? "")) throw new UserError(403, "Open your Family dashboard first.");
  return { hospitals: [], family: createHash("sha256").update(key).digest("hex") };
}
const workspaceId = "(w_[\\w-]{16})";
const routes = (s, staff = staffFirst(s)) => [
  ["POST", "/workspace", (_, b) => s.workspace(b.city)],
  ["GET", `/family/${workspaceId}`, ([run], _, __, ___, headers) => s.overview(run, family(headers))],
  ["POST", `/family/${workspaceId}/requests`, ([run], b, _, __, headers) => s.createRequest(run, b, null, family(headers).family)],
  ["GET", `/family/${workspaceId}/requests/${ID}`, ([run, id], _, __, ___, headers) => s.getRequest(run, id, family(headers))],
  ["POST", `/family/${workspaceId}/requests/${ID}/cancel`, async ([run, id], _, __, ___, headers) => {
    const request = await s.getRequest(run, id, family(headers));
    if (!request.own) throw new UserError(403, "This request belongs to another dashboard.");
    return s.cancelRequest(run, id);
  }],
  ["GET", "/cities", () => ({ cities: cityList() })],
  ["POST", "/demo", (_, b) => s.createDemo(b)],
  ["GET", "/simulate", (_, __, q) => proof(q)],
  ["GET", `/runs/${ID}`, ([run], _, __, who) => s.overview(run, who)],
  ["GET", `/runs/${ID}/inbox`, ([run], _, __, who) => s.inbox(run, who)],
  ["GET", `/runs/${ID}/donors`, ([run], _, q, who) => s.listDonors(run, q.request, who)],
  ["POST", `/runs/${ID}/donors/${ID}/confirm`, staff(([run, id]) => s.confirmNumber(run, id), false)],
  ["POST", `/runs/${ID}/requests`, ([run], b) => s.createRequest(run, b)],
  ["GET", `/runs/${ID}/requests/${ID}`, ([run, id], _, __, who) => s.getRequest(run, id, who)],
  ["POST", `/runs/${ID}/requests/${ID}/confirm`, staff(([run, id]) => s.confirmRequest(run, id))],
  ["POST", `/runs/${ID}/requests/${ID}/cancel`, staff(([run, id]) => s.cancelRequest(run, id), true, true)],
  ["POST", `/runs/${ID}/requests/${ID}/stock`, staff(([run, id], b) => s.useStock(run, id, b))],
  ["POST", `/runs/${ID}/requests/${ID}/ask-anyway`, staff(([run, id]) => s.askAnyway(run, id))],
  ["POST", `/runs/${ID}/requests/${ID}/bombay`, staff(([run, id]) => s.markBombay(run, id))],
  ["POST", `/runs/${ID}/requests/${ID}/arrivals`, staff(([run, id], b) => s.recordArrival(run, id, b))],
  ["GET", `/runs/${ID}/results`, ([run], _, __, who) => s.results(run, who)],
  ["POST", `/runs/${ID}/bridges`, ([run], b, _, who) => s.createBridge(run, b, who)],
  ["GET", `/runs/${ID}/bridges/${ID}`, ([run, id], _, __, who) => s.getBridge(run, id, who)],
  ["POST", `/runs/${ID}/bridges/${ID}/turns`, ([run, id], b, _, who) => s.changeTurn(run, id, b, who)],
  ["POST", `/runs/${ID}/bridges/${ID}/members`, ([run, id], b, _, who) => s.addMember(run, id, b, who)],
  ["POST", `/runs/${ID}/join`, ([run], b) => s.join(run, b)],
  ["GET", `/me/${ID}`, ([code]) => s.getMe(code)],
  ["GET", `/me/${ID}/push`, ([code]) => s.pushSettings(code)],
  ["POST", `/me/${ID}/push`, ([code], b) => s.pushSettings(code, b)],
  ["POST", `/me/${ID}/push/test`, ([code], b) => s.testPush(code, b)],
  ["POST", `/me/${ID}`, ([code], b) => s.changeMe(code, b)],
  ["POST", `/me/${ID}/skip`, ([code], b) => s.skipMyTurn(code, b)],
  ["POST", `/me/${ID}/telegram`, ([code]) => s.connectTelegram(code)],
  ["POST", `/me/${ID}/telegram/off`, ([code]) => s.disconnectTelegram(code)],
  ["POST", `/me/${ID}/delete`, ([code]) => s.deleteMe(code)],
  ["GET", `/alerts/${ID}`, ([code]) => s.getAlert(code)],
  ["GET", `/alerts/${ID}/chat`, ([code]) => s.getChat(code)],
  ["POST", `/alerts/${ID}/chat`, ([code], b) => s.chat(code, b)],
  ["POST", `/alerts/${ID}/on-the-way`, ([code]) => s.onWay(code)],
  ["POST", `/alerts/${ID}/withdraw`, ([code]) => s.withdraw(code)],
  ["POST", `/alerts/${ID}/reply`, ([code], b) => s.reply(code, b)],
].map(([method, path, run]) => ({ method, path: new RegExp(`^${path}$`), run }));

const same = (a, b) => timingSafeEqual(...[a, b].map((x) => createHash("sha256").update(String(x)).digest()));

/** Returns { status, body } for one web request. `telegram` answers n8n, which must know the key. */
export function createRouter(service, { telegram, key, live } = {}) {
  const table = routes(service);
  if (live) table.push(...liveRoutes(live));
  const donorTable = live ? donorRoutes(live) : [];
  if (telegram && key) {
    table.push({
      method: "POST", path: /^\/telegram$/,
      run: (_, body, __, ___, headers) => {
        if (!same(headers["x-rakt-key"] ?? "", key)) throw new UserError(403, "That key is not right.");
        return telegram(body);
      },
    });
  }
  // Signed-in staff use the same paths with /staff in front. Without checked claims, that prefix gives nothing.
  return async ({ method, path: fullPath, query = {}, body, claims, headers = {}, ip = "" }) => {
    // /donor paths carry a donor's sign-in, checked by API Gateway against the donor pool.
    const asDonor = /^\/donor(?=\/)/.test(fullPath);
    const path = fullPath.replace(/^\/(staff|donor)(?=\/)/, "");
    const who = asDonor ? donorFrom(claims) : viewerFrom(claims);
    try {
      for (const route of asDonor ? donorTable : table) {
        const match = route.method === method && route.path.exec(path);
        if (!match) continue;
        let data = {};
        if (body?.length > MAX_BODY) throw new UserError(413, "The request is too long.");
        if (body) {
          try { data = JSON.parse(body); } catch { throw new UserError(400, "The request could not be read."); }
          if (!data || typeof data !== "object") throw new UserError(400, "The request could not be read.");
        }
        let args;
        try { args = match.slice(1).map(decodeURIComponent); } catch { throw new UserError(404, "Not found."); }
        return { status: 200, body: (await route.run(args, data, query, who, headers, ip)) ?? { ok: true } };
      }
      return { status: 404, body: { error: "Not found." } };
    } catch (error) {
      if (error instanceof UserError || error instanceof LiveError) return { status: error.status, body: { error: error.message } };
      console.error(error);
      return { status: 500, body: { error: "Something went wrong. Please try again." } };
    }
  };
}
