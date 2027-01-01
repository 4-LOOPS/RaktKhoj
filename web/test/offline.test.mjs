// Weak connections: the kept copy holds only the website's own files, never answers from the server.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";

function worker() {
  const handlers = {};
  const kept = [];
  const fetched = [];
  const self = {
    location: new URL("https://rakt.example/sw.js"),
    addEventListener: (name, f) => { handlers[name] = f; },
    skipWaiting: async () => {}, clients: { claim: async () => {} },
  };
  const caches = {
    open: async () => ({ put: async (key) => void kept.push(typeof key === "string" ? key : new URL(key.url).pathname), addAll: async () => {} }),
    match: async () => undefined, keys: async () => [], delete: async () => true,
  };
  const fetch = async (request) => { fetched.push(request.url); return new Response("{}", { status: 200 }); };
  runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), { self, caches, fetch, URL, Promise, Response });
  /** Sends one request through the worker; says whether it answered, and what it kept. */
  const send = async (url, { method = "GET", mode = "cors" } = {}) => {
    let answer = null;
    handlers.fetch({ request: { url, method, mode }, respondWith: (p) => { answer = p; } });
    if (answer) await answer;
    await new Promise((r) => setTimeout(r, 0));
    return { handled: Boolean(answer), kept: [...kept] };
  };
  return { send, kept, handlers, self };
}

test("push shows a private sample alert, replaces it on closure and opens only local reply links", async () => {
  const { handlers, self } = worker();
  const code = "w_abcdefghijklmnop~1234abcd~j1234abcd~abcdefghijkl";
  const shown = [], opened = [];
  self.registration = { showNotification: async (title, options) => shown.push({ title, ...options }) };
  self.clients.openWindow = async url => opened.push(url);
  const push = data => handlers.push({ data: { json: () => data }, waitUntil() {} });
  const until = Date.now() + 60000;
  push({ code, until: 1 });
  push({ code: "https://example.com", until });
  push({ code, until, lang: "en" });
  push({ code, until, lang: "hi", closed: true });
  assert.equal(shown.length, 2);
  assert.equal(shown[0].tag, shown[1].tag);
  assert.match(shown[0].body, /sample request/);
  assert.match(shown[1].body, /बंद/);
  const click = data => handlers.notificationclick({ notification: { data, close() {} }, waitUntil() {} });
  click({ code: "//other.example" });
  click(shown[0].data);
  click(shown[1].data);
  assert.deepEqual(opened, ["https://rakt.example/#/a/" + code + "/chat", "https://rakt.example/#/a/" + code]);
});

test("a private test confirms display to the open browser without exposing a donor link", async () => {
  const { handlers, self } = worker();
  const seen = [];
  self.registration = { showNotification: async (_, options) => seen.push(options.data.code) };
  self.clients.matchAll = async () => [{ postMessage: msg => seen.push(msg) }];
  let done;
  handlers.push({ data: { json: () => ({ code: "test", until: Date.now() + 60000 }) }, waitUntil(p) { done = p; } });
  await done;
  assert.deepEqual(seen, ["test", "rakt-test-shown"]);
});

test("answers from the server pass straight through and are never kept", async () => {
  const w = worker();
  for (const url of [
    "https://b5dobqn4cc.execute-api.ap-southeast-2.amazonaws.com/alerts/abc", // the live backend
    "https://rakt.example/api/runs/x/requests/y", // the local stand-in
    "https://example.amazoncognito.com/oauth2/token",
  ]) assert.equal((await w.send(url)).handled, false, url);
  assert.equal((await w.send("https://rakt.example/assets/index.js", { method: "POST" })).handled, false);
  assert.deepEqual(w.kept, []);
});

test("the website's own files are kept, so it opens without a network", async () => {
  const w = worker();
  assert.equal((await w.send("https://rakt.example/assets/index-abc.js")).handled, true);
  assert.equal((await w.send("https://rakt.example/#/d/run", { mode: "navigate" })).handled, true);
  assert.deepEqual(w.kept, ["/assets/index-abc.js", "/"]);
});

test("the no-connection words exist in both languages", async () => {
  const { START } = await import("../src/start-text.ts");
  assert.match(START.en.offline("7:15 pm"), /No connection\. .*7:15 pm.*Nothing is sent/);
  assert.match(START.en.offline(null), /last visit/);
  assert.match(START.hi.offline("7:15"), /[\u0900-\u097F]/);
  const api = readFileSync(new URL("../src/api.ts", import.meta.url), "utf8");
  // A form is checked before sending and never put in a queue for later.
  assert.match(api, /navigator\.onLine === false\) throw/);
  assert.doesNotMatch(api, /\b(background ?sync|queue|indexedDB)\b/i);
});
