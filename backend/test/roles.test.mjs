import assert from "node:assert/strict";
import { test } from "node:test";
import { createRouter } from "../src/http.mjs";
import { createService } from "../src/service.mjs";
import { memoryStore } from "../src/store-memory.mjs";
import { cityList } from "../src/places.mjs";
import { createECDH, randomBytes } from "node:crypto";
import { createPush, subscriptionOf } from "../src/push.mjs";

async function setup(options = {}) {
  let now = Date.now();
  const sent = [], started = [];
  const service = createService({ store: memoryStore(), now: () => now,
    notify: async m => sent.push(m), startWaves: async m => started.push(m), ...options });
  const route = createRouter(service);
  const call = (path, body, key, staff) => route({ method: body ? "POST" : "GET", path,
    body: body ? JSON.stringify(body) : undefined, headers: key ? { "x-family-key": key } : {},
    claims: staff ? { "cognito:groups": [staff] } : undefined });
  const city = cityList().find(c => c.name === "Delhi").id;
  const open = async () => (await call("/workspace", { city })).body.run;
  const [run, other] = await Promise.all([open(), open()]);
  assert.match(run, /^w_[\w-]{16}$/);
  assert.equal(other, run);
  const family = "/family/" + run, base = "/runs/" + run;
  const a = "a".repeat(32), b = "b".repeat(32);
  const request = { hospitalId: "city", units: 1, group: "B-", hours: 12, key: "c".repeat(32) };
  const { body: { id } } = await call(family + "/requests", request, a);
  assert.ok(id);
  return { call, base, family, a, b, request, id, open, run, sent, started, service,
    advance: () => { now += 86400000; } };
}

const subscription = {
  endpoint: "https://fcm.googleapis.com/fcm/send/sample",
  keys: { p256dh: createECDH("prime256v1").generateKeys("base64url"), auth: randomBytes(16).toString("base64url") },
};

test("Lambda signs and encrypts requests with a stable key and restricts browser destinations", async () => {
  const store = memoryStore();
  const sender = () => createPush(store, "https://rakt.example", async (url, request) => {
    assert.equal(url, subscription.endpoint);
    assert.equal(request.redirect, "error");
    assert.ok(!request.body.includes("secret-test-code"));
    assert.equal(Number(request.headers.TTL), 42);
    assert.match(request.headers.Authorization, /^vapid /);
    return new Response(null, { status: 201 });
  });
  const [a, b] = await Promise.all([sender().publicKey(), sender().publicKey()]);
  assert.equal(a, b);
  assert.equal(await sender().send(subscription, { code: "secret-test-code" }, 42), 201);
  for (const endpoint of ["http://fcm.googleapis.com/fcm/send/x", "https://localhost/", "https://fcm.googleapis.com.example.org/fcm/send/x", "https://evil@fcm.googleapis.com/fcm/send/x"]) {
    assert.equal(subscriptionOf({ ...subscription, endpoint }), null);
  }
});

async function registered(status, telegram = true) {
  const pushes = [];
  const env = await setup({ botUrl: "https://t.me/test", push: {
    publicKey: async () => "public", send: async (_, payload, ttl) => {
      pushes.push({ payload, ttl });
      if (status === 0) throw new Error("Timeout");
      return status;
    },
  } });
  const { call, base, service, started, id } = env;
  const { body: { code } } = await call(base + "/join", { name: "Tara", group: "B-", sex: "F", birthYear: 1995,
    km: 2, maxKm: 25, weightOk: true, consent: true });
  if (telegram) {
    const { url } = await service.connectTelegram(code);
    await service.linkChat(new URL(url).searchParams.get("start"), "12345");
  }
  const path = "/me/" + code + "/push";
  assert.equal((await call(path, { subscription, lang: "hi" })).status, 200);
  const ask = async () => {
    assert.equal(pushes.length, 0);
    assert.equal((await call("/staff" + base + "/requests/" + id + "/confirm", {}, null, "city")).status, 200);
    await service.ask(started[0]);
  };
  return { ...env, pushes, path, code, ask };
}

test("approved matches push once, never expose subscriptions and replace alerts on cancellation", async () => {
  const { ask, pushes, sent, service, started, run, id, code } = await registered(201);
  await ask();
  await service.ask(started[0]);
  const me = await service.getMe(code);
  assert.ok(!JSON.stringify(me).includes(subscription.endpoint));
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].payload.code, me.messages[0].code);
  assert.equal(pushes[0].payload.lang, "hi");
  assert.equal(pushes[0].ttl, 60);
  await service.cancelRequest(run, id);
  assert.equal(pushes[1].payload.closed, true);
  assert.deepEqual(sent, []);
});

