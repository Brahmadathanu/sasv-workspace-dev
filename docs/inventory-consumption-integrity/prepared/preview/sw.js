const CACHE = 'inventory-shadow-shell-v1';
const SHELL = ['/', '/app.mjs', '/contracts.mjs', '/approval-c-consumption-summary.mjs'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (SHELL.includes(url.pathname)) {
    event.respondWith(fetch(event.request).catch(() => caches.match(url.pathname)));
  } else if (url.pathname === '/fixtures') {
    // Protected data stays out of shared app-shell caches.
    event.respondWith(fetch(event.request).catch(() => new Response(null, {status: 503})));
  }
});
