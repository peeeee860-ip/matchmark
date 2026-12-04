const CACHE = 'matchmark-v1.4.0';
const FILES = ['./', './index.html', './styles.css?v=1.4.0', './app.js?v=1.4.0', './core.js?v=1.4.0', './icon.svg', './manifest.webmanifest'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('matchmark-') && k !== CACHE).map(k => caches.delete(k)))));
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  const url = new URL(event.request.url);
  if (!url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).then(response => {
      if (!response.ok) throw new Error('Page unavailable');
      return response;
    }).catch(() => caches.match('./index.html', {cacheName: CACHE})));
    return;
  }
  event.respondWith(caches.match(event.request, {cacheName: CACHE}).then(cached => cached || fetch(event.request)));
});
