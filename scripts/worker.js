/* global ET_BUILD */
// Only public build artifacts may enter CacheStorage. No account, API, signed media or query URLs.
const prefix = 'et-static-v22-'
const name = prefix + ET_BUILD.version
const allowed = new Set([...ET_BUILD.assets, ...ET_BUILD.shell])
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(name)
      .then((cache) =>
        cache.addAll(
          ET_BUILD.shell.map(
            (url) => new Request(url, { credentials: 'omit', cache: 'reload', redirect: 'error' }),
          ),
        ),
      ),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await Promise.all(
        (await caches.keys())
          .filter((key) => key.startsWith(prefix) && key !== name)
          .map((key) => caches.delete(key)),
      )
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)
  if (
    req.method !== 'GET' ||
    url.origin !== self.location.origin ||
    req.headers.has('Authorization') ||
    req.headers.has('Range')
  )
    return
  if (req.mode === 'navigate' && /^\/(?:app\/?|index\.html)?$/.test(url.pathname) && !url.search) {
    // Never store a navigation response. Offline mode uses the public shell only.
    event.respondWith(fetch(req).catch(async () => (await caches.open(name)).match('/index.html')))
    return
  }
  if (url.search || !allowed.has(url.pathname) || req.mode === 'navigate') return
  event.respondWith(
    (async () => {
      const cache = await caches.open(name)
      const copy = await cache.match(url.pathname)
      if (copy) return copy
      const response = await fetch(url.href, { credentials: 'omit', redirect: 'error' })
      if (
        response.ok &&
        response.status === 200 &&
        !/private|no-store/.test(response.headers.get('cache-control') || '') &&
        !response.headers.get('content-type')?.includes('text/html')
      ) {
        await cache.put(url.pathname, response.clone()).catch(() => {})
      }
      return response
    })(),
  )
})
