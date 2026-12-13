/* Rung service worker: play offline after the first visit. */
const CACHE = 'rung-v2';
const PRECACHE = ['./', './index.html', './manifest.webmanifest'];

async function precache() {
  const cache = await caches.open(CACHE);
  await cache.addAll(PRECACHE);
  try {
    const response = await fetch('./index.html', { cache: 'reload' });
    const html = await response.clone().text();
    await cache.put('./index.html', response);
    const urls = [...html.matchAll(/(?:href|src)="([^"]+)"/g)]
      .map((match) => match[1])
      .filter((url) => !url.startsWith('http') && !url.startsWith('data:') && !url.startsWith('#'))
      .map((url) => new URL(url, self.location.href).href);
    await cache.addAll([...new Set(urls)]);
  } catch {
    /* the shell is cached; assets will be cached as they are fetched */
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

function put(request, response) {
  if (!response || response.status !== 200 || response.type === 'opaque') return response;
  const copy = response.clone();
  caches.open(CACHE).then((cache) => cache.put(request, copy));
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => put(request, response))
        .catch(() => caches.match(request).then((hit) => hit || caches.match('./index.html'))),
    );
    return;
  }

  event.respondWith(
    caches
      .match(request)
      .then((hit) => hit || fetch(request).then((response) => put(request, response))),
  );
});
