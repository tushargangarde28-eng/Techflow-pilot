// Minimal Service Worker enabling PWA Installability for Techflow Pilot
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  // Network-first passthrough so live POS and API responses are always fresh
  event.respondWith(fetch(event.request));
});
