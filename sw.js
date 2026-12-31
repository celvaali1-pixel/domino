const VERSION = 'domino-v2';
const CORE = [
  './', 'index.html', 'style.css', 'rules.js', 'ai.js', 'ui.js', 'app.js',
  'manifest.webmanifest', 'cairo-arabic.woff2', 'cairo-latin.woff2',
  'icon-192.png', 'icon-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(
      /* only ever touch this app's own caches: the pharmacy app lives on the same origin */
      keys.filter((k) => k.indexOf('domino-') === 0 && k !== VERSION).map((k) => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('/')) {
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put('index.html', copy)).catch(() => {});
        return res;
      }).catch(() => caches.match('index.html').then((r) => r || caches.match('./')))
    );
    return;
  }

  e.respondWith(
    caches.open(VERSION).then((c) => c.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.ok && res.type === 'basic') c.put(req, res.clone());
        return res;
      }).catch(() => hit);
    }))
  );
});
