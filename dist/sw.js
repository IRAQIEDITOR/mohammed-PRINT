// يشغّل الموقع بدون إنترنت. / Offline support. Only the site's own files are cached:
// never photos, OCR results or exports (they are data:/blob: URLs and never reach here).
//
// SHELL  small files that change with each release: network first, cache when offline.
// ENGINE large libraries and models: cache first. Change the ENGINE key if you replace one of them.
const ENGINE = 'mohammed-engine-v6-identical-1';
const SHELL = 'mohammed-shell-v9';
const SHELL_FILES = [
  './',
  'styles.css',
  'app.js',
  'vision.js',
  'edges.js',
  'enhance.js',
  'ocr.js',
  'pairing.js',
  'documents.js',
  'export.js',
  'batch.js',
  'drag-scroll.js',
  'cache.js',
  'manifest.webmanifest',
  'logo-mark.svg',
  'superqi.svg',
  'icon-192.png',
  'sample.jpg',
  ...['arabic', 'latin'].flatMap((s) => [400, 500, 700].map((w) => `fonts/plex-${s}-${w}.woff2`)),
];
const ENGINE_FILES = [
  'opencv.js',
  'tesseract.min.js',
  'worker.min.js',
  'docx.js',
  'jspdf.umd.min.js',
  'eng.traineddata',
  'ara.traineddata',
  'tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-lstm.wasm.js',
];
const base = new URL('./', self.location.href);
const full = (name) => new URL(name, base).href;
const shellUrls = new Set(SHELL_FILES.map(full)),
  engineUrls = new Set(ENGINE_FILES.map(full));
const isHtml = (r) => /text\/html/i.test(r.headers.get('content-type') || '');
const usable = (r) => r && r.ok && !r.redirected && r.type === 'basic';

self.addEventListener('install', (e) =>
  e.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      await cache.addAll(SHELL_FILES.map((f) => new Request(full(f), { cache: 'reload' })));
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('mohammed-') && key !== ENGINE && key !== SHELL) await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);

async function engineFile(url) {
  const cache = await caches.open(ENGINE).catch(() => null);
  const hit = await cache?.match(url);
  if (hit) return hit;
  const r = await fetch(url);
  // A missing file can come back as an HTML page; never store that as a library.
  if (usable(r) && !isHtml(r)) await cache?.put(url, r.clone()).catch(() => {});
  return r;
}
async function shellFile(request, url) {
  const cache = await caches.open(SHELL).catch(() => null);
  try {
    const r = await fetch(request);
    if (usable(r)) await cache?.put(url, r.clone()).catch(() => {});
    if (r.status < 500) return r;
    return (await cache?.match(url)) || r;
  } catch (e) {
    const hit = await cache?.match(url);
    if (hit) return hit;
    throw e;
  }
}
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  if (u.origin !== base.origin) return;
  const clean = u.origin + u.pathname;
  if (engineUrls.has(clean)) e.respondWith(engineFile(clean));
  else if (e.request.mode === 'navigate' && (clean === base.href || clean === full('index.html')))
    e.respondWith(shellFile(e.request, base.href));
  else if (shellUrls.has(clean)) e.respondWith(shellFile(e.request, clean));
});

// The page asks for the whole engine once it is idle, so the next visit works offline.
self.addEventListener('message', (e) => {
  if (e.data?.type !== 'PREPARE_OFFLINE') return;
  e.waitUntil(
    (async () => {
      const files = ENGINE_FILES.filter((f) => f !== e.data.skip);
      let done = 0;
      for (const f of files) {
        try {
          await engineFile(full(f));
          if (await (await caches.open(ENGINE)).match(full(f))) done++;
        } catch {}
        e.source?.postMessage({ type: 'OFFLINE_PROGRESS', done, total: files.length });
      }
      e.source?.postMessage({ type: 'OFFLINE_RESULT', ready: done === files.length });
    })(),
  );
});
