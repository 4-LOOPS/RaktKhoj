import { createHash, timingSafeEqual } from "node:crypto";
import { HOSPITALS } from "./domain.mjs";
import { cityList } from "./places.mjs";
import { UserError } from "./service.mjs";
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
  return { hospitals: HOSPITALS.map((h) => h.id).filter((id) => groups.includes(id)) };
}

// Checks the person before the action. `isRequest`: the second part of the path is a request.
const staffFirst = (s) => (action, isRequest = true) => async (args, body, query, who) => {
  await s.checkStaff(args[0], who, isRequest ? args[1] : undefined);
  return action(args, body);
};

const MAX_BODY = 10_000; // every real request is far smaller
const ID = "([^/]+)";
const routes = (s, staff = staffFirst(s)) => [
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
  ["POST", `/runs/${ID}/requests/${ID}/cancel`, staff(([run, id]) => s.cancelRequest(run, id))],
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
export function createRouter(service, { telegram, key } = {}) {
  const table = routes(service);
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
  return async ({ method, path: fullPath, query = {}, body, claims, headers = {} }) => {
    const path = fullPath.replace(/^\/staff(?=\/)/, "");
    const who = viewerFrom(claims);
    try {
      for (const route of table) {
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
        return { status: 200, body: (await route.run(args, data, query, who, headers)) ?? { ok: true } };
      }
      return { status: 404, body: { error: "Not found." } };
    } catch (error) {
      if (error instanceof UserError) return { status: error.status, body: { error: error.message } };
      console.error(error);
      return { status: 500, body: { error: "Something went wrong. Please try again." } };
    }
  };
}
