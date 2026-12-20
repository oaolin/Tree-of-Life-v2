/* 人生樹 v3 — 離線快取
   策略：安裝時預先快取核心檔案；請求時先回快取、背景更新（stale-while-revalidate）。 */

const CACHE = 'life-tree-v3.1.18';
const CORE = [
  './',
  './index.html',
  './css/styles.css',
  './js/store.js',
  './js/sync.js',
  './js/analysis.js',
  './js/beauty.js',
  './js/tree.js',
  './js/events.js',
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

self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch (_) {}
  const title = payload.title || '人生樹活動提醒';
  const options = {
    body: payload.body || '你有一項活動提醒。',
    icon: payload.icon || './assets/icon-192.png',
    badge: payload.badge || './assets/icon-192.png',
    tag: payload.tag || 'life-tree-event',
    data: payload.data || { url: './' },
    renotify: false,
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = event.notification.data && event.notification.data.url;
  const fallback = new URL('./', self.registration.scope).href;
  let url = fallback;
  try {
    const candidate = new URL(target || fallback, self.registration.scope);
    if (candidate.origin === self.location.origin && candidate.pathname.startsWith(new URL(self.registration.scope).pathname)) url = candidate.href;
  } catch (_) {}
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
    const existing = windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (existing) return existing.navigate(url).then(() => existing.focus());
    return clients.openWindow(url);
  }));
});
