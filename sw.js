// Network-first service worker: always fetches the latest version when online
// (bypassing the browser's HTTP cache, GitHub Pages sets max-age=600), and
// falls back to the cached copy so the game also works offline.
// No need to bump this on every change; it only names the offline copy.
const CACHE = 'blockfall-v5';
const ASSETS = [
  './', 'index.html', 'style.css', 'game.js', 'manifest.webmanifest',
  'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    // 'no-cache' = always ask the server; unchanged files come back as a tiny 304
    fetch(e.request, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          // Store without the ?v= cache-bust part, so there's one copy per file
          const key = new URL(e.request.url);
          key.search = '';
          caches.open(CACHE).then((c) => c.put(key.href, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
