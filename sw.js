/* CIGAA v2.3.17 · sw.js */
/*
 * CIGAA · sw.js · Funcionamiento sin internet
 * Primero intenta traer la versión más nueva desde internet; si no hay conexión,
 * usa la copia guardada en el dispositivo. Al publicar una versión nueva, cambie VERSION.
 */
const VERSION = 'cigaa-2.3.17';
const ARCHIVOS = [
  './', 'index.html', 'manifest.webmanifest',
  'comun/config.js', 'comun/comun.css', 'comun/comun.js',
  'usuarios/usuarios.css', 'usuarios/usuarios-acceso.js',
  'recepcion/recepcion.css', 'recepcion/recepcion-programacion.js', 'recepcion/recepcion-recibo.js',
  'iconos/icono-192.png', 'iconos/icono-512.png', 'iconos/logo-alpina.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(claves => Promise.all(claves.filter(k => k.startsWith('cigaa-') && k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    // Siempre pregunta a GitHub si el archivo cambió (no usa una copia vieja del navegador).
    (req.mode === 'navigate' ? fetch(req) : fetch(req.url, { cache: 'no-cache' }))
      .then(resp => {
        if (resp && resp.ok) { const copia = resp.clone(); caches.open(VERSION).then(c => c.put(req, copia)); }
        return resp;
      })
      .catch(() => caches.match(req, { ignoreSearch: true })
        .then(r => r || (req.mode === 'navigate' ? caches.match('index.html') : undefined)))
  );
});
