import { chromium } from 'playwright'
import assert from 'node:assert/strict'
export const root = 'http://localhost:5173'
export const themes = ['classic', 'passport', 'minimal', 'adventure', 'rpg']
export const catalog = {
  revision: 1,
  defaultId: 'classic',
  items: themes.map((id) => ({ id, published: true })),
}
export const openBrowser = () => chromium.launch({ headless: true, channel: 'chrome' })
export async function visit(
  browser,
  {
    width = 390,
    height = 844,
    theme = 'classic',
    lang = 'zh-TW',
    seed = true,
    query = true,
    large = false,
    entry = '/app',
  } = {},
) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    hasTouch: true,
    isMobile: width <= 500,
    timezoneId: 'Australia/Sydney',
    locale: lang,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  const page = await context.newPage()
  const problems = [],
    requests = []
  page.setDefaultTimeout(7000)
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'warning' && msg.text().includes('[Vue warn]'))
      problems.push(msg.text().split('\n').slice(0, 2).join(' ').slice(0, 260))
  })
  await page.addInitScript(
    ({ catalog, theme, lang, seed, query }) => {
      if (sessionStorage.getItem('seeded')) return
      sessionStorage.setItem('seeded', '1')
      const save = (key, obj) => localStorage.setItem(key, JSON.stringify(obj))
      const date = '2026-12-16'
      localStorage.setItem('expense-tracker.locale', lang)
      save('et.theme-release.v1', catalog)
      save('et.guest.theme', theme)
      if (query)
        save('expense-tracker.fuel-prefs', { fuelType: 'U91', postcode: '2680', mode: 'POSTCODE' })
      if (!seed) return
      const jobName = lang === 'zh-TW' ? '葡萄園' : 'Vineyard'
      const shift = (id, startTime, endTime, grossPay, confirmed) => ({
        id,
        startTime,
        endTime,
        workDate: date,
        confirmed,
        grossPay,
        jobName,
        totalMinutes: 240,
        paidMinutes: 240,
        shiftType: 'work',
        timeZone: 'Australia/Sydney',
      })
      const expense = (id, time, category, amountCents) => ({
        id: String(id),
        group: 'FOOD',
        category,
        amountCents,
        date,
        time,
        status: 'PAID',
        frequency: 'NONE',
      })
      save('et.guest-data.v2', {
        id: 'guest-fixture',
        version: 2,
        profile: [
          {
            timeZone: 'Australia/Sydney',
            journey: { currentCity: 'Griffith, NSW', arrivalDate: '2026-03-01', goals: ['save'] },
          },
        ],
        work: [shift(1, '05:00', '09:00', 140, true), shift(2, '15:00', '19:00', 126, false)],
        tasks: ['Pick up groceries', 'Call home'].map((title, i) => ({
          id: i + 1,
          title: lang === 'zh-TW' ? ['買牛奶和水果', '打電話回家'][i] : title,
          taskDate: date,
          repeatType: 'NONE',
          completed: false,
        })),
        expenses: [
          expense(1, '09:10', 'COFFEE', 540),
          expense(2, '09:20', 'GROCERIES', 825),
          expense(3, '10:45', 'COFFEE', 320),
          expense(4, '12:05', 'DINING', 1150),
        ],
        savings: [{ date, amountCents: 340000 }],
      })
      save('et.guestDraft', {
        schemaVersion: 1,
        guestSessionId: 'qa',
        weeklyBudgetCents: 30000,
        savingGoal: {
          name: lang === 'zh-TW' ? '塔斯旅行' : 'Tasmania',
          initialCents: 2000,
          targetCents: 500000,
          startDate: '2026-03-01',
        },
      })
    },
    { catalog, theme, lang, seed, query },
  )
  await page.clock.setFixedTime(new Date('2026-12-16T13:12:00+11:00'))
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== root) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    requests.push(url.pathname + url.search)
    if (url.pathname === '/api/auth/config')
      return route.fulfill({
        json: {
          themes: catalog,
          emailVerification: false,
          emailVerificationAvailable: false,
          passwordResetAvailable: false,
          googleClientId: '',
        },
      })
    if (url.pathname === '/api/fuel-prices/nearby') {
      return route.fulfill({
        json: {
          fuelType: url.searchParams.get('fuelType'),
          fetchedAt: '2026-12-16T13:00:00+11:00',
          stale: false,
          stations: [
            {
              name: 'Riverina Fuel',
              address: '10 Banna Ave, Griffith NSW 2680',
              priceTenths: 1799,
              distanceKm: null,
            },
            {
              name: 'Griffith Roadhouse & Travel Centre',
              address: '52 Yambil St, Griffith NSW 2680',
              priceTenths: 1825,
              distanceKm: null,
            },
            {
              name: 'Vineyard Express',
              address: '8 Railway St, Griffith NSW 2680',
              priceTenths: 1839,
              distanceKm: null,
            },
          ],
        },
      })
    }
    if (url.pathname.includes('daily-quotes'))
      return route.fulfill({
        json: { text: 'Take it easy.', english: 'Take it easy.', quote: 'Take it easy.' },
      })
    return route.fulfill({ json: {} })
  })
  await page.goto(root + entry)
  if (large)
    await page.addStyleTag({
      content:
        'html{font-size:20px !important}.et-board,.et-sheet{font-size:20px !important}.et-board h2,.et-sheet h2{font-size:24px !important}.et-board small{font-size:17px !important}',
    })
  try {
    await page.waitForSelector('[data-today="timeline"]')
  } catch (e) {
    console.log('load failure', await page.locator('body').innerText(), problems)
    throw e
  }
  await page.waitForFunction(
    () => !document.querySelector('.fuel-summary')?.textContent.includes('…'),
  )
  return { context, page, problems, requests }
}
export async function check(page) {
  assert.equal(await page.locator('button button, button a, a button').count(), 0)
  const problems = await page.evaluate(() =>
    [
      ...document.querySelectorAll(
        '.et-board :is(button,a,input,[role="switch"]),[data-sheet="home"] :is(button,input)',
      ),
    ]
      .filter((e) => e.offsetWidth && e.offsetHeight)
      .flatMap((e) => {
        const b = e.getBoundingClientRect()
        const label = e.getAttribute('aria-label') || e.innerText
        return b.right > innerWidth + 1 ||
          b.left < -1 ||
          e.scrollWidth > e.clientWidth + 4 ||
          ((b.height < 43.8 || b.width < 43.8) && e.closest('[data-today],[data-sheet="home"]'))
          ? [[label.slice(0, 40), b.width, b.height, b.x, e.scrollWidth]]
          : []
      }),
  )
  if (problems.length) console.log('layout', problems)
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    false,
  )
  return problems
}
