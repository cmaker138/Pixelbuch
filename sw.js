// Service Worker: macht die App offline nutzbar.
// Strategie: sofort aus dem Speicher antworten, im Hintergrund die neueste Fassung holen
// (nach einem Update ist die neue Version beim nächsten Start da).
const CACHE = 'pixelbuch-v1';
const FILES = [
  './', 'index.html', 'style.css', 'manifest.json',
  'js/app.js', 'js/palette.js', 'js/pixelate.js', 'js/grid-view.js', 'js/library.js', 'js/search.js',
  'data/emoji-de.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(async cache => {
      const cached = await cache.match(req, { ignoreSearch: true });
      const network = fetch(req).then(res => {
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
