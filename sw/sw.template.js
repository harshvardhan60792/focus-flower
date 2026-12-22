// Focus Flower service worker (generated into dist/sw.js by vite.config.js: the two __PLACEHOLDERS__ are filled at build time).
// Goal: after the first visit the whole app (code, wasm, AI models) works with no network.
//   - app shell + hashed assets + wasm + models + icons: precached, then cache-first
//   - index.html (navigations): network-first (so a new deploy shows up), cache fallback when offline
//   - old caches are deleted when a new version activates; the new version waits until all tabs are closed
//     (no skipWaiting) so a running session never loses its lazily-loaded chunks.
const VERSION = '__VERSION__';
const CACHE = 'focus-flower-' + VERSION;
const CORE = __CORE__;        // must all succeed: the app shell
const HEAVY = __HEAVY__;      // wasm + models: cached best-effort, one by one
const scope = self.registration.scope;
const abs = (p) => new URL(p, scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(CORE.map((p) => new Request(abs(p), { cache: 'reload' })));
    // Heavy files: a failure must not block installing the app shell (they are also cached on first use below).
    for (const p of HEAVY) { try { await cache.add(new Request(abs(p), { cache: 'reload' })); } catch { /* cached lazily later */ } }
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('focus-flower-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => { if (e.data === 'skipWaiting') self.skipWaiting(); });

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;               // never touch third-party requests
  if (url.pathname.includes('/music/tracks/')) return;           // music streams straight through; "save for offline" is the page's own cache
  if (req.mode === 'navigate') { event.respondWith(networkFirstShell(req)); return; }
  event.respondWith(cacheFirst(req));
});

async function networkFirstShell(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(abs('index.html'), res.clone());
    return res;
  } catch {
    return (await cache.match(abs('index.html'))) || (await cache.match(abs('./'))) || Response.error();
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  // Cache successful same-origin files we did not know about (e.g. a wasm variant picked at runtime).
  if (res.ok && res.status === 200 && !(res.headers.get('content-type') || '').includes('text/html')) cache.put(req, res.clone());
  return res;
}
