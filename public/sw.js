const CACHE_NAME = 'noted-v3-push';
const ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/tanooki-icon-v2-192.png',
  '/tanooki-icon-v2-512.png',
  '/tanooki-maskable-v2-512.png',
  '/tanooki-apple-touch-icon-v2.png',
  '/tanooki-icon-v2-32.png',
  '/tanooki-icon-v2-16.png',
];

// Install: cache core assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

// Activate: clean up old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Fetch: network-first for navigation, cache-first for static assets
self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Skip non-GET requests
  if (request.method !== 'GET') return;

  const url = new URL(request.url);  // Vite development requests must always reach the current dev server.
  const viteDevPaths = [
    "/@vite/",
    "/@react-refresh",
    "/src/",
    "/node_modules/",
  ];
  if (viteDevPaths.some((path) => url.pathname === path || url.pathname.startsWith(path))) return;



  // Skip Supabase API calls — always go to network
  if (url.hostname.includes('supabase.co')) return;

  // Navigation requests: network-first, fallback to cached index
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('/', copy));
          return response;
        })
        .catch(() => caches.match('/').then((r) => r || caches.match('/index.html')))
    );
    return;
  }

  // Static assets: cache-first
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      })
    );
  }
});


// A background push MUST show a visible notification, including on iOS PWA.
self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    let payload = {};
    try { payload = event.data ? event.data.json() : {}; } catch { /* Fall back below. */ }
    const rawPath = typeof payload.url === 'string' ? payload.url : '/';
    const target = new URL(rawPath, self.location.origin);
    // Only same-origin, app-root URLs are ever opened.
    const safePath = target.origin === self.location.origin && target.pathname === '/'
      ? target.pathname + target.search
      : '/';
    await self.registration.showNotification(
      typeof payload.title === 'string' ? payload.title : 'Tanooki · Nhắc thói quen',
      {
        body: typeof payload.body === 'string' ? payload.body : 'Đến giờ kiểm tra thói quen hôm nay.',
        icon: '/tanooki-icon-v2-192.png',
        badge: '/tanooki-icon-v2-192.png',
        tag: typeof payload.tag === 'string' ? payload.tag : 'tanooki-habit',
        data: { url: safePath },
      },
    );
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const path = event.notification.data?.url || '/';
    const url = new URL(path, self.location.origin);
    const safeUrl = url.origin === self.location.origin && url.pathname === '/'
      ? url.href : self.location.origin + '/';
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (existing) {
      if ('navigate' in existing) await existing.navigate(safeUrl);
      if ('focus' in existing) return existing.focus();
    }
    return self.clients.openWindow(safeUrl);
  })());
});
