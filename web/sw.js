const CACHE = 'dashboard-shell-v2';
const SHELL = ['/', '/style.css', '/cloud.css', '/app.js', '/gamedetail.js', '/cloud.js', '/qr.js', '/assistant.js', '/vendor/land.js', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('dashboard-shell-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => { const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== self.location.origin || u.pathname.startsWith('/api/') || u.pathname === '/t.js' || u.pathname.startsWith('/mcp')) return; e.respondWith(fetch(e.request).catch(() => caches.match(e.request).then(r => r || (e.request.mode === 'navigate' ? caches.match('/') : Response.error())))); });
self.addEventListener('push', e => e.waitUntil(self.registration.showNotification('Dashboard alert', {body:'A sale or site outage needs your attention. Open your dashboard for details.', icon:'/icons/icon-192.png', data:{url:'/'}})));
self.addEventListener('notificationclick', e => {e.notification.close(); e.waitUntil(clients.openWindow('/'));});
