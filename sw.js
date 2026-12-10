const CACHE_NAME = 'pathway-v2-16';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './favicon.ico',
  './favicon-32.png',
  './apple-touch-icon.png',
  './icon-192.png',
  './logo-splash.png',
  './logo-mark.png',
  './logo-cf.png',
  './logo-epfcc.png',
  './data/directory.json',
  './js/app.js',
  './js/storage.js',
  './js/ui.js',
  './js/sync.js',
  './icons/anti-trafficking.png',
  './icons/child-protection.png',
  './icons/disability_1.png',
  './icons/documentation.png',
  './icons/emergency.png',
  './icons/gbv.png',
  './icons/government.png',
  './icons/health-services.png',
  './icons/hiv-support.png',
  './icons/homeless-shelters.png',
  './icons/legal-justice.png',
  './icons/mental-health.png',
  './icons/municipal.png',
  './icons/schools.png',
  './icons/shelters.png',
  './icons/substance-abuse.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(ASSETS.map((url) => cache.add(url)))
    )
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
  if (event.request.method !== 'GET') return;
  if (new URL(event.request.url).origin !== self.location.origin) return;

  // Directory data: always try the network first so updates reach users.
  if (new URL(event.request.url).pathname.endsWith('/data/directory.json')) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => cached);
    })
  );
});
