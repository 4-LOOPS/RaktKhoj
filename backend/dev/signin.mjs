// A stand-in for the Amazon Cognito sign-in page, for this computer only. It has no passwords.
// It is outside src/, so it is never sent to AWS.
import { createHash, randomBytes } from "node:crypto";

// [name, groups, sub]. Live mode staff belong to a real place; donors use the donor sign-in ("local-donor").
const PEOPLE = {
  local: [
    ["City Hospital staff", "[city]", "staff-city"], ["Lakeside Clinic staff", "[lakeside]", "staff-lakeside"],
    ["Sir Ganga Ram Hospital staff (live mode)", "[h-way-158038115]", "staff-gangaram"],
    ["Indian Red Cross blood bank staff, Delhi (live mode)", "[b-node-6888422313]", "staff-redcross"],
    ["Someone with no hospital", "", "staff-none"],
    ["Rakt Radar team (admin)", "[admins]", "staff-admin"],
  ],
  "local-donor": [["Donor Ravi", "", "donor-ravi"], ["Donor Meera", "", "donor-meera"], ["A new donor", "", "donor-new"]],
};
const id = () => randomBytes(18).toString("base64url");
const local = (address) => { try { return new URL(address).hostname === "localhost"; } catch { return false; } };

export function localSignIn({ hours = 1, now = Date.now } = {}) {
  const codes = new Map();
  const tokens = new Map();

  /** The person's claims, or null if the sign-in is not valid. */
  function claims(header = "") {
    const found = tokens.get(header.replace(/^Bearer /, ""));
    return found && found.until > now() ? found.claims : null;
  }

  /** Answers the sign-in addresses. Returns false for any other address. */
  function handle(req, url, body, res) {
    const send = (status, type, text, extra = {}) => { res.writeHead(status, { "content-type": type, ...extra }).end(text); return true; };
    const q = url.searchParams;
    if (url.pathname === "/oauth2/authorize") {
      const back = q.get("redirect_uri");
      if (!local(back) || q.get("code_challenge_method") !== "S256") return send(400, "text/plain", "Bad sign-in address.");
      const people = PEOPLE[q.get("client_id")] ?? PEOPLE.local;
      const links = people.map(([name, groups, sub]) => {
        const code = id();
        codes.set(code, { groups, sub, challenge: q.get("code_challenge"), back });
        const to = new URL(back);
        to.search = new URLSearchParams({ code, state: q.get("state") ?? "" });
        return `<p><a href="${to.href.replaceAll("&", "&amp;")}">${name}</a></p>`;
      }).join("");
      return send(200, "text/html; charset=utf-8",
        `<!doctype html><meta name="viewport" content="width=device-width"><title>Practice sign-in</title><body style="font:20px system-ui;margin:32px"><h1>Practice sign-in</h1><p>Only on this computer. Choose who you are:</p>${links}`);
    }
    if (url.pathname === "/oauth2/token" && req.method === "POST") {
      const form = new URLSearchParams(body);
      const saved = codes.get(form.get("code"));
      codes.delete(form.get("code")); // a code works once
      const challenge = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
      if (!saved || saved.challenge !== challenge || saved.back !== form.get("redirect_uri")) {
        return send(400, "application/json", '{"error":"invalid_grant"}');
      }
      const token = id();
      tokens.set(token, { until: now() + hours * 3600e3, claims: { "cognito:groups": saved.groups, sub: saved.sub } });
      return send(200, "application/json", JSON.stringify({ access_token: token, expires_in: hours * 3600 }));
    }
    if (url.pathname === "/logout") {
      if (!local(q.get("logout_uri"))) return send(400, "text/plain", "Bad sign-out address.");
      return send(302, "text/plain", "", { location: q.get("logout_uri") });
    }
    return false;
  }
  return { claims, handle };
}
