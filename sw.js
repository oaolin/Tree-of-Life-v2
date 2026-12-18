/* 人生樹 v3 — 離線快取
   策略：安裝時預先快取核心檔案；請求時先回快取、背景更新（stale-while-revalidate）。 */

const CACHE = 'life-tree-v3.1.13';
const CORE = [
  './',
  './index.html',
  './css/styles.css',
  './js/store.js',
  './js/sync.js',
  './js/analysis.js',
  './js/beauty.js',
  './js/tree.js',
  './js/app.js',
  './config.js',
  './manifest.webmanifest',
  './assets/icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(CORE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request).then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
