// 用固定資料與固定時間擷取畫面與金額，作為 React 改寫的對照基準。用法見 README.md。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { preview } from 'vite'
import { formatCentsIn } from '../../../src/domain/displayCurrency.js'
import { FX, NOW, authConfig, storageFor } from './fixture.mjs'
import { expected } from './expected.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../../..')
const { chromium } = createRequire(join(process.env.PLAYWRIGHT_DIR || root, 'package.json'))('playwright')
const args = process.argv.slice(2)
const option = (name, fallback) => args.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1] ?? fallback
const app = option('app', 'vue')
const outDir = resolve(option('out', join(here, 'baseline')))
const check = args.includes('--check') // 不覆寫基準，只比對金額
const { entry, ready, screens, knownLeaks = [] } = await import(`./${app}.mjs`)

const all = Object.keys(screens)
const tabs = ['dashboard', 'finances', 'journey', 'more', 'payroll-week']
const cases = [
  { name: 'aud', screens: all },
  { name: 'twd', currency: 'TWD', screens: all, shots: false },
  { name: 'hidden', hidden: true, screens: all, shots: false },
  { name: 'w320', width: 320, height: 720, screens: tabs },
  { name: 'w1280', width: 1280, height: 900, screens: tabs },
  ...['passport', 'minimal', 'adventure', 'rpg'].map((theme) => ({ name: `theme-${theme}`, theme, screens: ['dashboard', 'finances'] })),
  ...['en-AU', 'ja', 'ko'].map((locale) => ({ name: `lang-${locale}`, locale, screens: ['dashboard', 'finances', 'more'], shots: false })),
  // React 版逐頁搬，還沒搬的頁面不比對
].map((item) => ({ ...item, screens: item.screens.filter((name) => name in screens) }))

// 帶幣別符號的金額，或月曆格子裡只有正負號的金額（+353）；前面是數字的「-11」是日期，不算
const MONEY = /[+\-−]?\s?(?:NT\$|A\$|\$)\s?[+\-−]?\d[\d,]*(?:\.\d+)?|(?<![\d\-])[+\-−]\d[\d,]*(?:\.\d+)?/g
const amount = (text) => {
  const value = Number(text.replace(/−/g, '-').replace(/[^\d.-]/g, ''))
  return /\d/.test(text) ? value : null
}
const problems = []
const leaks = []
const result = {}

const server = await preview({ root, logLevel: 'error', preview: { host: '127.0.0.1', port: 0 } })
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
try {
  await Promise.all(cases.map(run))
} finally {
  await browser.close()
  await server.close()
}

async function run(item) {
  const context = await browser.newContext({
    viewport: { width: item.width ?? 390, height: item.height ?? 844 },
    locale: item.locale ?? 'zh-TW',
    timezoneId: 'Australia/Sydney',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  await context.addInitScript((rows) => {
    for (const [key, value] of Object.entries(rows)) localStorage.setItem(key, value)
  }, storageFor(item))
  // 不連正式 API 或匯率服務；沒列到的請求一律擋下
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin === 'https://open.er-api.com') return route.fulfill({ json: { rates: FX } })
    if (url.origin !== base) return route.abort()
    if (url.pathname === '/api/ready') return route.fulfill({ status: 204 })
    if (url.pathname === '/api/auth/config') return route.fulfill({ json: authConfig })
    if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 404, json: {} })
    return route.continue()
  })
  const values = (result[item.name] = {})
  for (const name of item.screens) {
    const label = `${item.name}/${name}`
    const page = await context.newPage()
    page.on('pageerror', (error) => problems.push(`${label}：頁面錯誤 ${error.message}`))
    try {
      await page.clock.setFixedTime(new Date(NOW))
      await page.goto(base + entry, { waitUntil: 'networkidle' })
      await page.locator(ready).waitFor()
      const screen = screens[name]
      await screen.open(page)
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(700)
      await page.evaluate(() => window.scrollTo(0, 0))
      const fields = {}
      for (const [key, selector] of Object.entries(screen.values ?? {}))
        fields[key] = (await page.locator(selector).innerText({ timeout: 5000 })).replace(/\s+/g, ' ').trim()
      const text = await page.evaluate(() => document.body.innerText)
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      values[name] = { fields, money: text.match(MONEY)?.map((row) => row.replace(/\s/g, '')) ?? [], overflow }
      verify(label, item, name, fields)
      if (item.hidden && values[name].money.length) {
        leaks.push(name)
        if (!knownLeaks.includes(name)) problems.push(`${label}：隱藏金額時仍顯示 ${values[name].money.length} 個金額`)
      }
      if (!check && item.shots !== false) {
        // 視窗拉到和內容一樣高，固定在底部的導覽列才不會蓋住中間的內容
        const { width, height } = page.viewportSize()
        const full = await page.evaluate(() => document.documentElement.scrollHeight)
        await page.setViewportSize({ width, height: Math.max(height, full) })
        await page.waitForTimeout(300)
        await page.screenshot({ path: join(outDir, `${item.name}-${name}.jpg`), type: 'jpeg', quality: 80, animations: 'disabled' })
      }
    } catch (error) {
      problems.push(`${label}：${String(error.message).split('\n')[0]}`)
    }
    await page.close()
  }
  await context.close()
}

function verify(label, item, name, fields) {
  for (const [key, cents] of Object.entries(expected[name] ?? {})) {
    if (!(key in fields)) continue
    const shown = fields[key]
    if (item.hidden) continue // 隱藏時只檢查有沒有外洩
    const code = item.currency ?? 'AUD'
    const want = cents == null ? null : amount(formatCentsIn(cents, { code, rate: FX[code] }))
    if (amount(shown) !== want) problems.push(`${label}.${key}：畫面 ${shown}，計算結果 ${want}`)
  }
}

const ordered = Object.fromEntries(cases.map(({ name, screens: list }) => [name, Object.fromEntries(list.map((key) => [key, result[name][key]]))]))
const file = join(outDir, 'amounts.json')
const body = JSON.stringify(ordered, null, 2) + '\n'
if (check) {
  const saved = JSON.parse(readFileSync(file, 'utf8'))
  for (const [group, list] of Object.entries(saved))
    for (const [name, row] of Object.entries(list).filter(([key]) => key in screens))
      if (JSON.stringify(row) !== JSON.stringify(ordered[group]?.[name])) problems.push(`${group}/${name}：和基準不同`)
} else {
  mkdirSync(outDir, { recursive: true })
  writeFileSync(file, body)
}
const count = cases.reduce((sum, item) => sum + item.screens.length, 0)
console.log(`${count} 個畫面，${problems.length} 個問題`)
if (leaks.length) console.log(`隱藏金額時仍顯示金額的頁面：${leaks.join('、')}`)
for (const row of problems) console.log('- ' + row)
process.exitCode = problems.length ? 1 : 0
