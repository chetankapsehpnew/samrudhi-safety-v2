/* ══════════════════════════════════════════
   SAMRUDHI HIGHWAY SAFETY — sw.js
   Service Worker: PWA, Offline Cache,
   Background Sync, Push Notifications
══════════════════════════════════════════ */

const CACHE_NAME = 'samrudhi-safety-v3';
const OFFLINE_URL = 'index.html';

/* Files to cache for offline use */
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
  'https://fonts.googleapis.com/css2?family=Rajdhani:wght@400;500;600;700&family=Barlow:wght@300;400;500;600&family=Barlow+Condensed:wght@400;600;700&display=swap',
];

/* ─── INSTALL ─── */
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      console.log('[SW] Pre-caching assets');
      return cache.addAll(PRECACHE_ASSETS.map(url => new Request(url, { mode: 'no-cors' })));
    }).then(() => self.skipWaiting())
  );
});

/* ─── ACTIVATE ─── */
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(cacheNames =>
      Promise.all(
        cacheNames
          .filter(name => name !== CACHE_NAME)
          .map(name => caches.delete(name))
      )
    ).then(() => self.clients.claim())
  );
});

/* ─── FETCH — Stale-while-revalidate ─── */
self.addEventListener('fetch', event => {
  const { request } = event;

  /* Skip non-GET and chrome-extension */
  if (request.method !== 'GET') return;
  if (request.url.startsWith('chrome-extension')) return;

  /* Weather API — network first, cache fallback */
  if (request.url.includes('open-meteo.com')) {
    event.respondWith(
      fetch(request)
        .then(res => {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(request, clone));
          return res;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  /* App shell — cache first, network fallback */
  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) {
        /* Revalidate in background */
        fetch(request).then(res => {
          if (res && res.status === 200) {
            caches.open(CACHE_NAME).then(c => c.put(request, res));
          }
        }).catch(() => {});
        return cached;
      }
      /* Not in cache — fetch and cache */
      return fetch(request).then(res => {
        if (!res || res.status !== 200 || res.type === 'opaque') return res;
        const clone = res.clone();
        caches.open(CACHE_NAME).then(c => c.put(request, clone));
        return res;
      }).catch(() => caches.match(OFFLINE_URL));
    })
  );
});

/* ─── PUSH NOTIFICATIONS ─── */
self.addEventListener('push', event => {
  const data = event.data ? event.data.json() : {};
  const title = data.title || '🛣️ Samrudhi Safety Alert';
  const body  = data.body  || 'New highway alert on your route';
  const icon  = data.icon  || './icons/icon-192.png';

  event.waitUntil(
    self.registration.showNotification(title, {
      body, icon,
      badge: icon,
      tag: 'highway-alert',
      vibrate: [200, 100, 200],
      data: data.url || '/',
      actions: [
        { action: 'view',   title: '👀 View Alert' },
        { action: 'dismiss',title: '✕ Dismiss' }
      ]
    })
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  if (event.action === 'view' || !event.action) {
    event.waitUntil(
      clients.openWindow(event.notification.data || '/')
    );
  }
});

/* ─── BACKGROUND SYNC ─── */
self.addEventListener('sync', event => {
  if (event.tag === 'submit-report') {
    event.waitUntil(syncReports());
  }
});

async function syncReports() {
  try {
    const db = await getDB();
    const reports = await db.getAll('pending-reports');
    for (const report of reports) {
      /* In production: POST to your API */
      console.log('[SW] Syncing report:', report);
      await db.delete('pending-reports', report.id);
    }
  } catch (err) {
    console.log('[SW] Sync failed:', err);
  }
}
