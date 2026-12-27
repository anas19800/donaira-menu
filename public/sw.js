self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch { /* تنبيه بلا بيانات */ }
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || 'طلبك جاهز 🚀', {
      body: d.body || 'تفضل عند الكاونتر في دونيرا', icon: 'icon-512.png', dir: 'rtl', lang: 'ar',
      tag: 'donaira-order', requireInteraction: !d.quiet, ...(d.quiet ? { silent: true } : { renotify: true, vibrate: [500, 200, 500, 200, 900] }), data: { url: d.url },
    }),
    d.device && d.ring ? fetch('api/ack', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ device: d.device, ring: d.ring }) }).catch(() => {}) : null,
  ]));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => {
    const c = l.find((w) => w.url.startsWith(self.registration.scope) && !w.url.includes('/staff'));
    return c ? c.focus() : self.clients.openWindow(url);
  }));
});
