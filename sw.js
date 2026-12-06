const CACHE_NAME = 'cdha-quiz-pwa-v2';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './questions.js',
  './app.js',
  './manifest.webmanifest',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/apple-touch-icon.png',
  './assets/img/cd1_q1.jpg',
  './assets/img/cd4_q15.jpg',
  './assets/img/cd4_q16.jpg',
  './assets/img/cd4_q17.jpg',
  './assets/img/cd4_q18.jpg',
  './assets/img/cd4_q23.jpg',
  './assets/img/cd4_q24.jpg',
  './assets/img/cd4_q25.jpg',
  './assets/img/cd4_q26.jpg',
  './assets/img/cd4_q27.jpg',
  './assets/img/cd4_q28.jpg',
  './assets/img/cd4_q29.jpg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((resp) => {
        if (!resp || resp.status !== 200 || resp.type !== 'basic') return resp;
        const clone = resp.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        return resp;
      }).catch(() => caches.match('./index.html'));
    })
  );
});
