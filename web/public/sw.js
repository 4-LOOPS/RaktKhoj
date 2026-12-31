// Keeps the website's own files, so it opens on a weak or dropped connection after one visit.
// It never keeps answers from the server: those can hold names and health details.
const CACHE = "rakt-radar-v2";
const SHELL = ["/", "/drop.svg", "/manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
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
