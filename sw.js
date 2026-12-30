// Keeps a copy of the app on the phone so it opens without a connection.
// To release an update, change the number in version.js.
importScripts('version.js');

const PREFIX = 'pressup-counter-';
const CACHE = PREFIX + self.APP_VERSION;
const FILES = [
  './',
  'index.html',
  'version.js',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/logic.js',
  'js/store.js',
  'js/device.js',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];
const URLS = new Set(FILES.map((f) => new URL(f, self.registration.scope).href));

// All files or nothing: if one download fails, the version he has stays in use.
// "?v=" skips any older copy GitHub's servers may still be handing out.
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const files = await Promise.all([...URLS].map(async (url) => {
      const res = await fetch(`${url}?v=${self.APP_VERSION}`, { cache: 'reload' });
      if (!res.ok) throw new Error(`${res.status} for ${url}`);
      return [url, res];
    }));
    const cache = await caches.open(CACHE);
    await Promise.all(files.map(([url, res]) => cache.put(url, res)));
  })());
});

// Removes this app's old files only. Other sites on the same github.io address
// share this storage, and history lives in IndexedDB, which is left alone.
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((n) => n.startsWith(PREFIX) && n !== CACHE)
      .map((n) => caches.delete(n)));
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'activate') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = '';
  url.hash = '';
  if (!URLS.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return (await cache.match(url.href)) || fetch(event.request);
  })());
});
