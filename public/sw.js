/* GutenReader service worker.
   Keeps the shell and the catalogue on the device so the installed app opens
   instantly, and caches book text the first time it is read. */

const VERSION = 'v4';
const SHELL_CACHE = `gr-shell-${VERSION}`;
const DATA_CACHE = `gr-data-${VERSION}`;

const APP_SHELL = [
  '/',
  '/index.html',
  '/catalog.html',
  '/book.html',
  '/read.html',
  '/about.html',
  '/404.html',
  '/assets/css/tailwind.css',
  '/assets/js/core.js',
  '/assets/js/theme.js',
  '/assets/js/home.js',
  '/assets/js/catalog-page.js',
  '/assets/js/book.js',
  '/assets/js/read.js',
  '/assets/js/reader-tools.js',
  '/assets/js/static.js',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/data/manifest.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      // One missing file must not abort the whole install.
      await Promise.all(
        APP_SHELL.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
        )
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith('gr-') && key !== SHELL_CACHE && key !== DATA_CACHE)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/api/book/')) {
    event.respondWith(networkFirst(request, DATA_CACHE));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(pageResponse(request));
    return;
  }

  if (url.pathname.startsWith('/data/')) {
    event.respondWith(staleWhileRevalidate(request, DATA_CACHE));
    return;
  }

  // Code and styles stay network-first so a cached module can never disagree
  // with freshly fetched HTML; the cached copy is only used offline.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(networkFirst(request, SHELL_CACHE));
    return;
  }

  if (
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname === '/favicon.svg'
  ) {
    event.respondWith(staleWhileRevalidate(request, SHELL_CACHE));
  }
});

/** Pages: fresh when online, a cached copy of that page when not. */
async function pageResponse(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch {
    const path = new URL(request.url).pathname;
    const candidates = path.endsWith('/')
      ? [path, '/index.html']
      : [path, `${path}.html`, '/index.html'];
    for (const candidate of candidates) {
      const hit = await cache.match(candidate);
      if (hit) return hit;
    }
    return new Response('Offline. Reconnect to load this page.', {
      status: 503,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }
}

/** Book text and other API responses: network first, last copy when offline. */
async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    return new Response('Offline. Reconnect to load this book for the first time.', {
      status: 503,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }
}

/** Static files and catalogue data: serve the cached copy, refresh behind it. */
async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const update = fetch(request)
    .then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);

  if (cached) {
    update.catch(() => {});
    return cached;
  }
  const fresh = await update;
  return (
    fresh ||
    new Response('Offline. This file has not been saved yet.', {
      status: 504,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    })
  );
}
