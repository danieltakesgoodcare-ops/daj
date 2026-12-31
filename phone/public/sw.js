// Keeps the page itself on the phone, so DAJ opens without a connection. Your scans and recordings are in outbox.js, not here.
"use strict";
const CACHE = "daj-phone";
const FILES = ["./", "app.js", "outbox.js", "scan.js", "mic.js", "mic-worklet.js", "sha256.js", "style.css", "manifest.webmanifest", "icon.png"];
// All files or none: a page made of two versions could break.
const renew = async () => (await caches.open(CACHE)).addAll(FILES.map((f) => new Request(f, { cache: "reload" })));

self.addEventListener("install", (e) => e.waitUntil(renew().then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith(new URL("api/", self.location).pathname)) return;
  e.respondWith(caches.match(url.pathname, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
  if (e.request.mode === "navigate") e.waitUntil(renew().catch(() => {})); // the next time you open it, it's the newest
});
