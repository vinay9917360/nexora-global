const CACHE_NAME = 'nexora-pwa-v7';
const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './firebase-config.js',
  './firebase-cloud.js',
  './data.js',
  './store.js',
  './app.js',
  './manifest.json',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/images/hero-cinema.jpg',
  './assets/images/live-sports.jpg',
  './assets/images/kids-toon.jpg',
  './assets/images/live-concert.jpg',
  './assets/images/series-thriller.jpg',
  './assets/images/creator-doc.jpg',
  './assets/images/comedy-stage.jpg',
  './assets/images/reel-neon.jpg',
  './assets/images/reel-sky.jpg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/socket.io/') ||
    request.headers.get('range') ||
    /\.(mp4|webm|mov|mkv)$/i.test(url.pathname)
  ) {
    return;
  }
  // Network-first for HTML so updates propagate immediately; cache-first for static assets
  if (request.headers.get('accept')?.includes('text/html')) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(request, clone));
          return res;
        })
        .catch(() => caches.match(request).then((m) => m || caches.match('./index.html')))
    );
    return;
  }
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((res) => {
        if (res.ok && url.origin === self.location.origin && !url.pathname.endsWith('.mp4')) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(request, clone));
        }
        return res;
      });
    })
  );
});
