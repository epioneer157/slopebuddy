const CACHE = 'slope-v5.14-alpine';
const APP_FILES = [
  './', './index.html', './app.js?v=0.5.14', './styles.css?v=0.5.14',
  './sugar-runs.js?v=0.5.14', './sugar-illustration.webp',
  './sugar-thumb.webp', './beech-thumb.webp', './hatley-thumb.webp',
  './beech-official.webp', './beech-terrain.webp', './hatley-terrain.webp',
  './manifest.json', './icon.png', './ski-hero.webp', './alpine-header.webp', './trail-terrain.webp',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(
    APP_FILES.map((path) => new Request(path, { cache: 'reload' })),
  )).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith('slope-') && key !== CACHE).map((key) => caches.delete(key)),
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const responsePromise = request.mode === "navigate" ? fetch(request, { cache: "no-cache" }) : fetch(request);
  const cacheUpdate = responsePromise.then((response) => {
    if (!response.ok && response.type !== 'opaque') return { response, update: Promise.resolve() };
    const copy = response.clone();
    const update = caches.open(CACHE).then((cache) => cache.put(request, copy));
    return { response, update };
  });
  event.waitUntil(cacheUpdate.then(({ update }) => update).catch(() => {}));
  event.respondWith(cacheUpdate.then(({ response }) => response).catch(async () => {
    const cache = await caches.open(CACHE);
    return (await cache.match(request))
      ?? (request.mode === 'navigate' ? await cache.match('./') : undefined)
      ?? Response.error();
  }));
});
