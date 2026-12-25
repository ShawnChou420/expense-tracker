// 開啟已建置的 dist（先 npm run build），並擋下所有對外連線。
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { preview } from 'vite'

export const root = resolve(import.meta.dirname, '../../..')
const { chromium } = createRequire(join(process.env.PLAYWRIGHT_DIR || root, 'package.json'))(
  'playwright',
)

export async function openApp({ apiPort, host = '127.0.0.1', port = 0 } = {}) {
  const server = await preview({
    root,
    logLevel: 'error',
    preview: {
      host,
      port,
      strictPort: Boolean(port),
      proxy: apiPort ? { '/api': `http://127.0.0.1:${apiPort}` } : {},
    },
  })
  const base = server.resolvedUrls.local[0].replace(/\/$/, '')
  const browser = await chromium.launch()
  return {
    base,
    browser,
    async close() {
      await browser.close()
      await server.close()
    },
  }
}

/** api(url, route) 處理 /api 請求；沒給就直接連到本機後端。 */
export async function openPage({ base, browser }, { api, gis, storage = {}, ...context } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: 'zh-TW',
    timezoneId: 'Australia/Sydney',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    ...context,
  })
  const issues = []
  await ctx.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (gis && url.href === 'https://accounts.google.com/gsi/client')
      return route.fulfill({ contentType: 'application/javascript', body: gis })
    if (url.origin !== base) {
      issues.push('對外連線 ' + url.origin)
      return route.abort()
    }
    return api && url.pathname.startsWith('/api/') ? api(url.pathname, route) : route.continue()
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (error) => issues.push('頁面錯誤 ' + error.message))
  page.on('console', (message) => {
    // 測試故意回傳的 4xx／5xx 會由瀏覽器自行印出，不算頁面錯誤
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource'))
      issues.push('console ' + message.text().slice(0, 160))
  })
  if (Object.keys(storage).length) {
    await page.goto(base + '/waypoint.svg')
    await page.evaluate((rows) => {
      for (const [key, value] of Object.entries(rows)) localStorage.setItem(key, value)
    }, storage)
  }
  return { page, ctx, issues }
}

/** 逐項執行並列出結果；任何一項失敗就以非 0 結束。 */
export function createSuite() {
  let failed = 0
  let passed = 0
  return {
    async test(name, run) {
      try {
        await run()
        passed++
        console.log('PASS', name)
      } catch (error) {
        failed++
        console.log(
          'FAIL',
          name,
          '\n    ',
          String(error.message).split('\n').slice(0, 14).join('\n     '),
        )
      }
    },
    finish() {
      console.log(`${passed} 通過，${failed} 失敗`)
      process.exitCode = failed ? 1 : 0
    },
  }
}
