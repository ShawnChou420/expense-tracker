import { fileURLToPath, URL } from 'node:url'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'
import { BRAND, DEEP_LINKS } from './src/config/brand.js'

/**
 * 品牌與 PWA：從 src/config/brand.js 產生 <title>、theme-color、manifest，
 * 並為深層連結（/login、/signup）產生同一份 index.html。
 * Render 靜態網站沒有設定 rewrite，直接開 /login 原本會是 Not Found；
 * 建置時在 dist/login/index.html 放一份首頁就能正常開啟，不需要修改 render.yaml。
 */
function brandAndDeepLinks() {
  let outDir = 'dist'
  const manifest = {
    name: BRAND.name,
    short_name: BRAND.shortName,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: BRAND.background,
    theme_color: BRAND.color,
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      {
        src: '/icons/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  }
  return {
    name: 'brand-and-deep-links',
    configResolved(config) {
      outDir = config.build.outDir
    },
    transformIndexHtml(html) {
      return html.replace(/<title>[^<]*<\/title>/, `<title>${BRAND.name}</title>`).replace(
        '</head>',
        [
          `    <meta name="theme-color" content="${BRAND.color}">`,
          `    <meta name="application-name" content="${BRAND.shortName}">`,
          `    <meta name="apple-mobile-web-app-title" content="${BRAND.shortName}">`,
          '    <link rel="manifest" href="/manifest.webmanifest">',
          '    <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">',
          '  </head>',
        ].join('\n'),
      )
    },
    configureServer(server) {
      server.middlewares.use('/manifest.webmanifest', (_req, res) => {
        res.setHeader('Content-Type', 'application/manifest+json')
        res.end(JSON.stringify(manifest))
      })
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'manifest.webmanifest',
        source: JSON.stringify(manifest, null, 2),
      })
    },
    closeBundle() {
      const indexPath = join(outDir, 'index.html')
      let html
      try {
        html = readFileSync(indexPath, 'utf8')
      } catch {
        return
      }
      for (const path of Object.keys(DEEP_LINKS)) {
        const dir = join(outDir, path.replace(/^\//, ''))
        mkdirSync(dir, { recursive: true })
        writeFileSync(join(dir, 'index.html'), html)
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue(), vueDevTools(), brandAndDeepLinks()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    proxy: { '/api': 'http://127.0.0.1:8080' },
  },
})
