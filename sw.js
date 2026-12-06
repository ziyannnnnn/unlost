const CACHE_NAME = 'unlost-shell-v20';
const TILES_CACHE_NAME = 'unlost-tiles-v2';

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './js/firebase-config.js',
  './js/geo.js',
  './js/store.js',
  './js/app.js',
  './icons/icon.svg'
];

const CDN_WARM_ASSETS = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/qrcode-generator@1.4.4/qrcode.js'
];

const BYPASS_HOSTS = [
  'firestore.googleapis.com',
  'firebase.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(async (cache) => {
        await cache.addAll(APP_SHELL_ASSETS);
        await Promise.allSettled(
          CDN_WARM_ASSETS.map((url) =>
            fetch(url)
              .then((res) => (res && (res.ok || res.type === 'opaque') ? cache.put(url, res) : null))
              .catch(() => null)
          )
        );
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) =>
            (key.startsWith('unlost-shell-') && key !== CACHE_NAME)
            || (key.startsWith('unlost-tiles-') && key !== TILES_CACHE_NAME)
          )
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  if (BYPASS_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith('.' + host))) {
    return;
  }

  // Cache Firebase modular CDN scripts, Leaflet unpkg assets, and map tiles
  const isFirebaseCdn = url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/');
  const isLeafletCdn = url.hostname === 'unpkg.com';
  const isMapTiles = url.hostname === 'basemaps.cartocdn.com'
    || url.hostname.endsWith('.basemaps.cartocdn.com')
    || url.hostname === 'tile.openstreetmap.org'
    || url.hostname.endsWith('.tile.openstreetmap.org');

  if (isMapTiles) {
    event.respondWith((async () => {
      const tilesCache = await caches.open(TILES_CACHE_NAME);
      let cachedTile = await tilesCache.match(request);

      if (!cachedTile && url.hostname.endsWith('.basemaps.cartocdn.com')) {
        for (const sub of ['a', 'b', 'c', 'd']) {
          const altUrl = `https://${sub}.basemaps.cartocdn.com${url.pathname}${url.search}`;
          cachedTile = await tilesCache.match(altUrl);
          if (cachedTile) break;
        }
      }
      if (cachedTile) return cachedTile;

      const runtimeCache = await caches.open(CACHE_NAME);
      const cachedRuntime = await runtimeCache.match(request);
      if (cachedRuntime) return cachedRuntime;

      try {
        const res = await fetch(request);
        if (res && (res.ok || res.type === 'opaque')) {
          runtimeCache.put(request, res.clone()).catch(() => {});
        }
        return res;
      } catch {
        return new Response('', { status: 504, statusText: 'Offline tile' });
      }
    })());
    return;
  }

  if (isFirebaseCdn || isLeafletCdn) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        const revalidate = fetch(request)
          .then((res) => {
            if (res && (res.ok || res.type === 'opaque')) cache.put(request, res.clone());
            return res;
          })
          .catch(() => cached);
        return cached || revalidate;
      })
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Navigation requests: serve cached shell for zero-signal launch, fallback to network
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match('./index.html') || await cache.match('./');
        try {
          const networkRes = await fetch(request);
          if (networkRes && networkRes.ok) {
            cache.put('./index.html', networkRes.clone());
          }
          return networkRes;
        } catch {
          if (cached) return cached;
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        }
      })
    );
    return;
  }

  // Same-origin static assets: stale-while-revalidate
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request, { ignoreSearch: true });
      const networkFetch = fetch(request)
        .then((res) => {
          if (res && res.ok) {
            cache.put(request, res.clone());
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
