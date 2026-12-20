const CACHE = 'slope-plus-preview-v11';
const MAP_CACHE = 'slope-resort-maps-v1';
const RESORT_MAPS = new Set([
  'sugar-illustration.webp', 'beech-official.webp', 'beech-terrain.webp', 'hatley-terrain.webp',
]);
const APP_FILES = [
  './', './index.html', './app.js?v=0.9.7-alpine-badges', './styles.css?v=0.9.7-alpine-badges', './plus-experience.js?v=11', './achievement-badges.webp', './achievement-badges-a.webp', './achievement-badges-b.webp', './achievement-badges-c.webp',
  './sugar-runs.js?v=0.5.19', './resort-location.js?v=0.5.19',
  './buddies.js?v=0.5.19',
  './sugar-thumb.webp', './beech-thumb.webp', './hatley-thumb.webp',
  './manifest.json', './icon.png', './ski-hero.webp', './gauge-skier.webp', './alpine-header.webp', './trail-terrain.webp',
];

function isResortMap(request) {
  const url=new URL(request.url);
  return (url.origin===self.location.origin&&RESORT_MAPS.has(url.pathname.split('/').pop()))
    || (url.hostname==='skisugar.com'&&url.pathname.endsWith('/WinterTrailmap2024-v4.jpg'))
    || (url.hostname==='hatleypointe.com'&&url.pathname.endsWith('/Hatley-Pointe-Trail-Map-25-26-Season.png'))
    || url.hostname==='a.tile.opentopomap.org';
}

async function keepExistingMaps() {
  const maps=await caches.open(MAP_CACHE);
  const oldCaches=(await caches.keys()).filter(key=>key.startsWith('slope-')&&key!==CACHE&&key!==MAP_CACHE);
  for(const key of oldCaches){
    const old=await caches.open(key);
    for(const request of await old.keys()){
      if(isResortMap(request)&&!await maps.match(request)){
        const response=await old.match(request);
        if(response)await maps.put(request,response).catch(()=>{});
      }
    }
    await caches.delete(key);
  }
}

async function loadResortMap(request) {
  const cache=await caches.open(MAP_CACHE).catch(()=>null);
  const saved=await cache?.match(request).catch(()=>null);
  if(saved)return saved;
  const response=await fetch(request);
  if(cache&&(response.ok||response.type==='opaque')){
    await cache.put(request,response.clone()).catch(()=>{});
  }
  return response;
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(
    APP_FILES.map((path) => new Request(path, { cache: 'reload' })),
  )).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(keepExistingMaps().catch(()=>{}).then(()=>self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if(isResortMap(request)){
    event.respondWith(loadResortMap(request));
    return;
  }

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
