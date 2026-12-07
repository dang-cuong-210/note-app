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


// Show server-sent habit reminders even when Tanooki is not open.
self.addEventListener('push', (event) => {
  let message = {};
  try { message = event.data ? event.data.json() : {}; } catch { /* No valid payload. */ }
  const title = typeof message.title === 'string' ? message.title : 'Tanooki · Nhắc thói quen';
  const body = typeof message.body === 'string' ? message.body : 'Đến giờ check-in thói quen.';
  const safePath = typeof message.url === 'string' && message.url.startsWith('/?habitReminder=1')
    ? message.url : '/?habitReminder=1';
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: '/tanooki-icon-v2-192.png',
    badge: '/tanooki-icon-v2-192.png',
    tag: typeof message.tag === 'string' ? message.tag : 'tanooki-habit',
    data: { url: safePath },
  }));
});

// Navigate straight to the relevant Habit when a reminder is tapped.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const rawPath = event.notification.data?.url;
    const path = typeof rawPath === 'string' && rawPath.startsWith('/?habitReminder=1')
      ? rawPath : '/?habitReminder=1';
    const target = new URL(path, self.location.origin);
    if (target.origin !== self.location.origin) return;
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin !== target.origin) continue;
      const navigated = 'navigate' in client ? await client.navigate(target.href) : client;
      if (navigated && 'focus' in navigated) await navigated.focus();
      return;
    }
    await self.clients.openWindow(target.href);
  })());
});
