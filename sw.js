// Офлайн-режим: храним файлы приложения в кэше телефона.
const CACHE = 'svet-i-set-v16';
const FILES = [
  './', 'index.html', 'css/app.css', 'manifest.webmanifest',
  'js/app.js', 'js/util.js', 'js/chart.js', 'js/net.js', 'js/power.js',
  'js/schedule.js', 'js/game.js', 'js/game-data.js', 'js/pc.js', 'js/home.js', 'js/diag.js', 'js/hours.js', 'js/lan.js', 'js/official.js', 'js/ip.js', 'js/layout.js', 'js/motion.js', 'js/icons.js', 'js/i18n.js', 'js/lang-en.js', 'js/lang-uk.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/badge-96.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // проверки интернета и тест скорости идут мимо кэша
  if (url.origin !== location.origin || e.request.method !== 'GET') return;
  // ответы локального сервера на компьютере всегда живые
  if (url.pathname.includes('/api/') || url.pathname.endsWith('version.json')) return;
  // Сразу отдаём из кэша (быстрый запуск), а свежую версию тихо подгружаем на следующий раз.
  // Когда выходит обновление, приложение само чистит кэш и перезагружается.
  e.respondWith(caches.open(CACHE).then(async cache => {
    const cached = await cache.match(e.request, { ignoreSearch: true });
    const fresh = fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' })
      .then(res => { if (res.ok) cache.put(e.request, res.clone()); return res; })
      .catch(() => cached || caches.match('index.html'));
    if (cached) { e.waitUntil(fresh.catch(() => {})); return cached; }
    return fresh;
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const c of list) if ('focus' in c) return c.focus();
      return self.clients.openWindow('./');
    }),
  );
});
