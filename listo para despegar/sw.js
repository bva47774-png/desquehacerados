/* Desquehacerados Service Worker - PWA + Offline + Push */
const CACHE_NAME = 'desquehacerados-v3';
const TILE_CACHE_NAME = 'desquehacerados-tiles-v1';
const CACHE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './supabase-config.js',
  './js/app.js',
  './js/state.js',
  './js/gemini.js',
  './js/supabase.js',
  './js/utils.js',
  './js/auth.js',
  './js/map.js',
  './js/posts.js',
  './js/chat.js',
  './js/profile.js'
];

// Instalación: cachear assets
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(CACHE_ASSETS).catch(() => {});
    }).then(() => self.skipWaiting())
  );
});

// Activación: limpiar caches antiguos
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== TILE_CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Fetch: network-first, fallback a cache; cachear respuestas exitosas para offline
self.addEventListener('fetch', (e) => {
  if (e.request.url.startsWith('chrome-extension') || e.request.url.includes('__webpack')) return;
  const isTile = e.request.url.includes('basemaps.cartocdn.com');
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok && res.type === 'basic') {
          const clone = res.clone();
          const cacheName = isTile ? TILE_CACHE_NAME : (e.request.url.startsWith(self.location.origin) ? CACHE_NAME : null);
          if (cacheName) caches.open(cacheName).then((c) => c.put(e.request, clone));
        }
        return res;
      })
      .catch(() =>
        caches.match(e.request).then((r) => {
          if (r) return r;
          if (isTile) return caches.open(TILE_CACHE_NAME).then((c) => c.match(e.request));
          if (e.request.destination === 'document') return caches.match('./index.html');
          return null;
        })
      )
  );
});

// Push: mostrar notificación (compatible con Edge Function send-push-notification)
self.addEventListener('push', (e) => {
  let data = {};
  try {
    if (e.data) data = e.data.json();
  } catch (_) {
    data = { title: 'Desquehacerados', body: e.data && e.data.text ? e.data.text() : '' };
  }
  const title = data.title || 'Desquehacerados';
  const opts = {
    body: data.body || '',
    data: data.data || {},
    icon: data.icon || './icons/icon-192.svg',
    badge: data.badge || './icons/icon-192.svg',
    tag: data.tag || 'push'
  };
  if (data.url) opts.data.url = data.url;
  if (!opts.data.url) opts.data.url = '/';
  e.waitUntil(self.registration.showNotification(title, opts));
});

// Click en notificación
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = e.notification.data?.url || '/';
  e.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if (client.url.includes(self.location.origin) && 'focus' in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});
