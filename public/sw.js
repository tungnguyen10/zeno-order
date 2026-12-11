// ZENO service worker: Web Push for the order board + a conservative offline shell.
const CACHE = 'zeno-v2'
const OFFLINE_URL = '/offline.html'
const PRECACHE = [OFFLINE_URL, '/favicon.svg', '/icon-192.png', '/site.webmanifest']

// Caching stays off on localhost so it never interferes with Vite dev / HMR.
const CACHING_ENABLED = !['localhost', '127.0.0.1'].includes(self.location.hostname)

self.addEventListener('install', (event) => {
  if (!CACHING_ENABLED) return self.skipWaiting()
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(PRECACHE)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

function isImmutableAsset(url) {
  // Content-hashed build output and self-hosted fonts are safe to cache forever.
  return url.pathname.startsWith('/_nuxt/') || url.pathname.startsWith('/_fonts/')
}

self.addEventListener('fetch', (event) => {
  if (!CACHING_ENABLED) return
  const req = event.request
  if (req.method !== 'GET') return

  const url = new URL(req.url)
  // Only handle same-origin GETs. Never touch the API, guest tracking links, or anything marked no-store.
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/o/')) return

  if (isImmutableAsset(url)) {
    // Cache-first: hashed assets never change under the same URL.
    event.respondWith(
      caches.match(req).then(hit => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)) }
        return res
      })),
    )
    return
  }

  if (req.mode === 'navigate') {
    // Network-first for pages; fall back to the offline shell when the network is unreachable.
    event.respondWith(fetch(req).catch(() => caches.match(OFFLINE_URL)))
  }
})

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  }
  catch {
    data = {}
  }
  const title = data.title || 'Đơn mới'
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    tag: data.tag,
    renotify: Boolean(data.tag),
    data: { url: data.url || '/app/orders' },
    icon: '/icon-192.png',
    badge: '/icon-192.png',
  }))
})

const DEFAULT_URL = '/app/orders'
const BOARD_PATHS = ['/app/kitchen', '/app/orders']
const isBoardPath = path => BOARD_PATHS.some(board => path === board || path.startsWith(`${board}/`))

// Push payloads come from our server, but a notification's url is still resolved against our own origin only.
function resolveTarget(raw) {
  try {
    const url = new URL(raw || DEFAULT_URL, self.location.origin)
    return url.origin === self.location.origin ? url : new URL(DEFAULT_URL, self.location.origin)
  }
  catch {
    return new URL(DEFAULT_URL, self.location.origin)
  }
}

// Reuse a tab the staff already has open instead of piling up windows:
//  - same page: just focus it;
//  - another board page (kitchen <-> orders): focus it and leave it where it is, so a new-order push never pulls the
//    kitchen screen away to the orders list;
//  - a different query/page (e.g. a transfer waiting for confirmation): navigate that tab to the exact url.
function handleNotificationClick(rawUrl) {
  const target = resolveTarget(rawUrl)
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
    const open = windows
      .map(client => ({ client, url: new URL(client.url) }))
      .filter(({ url }) => url.origin === target.origin && isBoardPath(url.pathname))
    const best = open.find(({ url }) => url.pathname === target.pathname) || open[0]
    if (!best) return self.clients.openWindow(target.href)

    const { client, url } = best
    const samePage = url.pathname === target.pathname && url.search === target.search
    const otherBoardPage = url.pathname !== target.pathname && isBoardPath(target.pathname)
    if (samePage || otherBoardPage || typeof client.navigate !== 'function') return client.focus()
    return client.navigate(target.href).then(
      navigated => (navigated || client).focus(),
      () => client.focus(),
    )
  })
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(handleNotificationClick(event.notification.data && event.notification.data.url))
})
