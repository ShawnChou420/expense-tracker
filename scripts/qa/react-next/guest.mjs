// /next 訪客流程：分頁、返回鍵、主題、語言、面板、離線與登入過期。API 全部在瀏覽器內攔截。
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { NOW, authConfig, storageFor } from '../react-parity/fixture.mjs'
import { createSuite, openApp, openPage } from './app.mjs'

const app = await openApp()
const { test, finish } = createSuite()
const shots = process.env.QA_OUT
if (shots) mkdirSync(shots, { recursive: true })
const session = JSON.stringify({ token: 'synthetic-token', email: 'member@example.test' })

const guestApi = (path, route) => {
  if (path === '/api/auth/config') return route.fulfill({ json: authConfig })
  if (path === '/api/ready') return route.fulfill({ status: 204 })
  return route.fulfill({ status: 404, json: {} })
}
// 今日頁的卡片全部展開，版面與對比檢查才會看到所有內容
const layout = JSON.stringify(
  ['timeline', 'tasks'].map((id) => ({ id, visible: true, expanded: true })),
)
async function start(options = {}, path = '/next') {
  const opened = await openPage(app, {
    api: guestApi,
    storage: { ...storageFor(options.fixture), 'et.today.v1.guest': layout },
    ...options,
  })
  await opened.page.clock.setFixedTime(new Date(NOW))
  await opened.page.goto(app.base + path)
  return opened
}
const nav = (page, key) => page.locator(`[data-nav=${key}]`)
const current = (page) => page.locator('.et-nav [aria-current=page]').getAttribute('data-nav')
const saved = (page, key) => page.evaluate((name) => localStorage.getItem(name), key)

