/* Isolated by deployment path: do not remove another app's GitHub Pages cache. */
'use strict';
const ROOT = new URL('./', self.registration.scope);
const PREFIX = 'hod27:' + ROOT.pathname + ':';
const CACHE = PREFIX + '2027-01-motion-r1';
const SHELL = ['index.html', 'style.css', 'app.js', 'motion.css', 'motion.js', 'motion-watch.webp', 'motion-car.webp', 'motion-city.webp', 'motion-ocean.webp', 'motion-keys.webp', 'plan-data.js', 'manifest.webmanifest', 'headline.woff2', 'city.webp', 'OFL-Oswald.txt', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png'].map(x => new URL(x, ROOT).href);
const INDEX = SHELL[0];
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // reload avoids a stale HTTP cache when an update is installed.
    await cache.addAll(SHELL.map(url => new Request(url, {cache:'reload'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(x => x.startsWith(PREFIX) && x !== CACHE).map(x => caches.delete(x)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== ROOT.origin || !url.pathname.startsWith(ROOT.pathname)) return;
  const navigation = req.mode === 'navigate' && (url.pathname === ROOT.pathname || url.pathname === new URL(INDEX).pathname);
  // Do not capture or store unrelated files, API calls, or user-generated documents.
  const canonical = navigation ? INDEX : new URL(url.pathname, ROOT.origin).href;
  if (!SHELL.includes(canonical)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // Online gets the deployed revision, even if just app.js or data changed.
    try {
      const fresh = await fetch(new Request(req, {cache:'no-cache'}));
      if (fresh.ok && !fresh.redirected) {
        try {await cache.put(canonical, fresh.clone());} catch (_) { /* quota/full storage */ }
        return fresh;
      }
      return (await cache.match(canonical)) || fresh;
    } catch (_) {
      return (await cache.match(canonical)) || Response.error();
    }
  })());
});
