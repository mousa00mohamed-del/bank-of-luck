// بنك الحظ — سيرفس وركر: بيخزّن ملفات اللعبة عشان تشتغل من غير نت
const CACHE = 'bank-elhaz-v57';
const SHELL = [
  './', './index.html', './style.v57.css', './fonts.v57.css',
  './cards.v57.js', './board.v57.js', './engine.v57.js', './net.v57.js', './ui.v57.js',
  './manifest.json', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png',
  './icons/react-wait.webp', './icons/react-move.webp', './icons/react-donkey.webp', './icons/react-laugh.webp',
  './icons/react-tongue.webp', './icons/react-cry.webp', './icons/react-angry.webp',
  './sounds/laugh.v57.mp3', './sounds/cry.v57.mp3', './sounds/angry.v57.mp3', './sounds/donkey.v57.mp3',
  './sounds/tongue.v57.mp3', './sounds/wait.v57.mp3', './sounds/move.v57.mp3',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // صفحة اللعبة نفسها: نحاول الشبكة الأول عشان أي تحديث يوصل على طول، والكاش بس لو مفيش نت
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put('./index.html', copy)).catch(() => {});
        return res;
      }).catch(() => caches.match('./index.html'))
    );
    return;
  }
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match('./index.html')))
  );
});

// لما يدوس على إشعار «دورك»: نفتح اللعبة أو نرجّعها للمقدمة
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) { if ('focus' in c) return c.focus(); }
      return self.clients.openWindow('./');
    })
  );
});