for (const status of [404, 410, 503, 0]) test("push failure " + status + " backs up to the donor's Telegram", async () => {
  const { ask, sent, call, path } = await registered(status);
  await ask();
  assert.deepEqual(sent.map(m => m.chat), ["12345"]);
  assert.equal(Boolean((await call(path)).body.device), ![404, 410].includes(status));
});

test("device test is private, rate limited and never starts a request or uses Telegram", async () => {
  for (const status of [201, 410]) {
    const { path, call, sent, started, pushes } = await registered(status);
    const { device } = (await call(path)).body;
    assert.equal((await call(path + "/test", { device: "different" })).status, 409);
    assert.equal((await call(path + "/test", { device })).status, status === 201 ? 200 : 502);
    assert.equal((await call(path + "/test", { device })).status, status === 201 ? 429 : 409);
    assert.deepEqual(pushes.map(p => p.payload.code), ["test"]);
    assert.deepEqual([sent, started], [[], []]);
  }
});

test("push failure without Telegram keeps the private dashboard alert", async () => {
  const { ask, sent, service, code } = await registered(410, false);
  await ask();
  assert.deepEqual(sent, []);
  assert.equal((await service.getMe(code)).messages.length, 1);
});

test("only a private profile can enable alerts and opt-out restores Telegram", async () => {
  const { ask, sent, pushes, path, call } = await registered(201);
  assert.equal((await call(path.replace("/push", "x/push"), { subscription })).status, 404);
  assert.equal((await call(path, { subscription: {} })).status, 400);
  const { device } = (await call(path)).body;
  assert.equal((await call(path, { off: true, device })).status, 200);
  await ask();
  assert.deepEqual(pushes, []);
  assert.equal(sent.length, 1);
});

test("families see and cancel only their own requests, even with identical forms", async () => {
  const { call, base, family, a, b, request, id, open, run, advance } = await setup();
  const path = "/requests/" + id;
  assert.equal((await call(base + "/requests", request)).status, 403);
  assert.equal((await call(base + path)).status, 403);
  assert.equal((await call(family + path)).status, 403);
  assert.equal((await call(family + path, null, b)).status, 403);
  assert.equal((await call(family + path + "/cancel", {}, b)).status, 403);
  assert.deepEqual((await call(family, null, b)).body.requests, []);
  assert.notEqual((await call(family + "/requests", request, b)).body.id, id);
  assert.deepEqual((await call(family, null, a)).body.requests.map(r => r.id), [id]);
  assert.equal((await call(base + path + "/confirm", {}, a)).status, 401);
  assert.equal((await call("/staff" + base + path + "/confirm", {}, null, "lakeside")).status, 403);
  assert.equal((await call(family + path + "/cancel", {}, a)).status, 200);
  assert.equal((await call(family + path, null, a)).body.status, "cancelled");
  advance();
  assert.notEqual(await open(), run);
  assert.equal((await call(family, null, a)).status, 404);
});

test("hospital approval, personal donor reply, arrival, family tracking and certificate stay in sync", async () => {
  const { call, base, family, a, id, service, sent, started } = await setup();
  const staff = (path, body) => call("/staff" + base + path, body, null, "city");
  assert.deepEqual((await staff("/donors")).body.donors, []);
  const path = "/requests/" + id;
  const { code } = (await call(base + "/join", { name: "Tara", group: "B-", sex: "F", birthYear: 1995,
    km: 2, maxKm: 25, weightOk: true, consent: true })).body;
  const me = async () => (await call("/me/" + code)).body;
  assert.deepEqual((await me()).messages, []);
  assert.equal((await staff(path + "/confirm", {})).status, 200);
  await service.ask(started[0]);
  assert.deepEqual(sent, []);
  assert.deepEqual((await staff("/inbox")).body.messages, []);
  const invitation = (await me()).messages[0];
  assert.equal((await call("/alerts/" + invitation.code + "/reply", { answer: "yes" })).status, 200);
  const tracked = (await call(family + path, null, a)).body;
  assert.equal(tracked.coming[0].name, null);
  assert.equal(tracked.canManage, false);
  const donor = (await staff(path)).body.coming[0];
  assert.equal(donor.name, "Tara");
  assert.equal((await staff(path + "/arrivals", { donorId: donor.donorId, outcome: "donated" })).status, 200);
  assert.equal((await call(family + path, null, a)).body.status, "closed");
  assert.equal((await me()).history[0].code, invitation.code);
  assert.equal((await call("/alerts/" + invitation.code)).body.state, "donated");
});
