/*
 * HomeOps service worker: lets the app open with no server running.
 * Network first (the local server answers instantly, so edits show up right
 * away); the saved copy is used only when the server can't be reached.
 * Only this app's own files are cached. Data lives in IndexedDB, not here,
 * and other sites (the Gemini receipt scan) always go straight to the network,
 * as do the /api/ calls that read and save records on the PC (sync).
 */
const CACHE = "homeops-shell-v3";
const SHELL = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "assets/css/app.css",
  "assets/vendor/evil-charts.js",
  "assets/js/icons.js",
  "assets/js/local-db.js",
  "assets/js/core.js",
  "assets/js/charts.js",
  "assets/js/views.js",
  "assets/js/records.js",
  "assets/js/forms.js",
  "assets/js/scan.js",
  "assets/js/search-boot.js",
  "assets/js/ui.js",
  "assets/fonts/bricolage-grotesque-latin-wght-normal.woff2",
  "assets/fonts/bricolage-grotesque-latin-ext-wght-normal.woff2",
  "assets/fonts/plus-jakarta-sans-latin-wght-normal.woff2",
  "assets/fonts/plus-jakarta-sans-latin-ext-wght-normal.woff2",
  "assets/img/logo.svg",
  "assets/img/icon-192.png",
  "assets/img/icon-512.png",
  "assets/img/icon-maskable-512.png",
  "assets/img/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  // One missing file must not stop the install, so each is added on its own
  event.waitUntil(
    caches.open(CACHE).then((cache) => Promise.all(SHELL.map((url) => cache.add(url).catch(() => {})))).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("homeops-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Records on the PC (sync): always live, never cached
  if (url.pathname.startsWith("/api/")) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(req, { ignoreSearch: true });
        if (cached) return cached;
        // Opening the app (any page address) offline: show the app itself
        if (req.mode === "navigate") return (await caches.match("index.html")) || Response.error();
        return Response.error();
      })
  );
});
