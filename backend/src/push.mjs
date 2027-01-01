import { createHash, ECDH } from "node:crypto";
import webpush from "web-push";

// Subscription URLs come from clients. Only contact known browser push services.
function validEndpoint(endpoint) {
  if (typeof endpoint !== "string" || endpoint.length > 2048) return false;
  try {
    const u = new URL(endpoint);
    if (u.protocol !== "https:" || u.port || u.username || u.password || u.hash || u.href !== endpoint) return false;
    if (u.hostname === "fcm.googleapis.com") return /^\/(fcm|wp)\//.test(u.pathname);
    if (u.hostname === "updates.push.services.mozilla.com") return u.pathname.startsWith("/wpush/");
    return /^(?:[a-z0-9-]+\.)?(web\.push\.apple\.com|notify\.windows\.com)$/.test(u.hostname) && u.pathname.length > 1;
  } catch { return false; }
}

export function subscriptionOf(input) {
  const { endpoint, keys } = input ?? {};
  if (!validEndpoint(endpoint) || typeof keys?.auth !== "string" || !/^[\w-]{22}$/.test(keys.auth)
      || typeof keys.p256dh !== "string" || !/^[\w-]{87}$/.test(keys.p256dh)) return null;
  try {
    ECDH.convertKey(keys.p256dh, "prime256v1", "base64url");
  } catch { return null; }
  return { endpoint, keys: { auth: keys.auth, p256dh: keys.p256dh } };
}

export const deviceId = endpoint => createHash("sha256").update(endpoint).digest("hex");

export function createPush(store, subject, send = fetch) {
  // Conditional creation gives all Lambda instances the same signing key across deployments.
  // This partition is separate from every run and has no donor TTL.
  let cached;
  async function signingKeys() {
    if (cached) return cached;
    const pk = "SYSTEM#PUSH", sk = "VAPID";
    let row = await store.get(pk, sk);
    if (!row) {
      const candidate = { pk, sk, ...webpush.generateVAPIDKeys() };
      row = await store.transact([{ put: candidate }]) ? candidate : await store.get(pk, sk);
    }
    cached = { subject, publicKey: row.publicKey, privateKey: row.privateKey };
    return cached;
  }
  return {
    publicKey: async () => (await signingKeys()).publicKey,
    async send(subscription, payload, ttl) {
      const target = subscriptionOf(subscription);
      if (!target) return 410;
      const req = webpush.generateRequestDetails(target, JSON.stringify(payload), {
        vapidDetails: await signingKeys(), TTL: ttl, urgency: "high",
        topic: deviceId(payload.code).slice(0, 32),
      });
      const response = await send(target.endpoint, {
        method: "POST", headers: req.headers, body: req.body, redirect: "error", signal: AbortSignal.timeout(2500),
      });
      await response.body?.cancel();
      return response.status;
    },
  };
}
