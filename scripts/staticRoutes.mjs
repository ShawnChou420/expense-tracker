import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const pages = ['app', 'login', 'signup', 'register', 'privacy', 'terms', 'verify-email', 'more', 'admin']
function route(server) {
  server.middlewares.use((req, _res, next) => {
    const url = new URL(req.url, 'http://localhost')
    if (
      ['GET', 'HEAD'].includes(req.method) &&
      pages.some((path) => url.pathname === '/' + path || url.pathname === '/' + path + '/')
    ) {
      req.url = '/index.html' + url.search
    } else if (['GET', 'HEAD'].includes(req.method) && url.pathname === '/next') {
      req.url = '/next/index.html' + url.search
    }
    next()
  })
}

// Exact, static routes only. No wildcard rewrite for unknown assets, API requests or SW.
export function staticRoutes() {
  return {
    name: 'et-static-routes',
    configureServer: route,
    configurePreviewServer: route,
    async writeBundle({ dir }, bundle) {
      if (!dir || !bundle['index.html']) return
      const index = await readFile(resolve(dir, 'index.html'), 'utf8')
      await Promise.all(
        pages.map(async (path) => {
          await mkdir(resolve(dir, path), { recursive: true })
          await writeFile(resolve(dir, path, 'index.html'), index)
        }),
      )
      const assets = Object.keys(bundle)
        .filter((name) => /^assets\/.+\.(?:js|css|woff2?)$/.test(name))
        .map((name) => '/' + name)
      const shell = [
        '/index.html',
        '/waypoint.svg',
        '/manifest.webmanifest',
        '/icon-192.png',
        '/icon-512.png',
        '/scenery/passport.webp',
        ...assets.filter((url) => index.includes('"' + url + '"')),
      ]
      const art = ['adventure', 'adventure-night', 'minimal', 'passport', 'rpg'].flatMap((name) =>
        ['', '-small'].map((size) => '/scenery/' + name + size + '.webp'),
      )
      const sw = await readFile(new URL('./worker.js', import.meta.url), 'utf8')
      const hash = createHash('sha256').update(index).update(sw).update(JSON.stringify(assets))
      for (const url of new Set([...art, ...shell.filter((name) => !name.startsWith('/assets/'))]))
        hash.update(await readFile(resolve(dir, '.' + url)))
      const config = JSON.stringify({
        version: hash.digest('hex').slice(0, 16),
        assets: [...assets, ...art],
        shell,
      })
      await writeFile(resolve(dir, 'sw.js'), 'const ET_BUILD = ' + config + '\n' + sw)
    },
  }
}
