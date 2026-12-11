"use strict";

const scope = self.registration.scope;
const prefix = "endurance-2027:" + scope + ":";
const cacheName = prefix + "4.1.0";
const shell = ["index.html","app.css","app.js","cloud-config.js","sheets.js","sync.js","manifest.webmanifest","icon-192.png","icon-512.png","coaching.js","review-formats.js","coach-review.js"];
const urls = new Set(shell.map(path => new URL(path, scope).href));
const index = new URL("index.html", scope).href;

self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll([...urls].map(url => new Request(url, {cache:"reload"})))
  ));
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(prefix) && name !== cacheName)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  const clean = url.origin + url.pathname;
  const key = event.request.mode === "navigate" && (clean === scope || clean === index)
    ? index : urls.has(url.href) ? url.href : null;
  if (!key) return;
  event.respondWith(caches.open(cacheName).then(async cache =>
    (await cache.match(key)) ?? fetch(event.request)
  ));
});
