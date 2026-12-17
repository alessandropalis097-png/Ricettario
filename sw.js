/* Service worker: tiene l'app disponibile anche senza connessione.
   Quando modifichi i file dell'app, cambia il numero di versione qui sotto. */
const VERSIONE = 'ricettario-v3-4';
const FILE = [
  './',
  './index.html',
  './style.css',
  './ingredienti.js',
  './spesa.js',
  './importa.js',
  './sintesi.js',
  './app.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSIONE).then((c) => c.addAll(FILE.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((chiavi) => Promise.all(chiavi.filter((k) => k !== VERSIONE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Mostra subito la copia salvata e intanto la aggiorna in background.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  e.respondWith(
    caches.open(VERSIONE).then(async (cache) => {
      const salvata = await cache.match(req, { ignoreSearch: true });
      const rete = fetch(req)
        .then((risposta) => {
          if (risposta && risposta.ok) cache.put(req, risposta.clone());
          return risposta;
        })
        .catch(() => null);
      if (salvata) {
        e.waitUntil(rete);
        return salvata;
      }
      const r = await rete;
      if (r) return r;
      if (req.mode === 'navigate') return cache.match('./index.html');
      return new Response('', { status: 504 });
    })
  );
});
