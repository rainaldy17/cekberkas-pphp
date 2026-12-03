/* CekBerkas PPHP — service worker: aplikasi tetap jalan tanpa internet */
const VERSION = 'cekberkas-v3';
const CORE = [
  './', 'index.html', 'css/style.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/util.js', 'js/extract.js', 'js/model.js', 'js/rules.js', 'js/report.js', 'js/app.js',
  'vendor/jszip.min.js', 'vendor/pdf.min.js', 'vendor/pdf.worker.min.js', 'vendor/tess/tesseract.min.js', 'vendor/tess/worker.min.js',
];
// File OCR besar (± 10 MB) disimpan saat pertama kali dipakai
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  const isCode = /\.(html|js|css|webmanifest)$|\/$/.test(new URL(req.url).pathname) && !/\/vendor\//.test(req.url);
  if (isCode) {
    // kode aplikasi: ambil versi terbaru bila online, cadangan dari cache bila offline
    e.respondWith(fetch(req).then(res => { const cp = res.clone(); caches.open(VERSION).then(c => c.put(req, cp)); return res; }).catch(() => caches.match(req, { ignoreSearch: true })));
  } else {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok) { const cp = res.clone(); caches.open(VERSION).then(c => c.put(req, cp)); }
      return res;
    })));
  }
});