await Promise.all([
  test('五個分頁切換，返回鍵先回今日再離開', async () => {
    const { page, ctx, issues } = await start()
    for (const key of ['finances', 'journey', 'more']) {
      await nav(page, key).click()
      assert.equal(await current(page), key)
      assert.match(page.url(), new RegExp(`view=${key}`))
    }
    await page.goBack()
    assert.equal(await current(page), 'dashboard')
    await nav(page, 'finances').click()
    await nav(page, 'dashboard').dblclick()
    assert.equal(await current(page), 'dashboard')
    assert.match(page.url(), /\/next$/)
    await page.goBack()
    assert.match(page.url(), /waypoint/)
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  test('直接開啟分頁網址、重新整理都留在同一頁', async () => {
    const { page, ctx, issues } = await start({}, '/next?view=journey')
    await nav(page, 'journey').waitFor()
    assert.equal(await current(page), 'journey')
    await page.reload()
    await nav(page, 'journey').waitFor()
    assert.equal(await current(page), 'journey')
    await page.goBack()
    assert.equal(await current(page), 'dashboard')
    await page.goto(app.base + '/next/?view=unknown')
    await nav(page, 'journey').waitFor()
    assert.equal(await current(page), 'dashboard')
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  test('面板：關閉鈕、Esc、背景、返回鍵都能關，焦點回到原按鈕', async () => {
    const { page, ctx, issues } = await start()
    const sheet = page.locator('dialog[data-sheet=add]')
    const closers = {
      button: () => sheet.locator('.et-sheet-title .et-square').dblclick(),
      escape: () => page.keyboard.press('Escape'),
      backdrop: () => page.mouse.click(195, 40),
      back: () => page.goBack(),
    }
    for (const [name, close] of Object.entries(closers)) {
      await nav(page, 'add').click()
      await sheet.waitFor()
      await close()
      await sheet.waitFor({ state: 'detached' })
      assert.equal(await current(page), 'dashboard', name)
      assert.equal(await page.evaluate(() => document.activeElement?.dataset.nav), 'add', name)
    }
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  test('登入面板開隱私說明再返回，已輸入的 Email 還在', async () => {
    const { page, ctx, issues } = await start()
    await nav(page, 'more').click()
    await page.locator('.et-settings .et-actions .et-primary').click()
    const auth = page.locator('dialog[data-sheet=auth]')
    await auth.locator('input[type=email]').fill('someone@example.test')
    await auth.locator('.next-inline-link').click()
    await page.locator('dialog[data-sheet=privacy]').waitFor()
    await page.goBack()
    await page.locator('dialog[data-sheet=privacy]').waitFor({ state: 'detached' })
    assert.equal(await auth.locator('input[type=email]').inputValue(), 'someone@example.test')
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  test('五種主題可套用，重新整理保留，Vue 版同步', async () => {
    const { page, ctx, issues } = await start()
    for (const theme of ['passport', 'minimal', 'adventure', 'rpg', 'classic']) {
      await page.locator('.et-head-tools button').nth(1).click()
      await page.locator(`[data-choice=${theme}]`).click()
      await page.locator('[data-testid=apply-theme]').click()
      await page.locator('dialog').waitFor({ state: 'detached' })
      assert.equal(await page.locator('html').getAttribute('data-theme'), theme)
      if (shots) {
        await page.locator('.next-toast[data-show=true]').waitFor({ state: 'hidden' })
        await page.screenshot({ path: join(shots, `theme-${theme}.png`) })
      }
      if (theme === 'rpg') {
        await page.reload()
        await nav(page, 'add').waitFor()
        assert.equal(await page.locator('html').getAttribute('data-theme'), 'rpg')
        const old = await ctx.newPage()
        await old.goto(app.base + '/app')
        await old.locator('.et-board.is-dashboard').waitFor()
        assert.equal(await old.locator('html').getAttribute('data-theme'), 'rpg')
        await old.close()
      }
    }
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  test('五種主題的文字對比至少 4.5:1', async () => {
    const low = []
    for (const theme of ['classic', 'passport', 'minimal', 'adventure', 'rpg']) {
      const { page, ctx } = await start({ fixture: { theme } })
      const measure = async (label) => {
        const found = await page.evaluate(() => {
          const pen = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
          const over = (color, base) => {
            pen.fillStyle = `rgb(${base})`
            pen.fillRect(0, 0, 1, 1)
            pen.fillStyle = color
            pen.fillRect(0, 0, 1, 1)
            return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3)
          }
          const light = (rgb) => {
            const [r, g, b] = rgb.map((v) => {
              const c = v / 255
              return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
            })
            return 0.2126 * r + 0.7152 * g + 0.0722 * b
          }
          const layers = (el) => {
            const out = []
            for (let at = el; at; at = at.parentElement) {
              const style = getComputedStyle(at)
              // 由上而下：線性漸層的色標、底色。放射狀漸層只是局部裝飾，不列入
              for (const image of style.backgroundImage.match(
                /(?<!-)linear-gradient\((?:[^()]|\([^()]*\))*\)/g,
              ) || [])
                out.push(image.match(/(?:rgba?|color|oklch)\([^)]*\)/g) || ['transparent'])
              out.push([style.backgroundColor])
            }
            return out.reverse()
          }
          const out = []
          for (const el of document.querySelectorAll('.et-page *, .et-nav *, dialog *')) {
            const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())
            if (!own || !el.checkVisibility() || el.closest('.et-scene, :disabled, [aria-hidden=true]')) continue
            // 漸層取每個色標都算一次，留最差的
            let bases = [[255, 255, 255]]
            for (const colors of layers(el))
              bases = bases.flatMap((base) => colors.map((c) => over(c, base))).slice(0, 64)
            const ratio = Math.min(
              ...bases.map((base) => {
                const [a, b] = [light(over(getComputedStyle(el).color, base)), light(base)]
                return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
              }),
            )
            if (ratio < 4.5) out.push(`${ratio.toFixed(2)} ${el.textContent.trim().slice(0, 20)}`)
          }
          return out
        })
        low.push(...found.map((text) => `${theme} ${label} ${text}`))
      }
      // 換頁的顏色過場結束後再量
      const settle = () =>
        page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)))
      for (const view of ['dashboard', 'finances', 'more']) {
        await nav(page, view).click()
        await settle()
        await measure(view)
      }
      for (const sheet of ['appearance', 'language', 'privacy']) {
        await page.locator(`[data-open=${sheet}]`).click()
        await page.locator('dialog').waitFor()
        await settle()
        await measure(sheet)
        await page.goBack()
        await page.locator('dialog').waitFor({ state: 'detached' })
      }
      await page.locator('.et-settings .et-actions .et-primary').click()
      await page.locator('dialog').waitFor()
      await settle()
      await measure('register')
      await ctx.close()
    }
    assert.deepEqual(low, [])
  }),
  test('四種語言即時切換並保留', async () => {
    const { page, ctx, issues } = await start({}, '/next?view=more')
    const titles = { 'en-AU': 'Me', ja: 'マイページ', ko: '내 정보', 'zh-TW': '我的' }
    for (const [locale, title] of Object.entries(titles)) {
      await page.locator('[data-open=language]').click()
      await page.locator(`[data-locale="${locale}"]`).click()
      await page.locator('dialog').waitFor({ state: 'detached' })
      assert.equal(await page.locator('h1').innerText(), title)
      assert.equal(await page.locator('html').getAttribute('lang'), locale)
      assert.equal(await saved(page, 'expense-tracker.locale'), locale)
    }
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  test('隱藏金額設定會保存', async () => {
    const { page, ctx, issues } = await start()
    const toggle = page.locator('.et-head-tools button').first()
    await toggle.click()
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true')
    assert.equal(await saved(page, 'expense-tracker.hide-amounts'), '1')
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  test('瀏覽 /next 不會改動訪客紀錄', async () => {
    const { page, ctx, issues } = await start()
    const keys = ['et.guest-data.v2', 'et.guestDraft']
    const before = await Promise.all(keys.map((key) => saved(page, key)))
    for (const key of ['finances', 'journey', 'more', 'dashboard']) await nav(page, key).click()
    assert.deepEqual(await Promise.all(keys.map((key) => saved(page, key))), before)
    await nav(page, 'finances').click()
    await page.locator('.next-overview .et-secondary').click()
    await page.locator('.et-board.is-finances .et-cash-title').waitFor()
    assert.match(page.url(), /\/app/)
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  test('連不上後端：保留登入並可重試', async () => {
    let online = false
    const api = (path, route) => {
      if (!online) return route.abort()
      if (path === '/api/auth/me')
        return route.fulfill({ json: { email: 'member@example.test', userSeq: 7, roles: [] } })
      if (path === '/api/life/preferences')
        return route.fulfill({
          json: { catalog: authConfig.themes, theme: 'minimal', timeZone: 'Australia/Sydney' },
        })
      if (path === '/api/dashboard-settings') return route.fulfill({ json: { language: 'ja' } })
      if (path === '/api/salary-rates') return route.fulfill({ json: {} })
      if (/work-records|passengers|trips|expenses|salary-deposits|financial-entries|life\/month/.test(path))
        return route.fulfill({ json: [] })
      if (path === '/api/account')
        return route.fulfill({ json: { email: 'member@example.test', nickname: '小明' } })
      return route.fulfill({ status: 404, json: {} })
    }
    const { page, ctx, issues } = await openPage(app, {
      api,
      storage: { ...storageFor(), 'expense-tracker.session': session },
    })
    await page.goto(app.base + '/next')
    await page.locator('.next-boot .et-primary').waitFor()
    assert.equal(await saved(page, 'expense-tracker.session'), session)
    online = true
    await page.locator('.next-boot .et-primary').click()
    await nav(page, 'more').click()
    await page.getByText('小明').waitFor()
    // 會員的主題與語言以帳號為準，不沿用訪客的選擇
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'minimal')
    assert.equal(await page.locator('html').getAttribute('lang'), 'ja')
    assert.equal(await page.locator('[data-open=admin]').count(), 0)
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  test('登入已過期：清除登入、提示並回到訪客', async () => {
    const api = (path, route) =>
      path === '/api/auth/me' ? route.fulfill({ status: 401, json: {} }) : guestApi(path, route)
    const { page, ctx, issues } = await openPage(app, {
      api,
      storage: { ...storageFor(), 'expense-tracker.session': session },
    })
    await page.goto(app.base + '/next')
    await page.getByText('登入已過期，請重新登入').waitFor()
    assert.equal(await saved(page, 'expense-tracker.session'), null)
    await nav(page, 'more').click()
    await page.locator('.et-settings .et-actions .et-primary').waitFor()
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  test('註冊需要驗證碼：驗證、倒數、返回與重複帳號提示', async () => {
    const sent = []
    const api = (path, route) => {
      if (path === '/api/auth/config')
        return route.fulfill({
          json: { ...authConfig, emailVerification: true, passwordResetAvailable: true },
        })
      if (path === '/api/auth/email-code') {
        const body = route.request().postDataJSON()
        sent.push(body)
        return body.email.startsWith('used')
          ? route.fulfill({ status: 409, json: { detail: '這個 Email 已經註冊過，請直接登入' } })
          : route.fulfill({ json: { resendAfterSeconds: 60 } })
      }
      return guestApi(path, route)
    }
    const { page, ctx, issues } = await start({ api }, '/next?view=more')
    await page.locator('.et-settings .et-actions .et-primary').click()
    const auth = page.locator('dialog[data-sheet=auth]')
    const submit = auth.locator('[type=submit]')
    await auth.getByText('我們會寄驗證碼到你的信箱。').waitFor()
    await submit.click()
    await auth.locator('[role=alert]').waitFor()
    await auth.locator('input[type=email]').fill('new@example.test')
    await auth.locator('input[type=password]').fill('short')
    await submit.click()
    assert.equal(sent.length, 0, '規則不符時不可寄信')
    await auth.locator('input[type=password]').fill('Synthetic-1a')
    assert.equal(await auth.locator('.next-rules [data-ok=true]').count(), 5)
    await submit.click()
    await auth.locator('.next-code').fill('12ab34')
    assert.equal(await auth.locator('.next-code').inputValue(), '1234')
    assert.ok(await auth.getByText(/秒後可重新寄送/).isDisabled())
    if (shots) await page.screenshot({ path: join(shots, 'auth-code.png') })
    await auth.locator('.et-sheet-title .et-square').first().click()
    await auth.locator('input[type=email]').fill('used@example.test')
    await submit.click()
    await auth.locator('[role=alert] button').click()
    await auth.getByRole('heading', { name: '登入帳號' }).waitFor()
    assert.equal(await auth.locator('input[type=email]').inputValue(), 'used@example.test')
    assert.deepEqual(
      sent.map((row) => row.purpose),
      ['REGISTER', 'REGISTER'],
    )
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  ...[320, 390, 1280].map((width) =>
    test(`${width} 寬：四種語言沒有水平溢出，按鈕至少 44px`, async () => {
      for (const locale of ['zh-TW', 'en-AU', 'ja', 'ko']) {
        const { page, ctx, issues } = await start({
          fixture: { locale },
          viewport: { width, height: 760 },
        })
        const measure = async (label) => {
          const bad = await page.evaluate(() => {
            const out = []
            const doc = document.documentElement
            if (doc.scrollWidth > doc.clientWidth) out.push('整頁溢出')
            for (const el of document.querySelectorAll('dialog, dialog *, .et-page *, .et-nav *'))
              if (
                el.clientWidth &&
                el.scrollWidth > el.clientWidth + 1 &&
                !el.closest('.et-scene, .et-dot, svg, input')
              )
                out.push('溢出 ' + el.className)
            for (const el of document.querySelectorAll('button:not(.next-inline-link)')) {
              const { height, width } = el.getBoundingClientRect()
              if (height && height < 43.5) out.push(`按鈕高 ${height} ${el.innerText}`)
              if (width && width < 43.5) out.push(`按鈕寬 ${width} ${el.innerText}`)
            }
            return out
          })
          assert.deepEqual(bad, [], `${locale} ${label}`)
          if (shots) await page.screenshot({ path: join(shots, `${width}-${locale}-${label}.png`) })
        }
        for (const view of ['dashboard', 'finances', 'journey', 'more']) {
          await nav(page, view).click()
          await measure(view)
        }
        for (const sheet of ['appearance', 'language', 'privacy']) {
          await page.locator(`[data-open=${sheet}]`).click()
          await page.locator('dialog').waitFor()
          await measure(sheet)
          await page.goBack()
          await page.locator('dialog').waitFor({ state: 'detached' })
        }
        await page.locator('.et-settings .et-actions .et-primary').click()
        await page.locator('dialog').waitFor()
        await measure('register')
        assert.deepEqual(issues, [])
        await ctx.close()
      }
    }),
  ),
])
await app.close()
finish()
