const WT_CACHE_NAME = 'writingtools-static-v18';
const WT_CORE_ASSETS = [
  './',
  './index.html',
  './Synax.html',
  './ThisButThat.html',
  './Joterie.html',
  './BeatHive.html',
  './Courius.html',
  './FeedbackForm.html',
  './shared-theme.js',
  './shared-toast.js',
  './vendor/lz-string/lz-string.min.js',
  './shared-pack.js',
  './shared-courius.js',
  './beathive-core.js',
  './courius.css',
  './courius-layout.js',
  './courius-format.js',
  './courius-pdf.js',
  './courius-pdf-import.js',
  './courius-merge.js',
  './courius-review.js',
  './courius-files.js',
  './courius-sync.js',
  './courius-transport.js',
  './courius-mailbox.js',
  './courius-view.js',
  './View.html',
  './view-page.js',
  './courius-history.js',
  './courius-check.js',
  './courius-move.js',
  './courius-live.js',
  './vendor/yjs/yjs.min.js',
  './vendor/qrcode/qrcode.min.js',
  './vendor/trystero/trystero.min.js',
  './courius-drafts.js',
  './courius-store.js',
  './courius-editor.js',
  './courius-app.js',
  './courius-writing.js',
  './courius-pro.js',
  './synax-twists.js',
  './shared-export.js',
  './shared-recent-sessions.js',
  './shared-tool-manifest.js',
  './shared-commands.js',
  './shared-command-palette.js',
  './shared-pwa.js',
  './shared-embed.js',
  './shared-icons.js',
  './shared-fonts.css',
  './shared-polish.css',
  './joterie.css',
  './fonts/inter-latin-wght-normal.woff2',
  './fonts/inter-latin-ext-wght-normal.woff2',
  './fonts/newsreader-latin-wght-italic.woff2',
  './fonts/newsreader-latin-ext-wght-italic.woff2',
  './fonts/courier-prime-latin-400-normal.woff2',
  './fonts/courier-prime-latin-400-italic.woff2',
  './fonts/courier-prime-latin-700-normal.woff2',
  './fonts/courier-prime-latin-700-italic.woff2',
  './fonts/courier-prime-latin-ext-400-normal.woff2',
  './fonts/courier-prime-latin-ext-400-italic.woff2',
  './fonts/courier-prime-latin-ext-700-normal.woff2',
  './fonts/courier-prime-latin-ext-700-italic.woff2',
  './fonts/atkinson-hyperlegible-mono-latin-400-normal.woff2',
  './fonts/atkinson-hyperlegible-mono-latin-400-italic.woff2',
  './fonts/atkinson-hyperlegible-mono-latin-700-normal.woff2',
  './fonts/atkinson-hyperlegible-mono-latin-700-italic.woff2',
  './fonts/atkinson-hyperlegible-mono-latin-ext-400-normal.woff2',
  './fonts/atkinson-hyperlegible-mono-latin-ext-400-italic.woff2',
  './fonts/atkinson-hyperlegible-mono-latin-ext-700-normal.woff2',
  './fonts/atkinson-hyperlegible-mono-latin-ext-700-italic.woff2',
  './fonts/CourierPrime-Regular.ttf',
  './fonts/CourierPrime-Bold.ttf',
  './fonts/CourierPrime-Italic.ttf',
  './fonts/CourierPrime-BoldItalic.ttf',
  './manifest.webmanifest',
  './courius.webmanifest',
  './courius-192.png',
  './courius-512.png',
  './courius-maskable.png',
  './courius-touch.png',
  './icon-192.png',
  './icon-512.png',
  './icon-touch.png',
  './icon-192.svg',
  './icon-512.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    // "reload" skips the browser's HTTP cache, so an update never stores old files.
    caches.open(WT_CACHE_NAME).then((cache) => cache.addAll(WT_CORE_ASSETS.map((url) => new Request(url, { cache: 'reload' })))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key !== WT_CACHE_NAME).map((key) => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const save = (response) => {
    if (response && response.status === 200 && response.type === 'basic') {
      const copy = response.clone();
      caches.open(WT_CACHE_NAME).then((cache) => cache.put(request, copy));
    }
    return response;
  };

  // Pages, scripts and styles come from the network first. They depend on each
  // other, so a new page must never meet an old script. Offline uses the cache.
  const accept = request.headers.get('accept') || '';
  const isNavigation = request.mode === 'navigate' || accept.includes('text/html');
  if (isNavigation || /\.(?:m?js|css)$/.test(url.pathname)) {
    event.respondWith(
      fetch(request).then(save).catch(() =>
        // "?embed=1" and similar are the same page.
        caches.match(request, { ignoreSearch: true }).then((cached) =>
          cached || (isNavigation ? caches.match('./index.html') : Response.error())))
    );
    return;
  }

  // Fonts and icons rarely change: cache first, refresh in the background.
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request).then(save).catch(() => cached || Response.error());
      return cached || network;
    })
  );
});
