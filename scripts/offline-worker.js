/* Generated build supplies the version and immutable list of application files. */
const CACHE = 'mes-conges-app-' + __CACHE_VERSION__;
const FILES = __PRECACHE_FILES__;
const scope = new URL(self.registration.scope);
const urls = FILES.map(file => new URL(file, scope).href);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    // Never activate an incomplete shell: a failed update leaves the old worker intact.
    try { const cache = await caches.open(CACHE); await cache.addAll(urls); }
    catch (error) { await caches.delete(CACHE); throw error; }
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // Only remove our own old application shells, never user data or other apps' caches.
    for (const key of await caches.keys()) {
      if (key.startsWith('mes-conges-app-') && key !== CACHE) await caches.delete(key);
    }
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin || url.search || url.hash) return;
  const isHome = request.mode === 'navigate' && (url.pathname === scope.pathname || url.pathname === scope.pathname + 'index.html');
  const key = isHome ? new URL('index.html', scope).href : url.href;
  if (!urls.includes(key)) return;
  event.respondWith((async () => {
    const cached = await (await caches.open(CACHE)).match(key);
    return cached || fetch(request);
  })());
});
