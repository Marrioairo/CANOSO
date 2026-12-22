// Permite usar la app sin internet y recibir textos con "Compartir".
// Cambia VERSION cada vez que se publique una versión nueva.
const VERSION = 'basket-reef-4';
const FILES = ['./', 'index.html', 'styles.css', 'logic.js', 'app.js', 'manifest.webmanifest', 'fonts/graduate.woff2', 'fonts/dseg7.woff2', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-180.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('basket-reef-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Lo compartido se queda en el teléfono: no se envía a ningún servidor.
async function receive(request) {
  const form = await request.formData(), file = form.get('archivo');
  const text = file && file.size ? await file.text() : [form.get('titulo'), form.get('texto')].filter(Boolean).join('\n');
  await (await caches.open('compartido')).put('texto', new Response(text));
  return Response.redirect('./?compartido=1', 303);
}
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (e.request.method === 'POST' && url.pathname.endsWith('/compartir')) return e.respondWith(receive(e.request));
  if (e.request.method === 'GET') e.respondWith(caches.open(VERSION).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});
