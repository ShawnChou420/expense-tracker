// The whole GIS script is simulated. Only synthetic IDs signed inside the test reach localhost.
import { root } from './fixtures.mjs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'

function gisDouble() {
  let callback
  window.google = {
    accounts: {
      id: {
        initialize(opts) {
          if (callback || opts.ux_mode !== 'popup' || opts.auto_select)
            throw Error('unexpected GIS initialization')
          callback = opts.callback
        },
        renderButton(target, opts) {
          const button = document.createElement('button')
          button.type = 'button'
          button.dataset.mock = 'gis'
          button.dataset.locale = opts.locale
          button.style.cssText =
            'display:block;border-radius:22px;max-width:100%;border:1px solid #b6c4ce;min-height:44px;background:#fff;color:#24374a;font:bold 14px system-ui;cursor:pointer;'
          button.style.width = opts.width + 'px'
          button.textContent = {
            zh_TW: '使用 Google 帳號繼續 · 模擬',
            en: 'Continue with Google · mock',
            ja: 'Google で続行 · テスト',
            ko: 'Google로 계속 · 테스트',
          }[opts.locale]
          button.onclick = async () => {
            const credential = await window.testCredential()
            if (credential) callback({ credential, state: opts.state })
            else
              window.respondLater = async () =>
                callback({ credential: await window.testCredential(), state: opts.state })
          }
          target.appendChild(button)
        },
      },
    },
  }
}

export async function livePage(
  browser,
  server,
  {
    lang = 'zh-TW',
    width = 390,
    height = 844,
    theme = 'classic',
    config,
    failGis = false,
    native = false,
  } = {},
) {
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: true,
    isMobile: width < 500,
    timezoneId: 'Australia/Sydney',
    locale: lang,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  const page = await context.newPage()
  const errors = [],
    api = [],
    calls = [],
    sessions = [],
    requests = [],
    locations = []
  const state = { claims: undefined, failGis, price: 1799, hold: false, config }
  const shots = process.env.QA_OUT || import.meta.dirname
  mkdirSync(shots, { recursive: true })
  const shot = async (name) => {
    await page.waitForTimeout(400) // Vant slide-in animation
    await page.locator('.van-toast:visible').first().waitFor({ state: 'hidden' })
    return page.screenshot({ path: join(shots, name + '.png'), animations: 'disabled' })
  }
  page.setDefaultTimeout(8500)
  page.on('pageerror', (e) => errors.push(e.name))
  page.on('console', (e) => {
    if (e.type() === 'error' && e.text().includes('React')) errors.push(e.text().split('\n')[0].slice(0, 110))
  })
  page.on('response', async (res) => {
    const path = new URL(res.url()).pathname
    if (!path.startsWith('/api/')) return
    calls.push({ path, status: res.status() })
    if (
      ['/api/auth/login', '/api/auth/register', '/api/auth/google', '/api/auth/me'].includes(
        path,
      ) &&
      res.ok()
    ) {
      const data = await res.json().catch(() => null)
      if (data)
        sessions.push({
          path,
          userSeq: data.userSeq,
          googleLinked: data.googleLinked,
          hasPassword: data.hasPassword,
          emailVerified: data.emailVerified,
          newAccount: data.newAccount,
        })
    }
  })
  await page.exposeFunction('testCredential', () =>
    state.claims ? server.token(state.claims) : null,
  )
  await page.addInitScript(
    ({ theme, lang, native }) => {
      if (native) window.CapacitorCustomPlatform = { name: 'android', plugins: {} }
      if (sessionStorage.getItem('initialised')) return
      sessionStorage.setItem('initialised', '1')
      localStorage.setItem('expense-tracker.locale', lang)
      localStorage.setItem('et.guest.theme', JSON.stringify(theme))
    },
    { theme, lang, native },
  )
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.href === 'https://accounts.google.com/gsi/client') {
      requests.push('gis')
      if (state.failGis) return route.abort()
      return route.fulfill({
        contentType: 'application/javascript',
        body: '(' + gisDouble.toString() + ')()',
      })
    }
    if (url.origin !== root) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    api.push(url.pathname)
    if (url.pathname === '/api/auth/config' && state.config)
      return route.fulfill({ json: state.config })
    if (url.pathname === '/api/fuel-prices/nearby') {
      locations.push(url.pathname)
      const price = state.price
      if (state.hold) await state.hold
      return route.fulfill({
        json: {
          fuelType: url.searchParams.get('fuelType'),
          fetchedAt: new Date().toISOString(),
          stale: false,
          stations: [
            { name: 'Test Fuel', address: '1 Road, Griffith NSW 2680', priceTenths: price },
          ],
        },
      })
    }
    return route.continue()
  })
  await page.goto(root + '/app')
  await page.locator('[data-today=timeline]').waitFor()
  const google = page.locator('[data-mock=gis]:visible')
  const panel = page.locator('.auth-sheet:visible')
  const account = page.locator('.account-page:visible')
  const home = () => page.locator('[data-nav=dashboard]').click()
  const more = () => page.locator('[data-nav=more]').click()
  const openAuth = async (register = false) => {
    await more()
    await page
      .locator('.et-settings .et-actions button')
      .nth(register ? 1 : 0)
      .click()
    await panel.waitFor()
  }
  const openAccount = async () => {
    await more()
    await page.locator('[data-open=account]').click()
    await account.locator('#account-profile-title').waitFor()
  }
  const closeAccount = async () => {
    await account.locator('.account-page__header button').click()
    await account.waitFor({ state: 'hidden' })
  }
  const signout = async () => {
    if (!(await account.isVisible())) await openAccount()
    await account.locator('.account-page__signout').click()
    await page.locator('[data-today=timeline]').waitFor()
    assert.equal(
      await page.evaluate(() => localStorage.getItem('expense-tracker.session') === null),
      true,
    )
  }
  const check = async () => {
    const issues = await page.evaluate(() => {
      const problems = []
      for (const el of document.querySelectorAll(
        '.auth-sheet,.account-page,.google-button,.account-card-block',
      )) {
        if (!el.clientWidth) continue
        if (el.scrollWidth > el.clientWidth + 2) problems.push(el.className)
      }
      if (document.documentElement.scrollWidth > window.innerWidth + 1) problems.push('viewport')
      if (document.querySelector('button button,a button,button a')) problems.push('nesting')
      return problems
    })
    assert.deepEqual(issues, [])
    assert.deepEqual(errors, [])
  }
  const card = (id) => page.locator('[data-today=' + id + ']')
  return {
    state,
    context,
    page,
    shot,
    google,
    openAuth,
    panel,
    account,
    openAccount,
    closeAccount,
    home,
    more,
    signout,
    check,
    card,
    api,
    calls,
    locations,
    sessions,
    requests,
    errors,
  }
}
