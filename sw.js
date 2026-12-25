/* Service worker mínimo: hace la app instalable y arrancable sin red.
   No toca nada que no sea del propio origen — las llamadas a Supabase
   (REST, Realtime, Auth, Functions) pasan de largo siempre. */

const CACHE = 'chat-shell-v12'

// La app puede estar servida en la raíz o en un subdirectorio. La base se
// deduce de dónde vive este propio fichero, así vale para las dos.
const BASE = new URL('./', self.location).pathname
const MODULES = ['calls.js', 'extra.js', 'languages.js', 'room-editor.js'].map(file => BASE + file)
const SHELL = [BASE, `${BASE}index.html`, `${BASE}manifest.webmanifest`, ...MODULES]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL.map(path => new Request(path, {cache:'reload'}))))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => /^chat-shell-v\d+$/.test(k) && k !== CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  )
})

// --- Notificaciones --------------------------------------------------------

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }

  const title = data.title || 'Mensaje nuevo'
  const options = {
    body: data.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    lang: data.lang || 'es',
    // Un `tag` por sala hace que los mensajes seguidos se apilen en una sola
    // notificación en vez de llenar el centro de notificaciones.
    tag: data.tag || 'chat',
    renotify: true,
    data: { url: data.url || BASE },
  }

  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL(event.notification.data?.url || BASE, self.location.origin).href

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) => {
        // Si la app ya está abierta, se le da el foco en vez de abrir otra.
        for (const client of clients) {
          if (client.url.startsWith(self.location.origin) && 'focus' in client) {
            return client.focus()
          }
        }
        return self.clients.openWindow(target)
      }),
  )
})

// --- Red -------------------------------------------------------------------

async function networkFirst(request, key) {
  let response
  try {
    response = await fetch(request, {cache:'no-cache'})
  } catch {
    // Solo se permite recuperar la interfaz pública de esta versión.
  }
  if (response?.ok && !response.redirected) {
    try {
      const cache = await caches.open(CACHE)
      await cache.put(key, response.clone())
    } catch {
      // Una cuota agotada no debe bloquear la respuesta de red.
    }
    return response
  }
  return (await caches.match(key, {cacheName:CACHE})) || response || Response.error()
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (!url.pathname.startsWith(BASE) || url.pathname.startsWith(BASE + 'turco/')) return
  if (MODULES.includes(url.pathname) && !url.search) {
    event.respondWith(networkFirst(request, url.pathname))
    return
  }

  // Navegación: red primero, caché como red de seguridad.
  if (request.mode === 'navigate' && [BASE, BASE + 'index.html'].includes(url.pathname)) {
    event.respondWith(networkFirst(request, BASE + 'index.html'))
    return
  }

  // Assets inmutables: caché primero. Con las fuentes dentro, la app abre
  // offline sin caer al fallback del sistema.
  if (
    url.pathname.startsWith(`${BASE}assets/`) ||
    url.pathname.startsWith(`${BASE}icons/`) ||
    url.pathname.startsWith(`${BASE}fonts/`)
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request, {cache:'no-cache'}).then((response) => {
            if (response.ok) {
              const copy = response.clone()
              caches.open(CACHE).then((cache) => cache.put(request, copy))
            }
            return response
          }),
      ),
    )
  }
})
