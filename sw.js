// Mantenha VERSION alinhada com a versão do README e do backup (0.18 -> pfm-0.18) para o cache atualizar.
const VERSION = 'pfm-0.18';
const APP_SHELL = [
  './', './index.html', './manifest.webmanifest',
  './css/app.css',
  './js/app.js', './js/detect.js', './js/normalize.js', './js/categories.js', './js/db.js', './js/brands.js', './js/parsers/itau.js', './js/parsers/bb.js', './js/parsers/caixa.js', './js/parsers/inter.js', './js/parsers/santander.js', './js/overrides.js', './js/version.js', './data/defaults.json', './js/report.js',
  './js/parsers/index.js', './js/pdf.js', './js/parsers/nubank.js', './js/parsers/c6.js', './js/parsers/bradesco.js',
  './js/parsers/recargapay.js', './js/parsers/mercadopago.js',
  './fonts/poppins-bold-latin.woff', './icons/icon-192.png', './icons/icon-512.png', './icons/icon.svg',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(APP_SHELL.map(u => new Request(u, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
  );
  self.clients.claim();
});

// Stale-while-revalidate: responde do cache na hora e atualiza por trás.
// Os dados do usuário ficam no IndexedDB e nunca passam pelo service worker.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.open(VERSION).then(async cache => {
      const cached = await cache.match(e.request);
      // Sem passar pelo cache HTTP do navegador (o GitHub Pages guarda ~10 min): evita misturar arquivos de versões diferentes
      const fresh = new URL(e.request.url).origin === self.location.origin ? new Request(e.request.url, { cache: 'no-cache' }) : e.request;
      const network = fetch(fresh).then(res => {
        if (res.ok || res.type === 'opaque') cache.put(e.request, res.clone());
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
