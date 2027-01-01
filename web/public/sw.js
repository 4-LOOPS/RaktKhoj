// Keeps the website's own files, so it opens on a weak or dropped connection after one visit.
// It never keeps answers from the server: those can hold names and health details.
const CACHE = "rakt-radar-v4";
const SHELL = ["/", "/drop.svg", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", /* build-assets */];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("rakt-radar-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// The encrypted payload carries only a private reply code. Never accept an arbitrary click URL.
const validCode = code => typeof code === "string" && /^w_[\w-]{16}~[a-zA-Z0-9]{8}~j[a-zA-Z0-9]{8}~[\w-]{12}$/.test(code);
self.addEventListener("push", event => {
  let data;
  try { data = event.data?.json(); } catch { return; }
  if (data?.code === "test" && Number.isFinite(data.until) && data.until > Date.now()) {
    event.waitUntil(self.registration.showNotification("Rakt Radar", {
      body: data.lang === "hi" ? "टेस्ट सफल। इस डिवाइस पर अलर्ट मिल रहे हैं।" : "Test successful. This device can receive donor alerts.",
      tag: "rakt-test", icon: "/icon-192.png", data: { code: "test" },
    }).then(async () => {
      for (const client of await self.clients.matchAll({ type: "window" })) client.postMessage("rakt-test-shown");
    }));
    return;
  }
  // Live mode: a confirmed request near a signed-in donor. The payload carries only the request id.
  const liveId = typeof data?.code === "string" && /^live~([2-9A-Z]{8})$/.exec(data.code)?.[1];
  if (typeof data?.code === "string" && data.code.startsWith("live-test~") && data.until > Date.now()) {
    event.waitUntil(self.registration.showNotification("Rakt Radar", {
      body: "Test successful. This device can receive blood requests.", tag: "rakt-live-test", icon: "/icon-192.png", data: { live: "test" },
    }));
    return;
  }
  if (liveId && Number.isFinite(data.until) && data.until > Date.now()) {
    event.waitUntil(self.registration.showNotification(data.closed ? "Request closed" : "Blood donation request nearby", {
      body: data.closed ? "This request no longer needs donors. Thank you." : "A verified hospital nearby needs a volunteer donor. Tap to check the request and respond.",
      icon: "/icon-192.png", tag: `rakt-live-${liveId}`, requireInteraction: !data.closed, data: { live: liveId },
    }));
    return;
  }
  if (!validCode(data?.code) || !Number.isFinite(data.until) || data.until <= Date.now()) return;
  const hi = data.lang === "hi";
  const body = data.closed
    ? (hi ? "सैंपल अनुरोध बंद हो गया है। यात्रा न करें।" : "Sample request closed. Do not travel.")
    : (hi ? "नया सैंपल अनुरोध। जवाब देने के लिए खोलें। यात्रा न करें।" : "New sample request. Tap to respond. Do not travel.");
  event.waitUntil(self.registration.showNotification("Rakt Radar", {
    body, icon: "/icon-192.png", tag: data.code.split("~").slice(0, 3).join("~"),
    data: { code: data.code, closed: data.closed === true },
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const live = event.notification.data?.live;
  if (live) {
    const path = live === "test" ? "/#/donor" : "/#/donor/request/" + (/^[2-9A-Z]{8}$/.test(live) ? live : "");
    event.waitUntil(self.clients.openWindow(self.location.origin + path));
    return;
  }
  const code = event.notification.data?.code;
  if (code === "test") {
    event.waitUntil(self.clients.matchAll({ type: "window" }).then(clients =>
      clients.length ? clients[0].focus() : self.clients.openWindow(self.location.origin + "/#/choose/donor")));
    return;
  }
  if (validCode(code)) {
    const path = "/#/a/" + code + (event.notification.data.closed ? "" : "/chat");
    event.waitUntil(self.clients.openWindow(self.location.origin + path));
  }
});

// The copy must be made at once: by the time the cache opens, the page may have read the original.
const keep = (key, copy) => caches.open(CACHE).then((c) => c.put(key, copy)).catch(() => {});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // Only this website's own files. The backend lives on another address, and /api is the local stand-in for it.
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api")) return;

  if (request.mode === "navigate") {
    // The page itself: the newest when online, the kept copy when not.
    event.respondWith(fetch(request).then((res) => {
      if (res.ok) keep("/", res.clone());
      return res;
    }).catch(() => caches.match("/")));
    return;
  }
  if (url.pathname.startsWith("/assets/") || SHELL.includes(url.pathname) || /\.(jpg|png|svg|woff2)$/.test(url.pathname)) {
    // These get a new name whenever they change, so a kept copy is always right.
    event.respondWith(caches.match(request).then((kept) => kept ?? fetch(request).then((res) => {
      if (res.ok) keep(request, res.clone());
      return res;
    })));
  }
});
