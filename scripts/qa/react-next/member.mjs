// /next 會員流程：接一次性的本機 PostgreSQL 與後端（見 ../today-google/isolated-app.mjs），不連任何外部服務。
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import {
  RATES,
  entries,
  expenses,
  storageFor,
  trips,
  work,
} from '../react-parity/fixture.mjs'
import { expected } from '../react-parity/expected.mjs'
import { isolated } from '../today-google/isolated-app.mjs'
import { createSuite, openApp, openPage } from './app.mjs'

const SESSION = 'expense-tracker.session'
const newPassword = () => 'Aa1!' + randomBytes(12).toString('hex')

/** 模擬 Google 官方按鈕：按下後交出測試金鑰簽的憑證，由本機後端驗證。 */
function gisDouble() {
  let callback
  window.google = {
    accounts: {
      id: {
        initialize: (options) => (callback = options.callback),
        renderButton(target, options) {
          const button = document.createElement('button')
          button.type = 'button'
          button.dataset.mock = 'gis'
          button.style.cssText = `width:${options.width}px;min-height:44px`
          button.textContent = 'Google（模擬）'
          button.onclick = async () =>
            callback({ credential: await window.testCredential(), state: options.state })
          target.append(button)
        },
      },
    },
  }
}

const { test, finish } = createSuite()
await isolated(async (server) => {
  await server.launch('enabled', true)
  const { apiPort, inbox, call, token } = server
  // 後端 CORS 只允許 localhost:5173；代理會保留瀏覽器的 Origin，所以固定用這個埠
  const app = await openApp({ apiPort, host: 'localhost', port: 5173 })
  const open = async (options) => {
    const opened = await openPage(app, {
      storage: storageFor(),
      gis: `(${gisDouble})()`,
      ...options,
    })
    await opened.page.goto(app.base + '/next?view=more')
    await opened.page.locator('.et-settings').waitFor()
    return opened
  }
  const saved = (page, key) => page.evaluate((name) => localStorage.getItem(name), key)
  const auth = (page) => page.locator('dialog[data-sheet=auth]')
  const openAuth = (page, kind) =>
    page
      .locator(`.et-settings .et-actions .${kind === 'login' ? 'et-secondary' : 'et-primary'}`)
      .click()
  const signedIn = (page) => page.locator('[data-open=sign-out]').waitFor()
  async function fill(page, email, password) {
    await auth(page).locator('input[type=email]').fill(email)
    if (password) await auth(page).locator('input[name=password]').fill(password)
    await auth(page).locator('[type=submit]').click()
  }
  async function mailedCode(email) {
    for (let i = 0; i < 100; i++) {
      const mails = readdirSync(inbox)
        .filter((name) => name.endsWith('.json'))
        .map((name) => JSON.parse(readFileSync(join(inbox, name), 'utf8')))
      const code = mails.find((mail) => mail.to === email && /\b\d{6}\b/.test(mail.text))
      if (code) return code.text.match(/\b\d{6}\b/)[0]
      await delay(100)
    }
    throw Error('沒有收到驗證碼信')
  }

  try {
    await Promise.all([
      test('註冊 → Vue 版已登入 → 登出 → 密碼錯誤 → 登入', async () => {
        const email = 'flow@example.test'
        const password = newPassword()
        const { page, ctx, issues } = await open()
        const guest = await saved(page, 'et.guest-data.v2')
        await openAuth(page, 'register')
        await fill(page, email, password)
        await signedIn(page)
        await page.getByText(email).waitFor()
        assert.ok(await saved(page, SESSION))
        assert.equal(await saved(page, 'et.guest-data.v2'), guest, '訪客紀錄不可被刪除')
        await page.reload()
        await signedIn(page)
        const vue = await ctx.newPage()
        await vue.goto(app.base + '/app?view=more')
        await vue.locator('.et-settings [data-open=account]').waitFor()
        await vue.close()
        await page.locator('[data-open=sign-out]').click()
        await page.locator('.et-settings .et-actions .et-primary').waitFor()
        assert.equal(await saved(page, SESSION), null)
        await openAuth(page, 'login')
        await fill(page, email, 'Wrong-pass-1')
        await auth(page).getByText('Email 或密碼不正確。').waitFor()
        assert.equal(await auth(page).locator('input[type=email]').inputValue(), email)
        await fill(page, email, password)
        await signedIn(page)
        assert.deepEqual(issues, [])
        await ctx.close()
      }),
      test('忘記密碼：信中驗證碼重設後直接登入，舊密碼失效', async () => {
        const email = 'forgot@example.test'
        const before = newPassword()
        const after = newPassword()
        await call('auth/register', { email, password: before })
        const { page, ctx, issues } = await open()
        await openAuth(page, 'login')
        await auth(page).locator('.next-links button').nth(1).click()
        await fill(page, email)
        await auth(page)
          .locator('.next-code')
          .fill(await mailedCode(email))
        await auth(page).locator('input[name=password]').fill(after)
        await auth(page).locator('[type=submit]').click()
        await signedIn(page)
        await call('auth/login', { email, password: before }, 401)
        await call('auth/login', { email, password: after })
        assert.deepEqual(issues, [])
        await ctx.close()
      }),
      test('主題與語言存到帳號，換裝置登入後相同', async () => {
        const email = 'sync@example.test'
        const password = newPassword()
        await call('auth/register', { email, password })
        const first = await open()
        await openAuth(first.page, 'login')
        await fill(first.page, email, password)
        await signedIn(first.page)
        await first.page.locator('[data-open=appearance]').click()
        await first.page.locator('[data-choice=rpg]').click()
        await first.page.locator('[data-testid=apply-theme]').click()
        await first.page.locator('dialog').waitFor({ state: 'detached' })
        const stored = first.page.waitForResponse(
          (res) =>
            res.url().includes('/api/dashboard-settings') && res.request().method() !== 'GET',
        )
        await first.page.locator('[data-open=language]').click()
        await first.page.locator('[data-locale=ja]').click()
        assert.ok((await stored).ok())
        const second = await open()
        await openAuth(second.page, 'login')
        await fill(second.page, email, password)
        await second.page.getByRole('heading', { name: 'マイページ' }).waitFor()
        assert.equal(await second.page.locator('html').getAttribute('data-theme'), 'rpg')
        for (const { ctx, issues } of [first, second]) {
          assert.deepEqual(issues, [])
          await ctx.close()
        }
      }),
      test('Google：新帳號登入；同 Email 已有密碼帳號時改請用密碼', async () => {
        const taken = 'taken@example.test'
        await call('auth/register', { email: taken, password: newPassword() })
        const { page, ctx, issues } = await open()
        let claims = { email: taken }
        await page.exposeFunction('testCredential', () => token(claims))
        await openAuth(page, 'login')
        const google = page.locator('[data-mock=gis]')
        await google.click()
        await auth(page).locator('.next-failure').waitFor()
        assert.equal(await saved(page, SESSION), null)
        claims = { email: 'google@example.test', sub: 'subject-google-new' }
        await google.click()
        await signedIn(page)
        await page.getByText('google@example.test').waitFor()
        assert.deepEqual(issues, [])
        await ctx.close()
      }),
      test('今日頁：會員金額和 Vue 版、計算結果相同，確認工時與待辦存進後端', async () => {
        const email = 'today@example.test'
        const password = newPassword()
        const { token: session } = await call('auth/register', { email, password })
        const put = (path, body) => call(path, body, 200, session, 'PUT')
        await put('salary-rates', { ...RATES.confirmedLoadingRates, ...RATES, confirmedLoadingRates: undefined })
        const { passengers } = JSON.parse(storageFor()['et.guest-data.v2'])
        for (const row of passengers) await put('passengers/' + row.id, row)
        for (const [path, rows] of Object.entries({ 'work-records': work, expenses, trips, 'financial-entries': entries }))
          for (const row of rows) await put(`${path}/${row.id}`, row)
        // 訪客資料是另一份：登入後不可混在一起
        const { page, ctx, issues } = await open({ storage: storageFor({ theme: 'classic' }) })
        await page.clock.setFixedTime(new Date('2026-11-13T10:00:00+11:00'))
        await openAuth(page, 'login')
        await fill(page, email, password)
        await signedIn(page)
        // 重新載入，讓「今天」用固定的時間
        await page.reload()
        await signedIn(page)
        const figures = async (tab) => ({
          net: await tab.locator('[data-testid=weekly-balance]').innerText(),
          gross: await tab.locator('.et-pair button >> nth=0 >> strong').innerText(),
          spent: await tab.locator('.et-pair button >> nth=1 >> strong').innerText(),
        })
        const vueFigures = async () => {
          const vue = await ctx.newPage()
          await vue.clock.setFixedTime(new Date('2026-11-13T10:00:00+11:00'))
          await vue.goto(app.base + '/app')
          await vue.locator('[data-testid=weekly-balance]').waitFor()
          const result = await figures(vue)
          await vue.close()
          return result
        }
        await page.locator('[data-nav=dashboard]').click()
        await page.locator('[data-testid=weekly-balance]').waitFor()
        const before = await figures(page)
        const cents = (text) => Math.round(Number(text.replace(/[^\d.-]/g, '')) * 100)
        assert.equal(cents(before.net), expected.dashboard.weekNet)
        assert.equal(cents(before.gross), expected.dashboard.weekGross)
        assert.equal(cents(before.spent), expected.dashboard.weekSpent)
        assert.deepEqual(await vueFigures(), before)
        assert.equal(await page.getByText('寄出工作證明').count(), 0, '訪客待辦不可出現')

        await page.locator('.et-date-label input').fill('2026-11-12')
        await page.locator('.et-confirm').click()
        await page.locator('.et-forecast').waitFor({ state: 'detached' })
        await page.locator('.et-confirm').waitFor({ state: 'detached' })
        await page.locator('.next-toast').first().waitFor()
        const rows = await call('work-records', undefined, 200, session)
        const { confirmed, grossPay } = rows.find((row) => row.id === 7)
        assert.deepEqual({ confirmed, grossPay }, { confirmed: true, grossPay: 254.59 })
        assert.deepEqual(await vueFigures(), await figures(page))

        await page.locator('.et-return').click()
        const tasks = page.locator('[data-today=tasks]')
        await tasks.getByRole('button', { name: '新增待辦' }).click()
        await tasks.locator('form input').fill('買防曬')
        await tasks.locator('form input').press('Enter')
        await tasks.getByRole('checkbox', { name: '買防曬' }).click()
        await tasks.getByText('1 / 1 已完成').waitFor()
        await tasks.getByRole('button', { name: '疲累' }).click()
        await tasks.locator('[aria-pressed=true]').waitFor()
        const saved = await call('daily-tasks?date=2026-11-13', undefined, 200, session)
        assert.deepEqual(saved.map((row) => [row.title, row.completed]), [['買防曬', true]])
        const month = await call('life/month?month=2026-11', undefined, 200, session)
        assert.equal(month.find((row) => row.date === '2026-11-13').mood, 'TIRED')
        assert.deepEqual(issues, [])
        await ctx.close()
      }),
      test('在另一個分頁登出後，這頁下一次連線就回到訪客（與 Vue 版相同）', async () => {
        const email = 'tabs@example.test'
        const password = newPassword()
        await call('auth/register', { email, password })
        const { page, ctx, issues } = await open()
        await openAuth(page, 'login')
        await fill(page, email, password)
        await signedIn(page)
        const other = await ctx.newPage()
        await other.goto(app.base + '/next?view=more')
        await other.locator('[data-open=sign-out]').click()
        await other.locator('.et-settings .et-actions .et-primary').waitFor()
        await page.locator('[data-open=language]').click()
        await page.locator('[data-locale=en-AU]').click()
        await page.locator('.et-settings .et-actions .et-primary').waitFor()
        assert.deepEqual(issues, [])
        await ctx.close()
      }),
    ])
  } finally {
    await app.close()
  }
})
finish()
