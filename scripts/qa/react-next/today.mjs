// /next 今日頁的操作：確認工時、待辦、心情、隱藏、失敗重試，以及和 Vue 版共用同一份資料。
import assert from 'node:assert/strict'
import { TODAY, authConfig, storageFor } from '../react-parity/fixture.mjs'
import { createSuite, openApp, openPage } from './app.mjs'

const app = await openApp()
const { test, finish } = createSuite()
const MONEY = /[$¥₩฿₫]\s?\d|[+−-]\s?\d+\.\d\d/

const guestApi = (path, route) => {
  if (path === '/api/auth/config') return route.fulfill({ json: authConfig })
  if (path === '/api/ready') return route.fulfill({ status: 204 })
  return route.fulfill({ status: 404, json: {} })
}
async function start({ now = '2026-11-11T10:00:00+11:00', path = '/next', ...options } = {}) {
  const opened = await openPage(app, { api: guestApi, storage: storageFor(options.fixture), ...options })
  opened.go = async (to) => {
    const page = await opened.ctx.newPage()
    await page.clock.setFixedTime(new Date(now))
    await page.goto(app.base + to)
    await page.locator('[data-testid=weekly-balance]').waitFor()
    return page
  }
  opened.page = await opened.go(path)
  return opened
}
const text = (page, selector) => page.locator(selector).innerText()
const week = async (page) => ({
  net: await text(page, '[data-testid=weekly-balance]'),
  gross: await text(page, '.et-pair button >> nth=0 >> strong'),
  spent: await text(page, '.et-pair button >> nth=1 >> strong'),
})
const pick = async (page, date) => {
  await page.locator('.et-date-label input').fill(date)
  await page.locator('.et-date-label input').dispatchEvent('change')
}
const guestData = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('et.guest-data.v2')))
const tasks = (page) => page.locator('[data-today=tasks]')
const openTasks = (page) => tasks(page).locator('h2 button').click()

await Promise.all([
  test('換日期：前後一天、選日期、回到今天', async () => {
    const { page, ctx, issues } = await start()
    const label = page.locator('.et-date-label')
    await page.locator('.et-date-line > button').first().click()
    assert.match(await label.innerText(), /11月10日/)
    await page.getByText('賣腳踏車').waitFor({ state: 'detached' })
    await page.getByText('加油').waitFor()
    await pick(page, '2026-11-03')
    await page.getByText('賣腳踏車').waitFor()
    await page.locator('.et-return').click()
    assert.match(await label.innerText(), /11月11日/)
    assert.equal(await page.locator('.et-return').count(), 0)
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  test('跨午夜的班：前一天與當天都看得到同一班', async () => {
    const { page, ctx, issues } = await start()
    await pick(page, '2026-11-08')
    const shift = page.locator('.et-event', { hasText: '20:45 – 06:00' })
    assert.equal(await shift.locator('time').innerText(), '20:45')
    await pick(page, '2026-11-09')
    assert.equal(await shift.locator('time').innerText(), '06:00')
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  test('確認工時：預估轉為已確認並存檔，Vue 版金額相同', async () => {
    const { page, go, ctx, issues } = await start({ now: '2026-11-13T10:00:00+11:00' })
    await pick(page, '2026-11-12')
    assert.match(await text(page, '.et-forecast'), /254\.59/)
    await page.locator('.et-confirm').click()
    await page.locator('.et-forecast').waitFor({ state: 'detached' })
    const now = await week(page)
    const saved = (await guestData(page)).work.find((row) => row.id === 7)
    assert.equal(saved.confirmed, true)
    assert.equal(saved.grossPay, 254.59)
    const vue = await go('/app')
    assert.deepEqual(await week(vue), now)
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  test('還沒下班的班不能確認', async () => {
    const { page, ctx, issues } = await start({ now: '2026-11-12T20:00:00+11:00' })
    await page.getByText('上班中').waitFor()
    assert.equal(await page.locator('.et-confirm').count(), 0)
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  test('待辦：新增、勾選、重新整理保留，Vue 版也看得到', async () => {
    const { page, go, ctx, issues } = await start()
    await tasks(page).getByText('未完成 1 件').waitFor()
    await tasks(page).getByRole('button', { name: '新增待辦' }).click()
    const input = tasks(page).locator('form input')
    await input.fill('  買防曬  ')
    await input.press('Enter')
    const row = tasks(page).getByRole('checkbox', { name: '買防曬' })
    await row.waitFor()
    assert.equal(await input.inputValue(), '')
    assert.ok(await input.evaluate((el) => el === document.activeElement), '可以接著輸入下一件')
    await row.click()
    await tasks(page).getByText('2 / 3 已完成').waitFor()
    await page.reload()
    // 展開狀態也要保留
    assert.equal(await row.getAttribute('aria-checked'), 'true')
    const vue = await go('/app')
    await vue.locator('[data-today=tasks]').getByText('買防曬').waitFor()
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  test('心情：選取、再按一次取消，不會清掉日記', async () => {
    const { page, ctx, issues } = await start()
    await openTasks(page)
    const mood = (name) => tasks(page).getByRole('button', { name, exact: true })
    await mood('疲累').click()
    await page.locator('.et-memory', { hasText: '疲累' }).waitFor()
    await mood('疲累').click()
    await tasks(page).locator('[aria-pressed=true]').waitFor({ state: 'detached' })
    const journal = (await guestData(page)).journals.find((row) => row.date === TODAY)
    assert.equal(journal.mood, null)
    assert.match(journal.content, /今天天氣很好/)
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  test('過去的日子只能查看', async () => {
    const { page, ctx, issues } = await start()
    await openTasks(page)
    await pick(page, '2026-11-10')
    await tasks(page).getByText('過去的日子只能查看').waitFor()
    assert.equal(await tasks(page).getByRole('button', { name: '新增待辦' }).count(), 0)
    assert.ok(await tasks(page).getByRole('button', { name: '普通' }).isDisabled())
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  test('隱藏金額：畫面與 HTML 都沒有原始金額、待辦與日記內容', async () => {
    const { page, ctx, issues } = await start({ fixture: { hidden: true } })
    await openTasks(page)
    for (const date of ['2026-11-10', TODAY, '2026-11-12']) {
      await pick(page, date)
      const html = await page.locator('.et-board').evaluate((el) => el.innerHTML.replace(/<svg.*?<\/svg>/gs, ''))
      assert.doesNotMatch(html, MONEY, date)
      assert.doesNotMatch(html, /寄出工作證明|今天天氣很好/, date)
    }
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  test('從 Vue 版改完按返回，今日頁是新資料，之後存檔不會蓋掉', async () => {
    const { page, ctx, issues } = await start()
    await page.locator('.et-pair button').nth(1).click()
    await page.waitForURL(/\/app/)
    await page.locator('.et-board.is-finances').waitFor()
    // 模擬在 Vue 版新增一筆支出
    await page.evaluate((date) => {
      const data = JSON.parse(localStorage.getItem('et.guest-data.v2'))
      data.expenses.push({ ...data.expenses[2], id: 'later', title: '後來加的', date, amountCents: 100 })
      localStorage.setItem('et.guest-data.v2', JSON.stringify(data))
    }, TODAY)
    // Vue 版會先回到它自己的今日，再離開
    for (let i = 0; i < 4 && !page.url().includes('/next'); i++) {
      await page.goBack()
      await page.waitForTimeout(300)
    }
    assert.match(page.url(), /\/next/)
    await page.getByText('後來加的').waitFor()
    await openTasks(page)
    await tasks(page).getByRole('checkbox', { name: '寄出工作證明' }).click()
    await tasks(page).getByText('2 / 2 已完成').waitFor()
    assert.ok((await guestData(page)).expenses.some((row) => row.id === 'later'))
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  test('兩個分頁：一邊修改另一邊更新，而且不會一直重新載入', async () => {
    const { page, go, ctx, issues } = await start()
    const other = await go('/next')
    let loads = 0
    page.on('load', () => loads++)
    await openTasks(other)
    await tasks(other).getByRole('checkbox', { name: '寄出工作證明' }).click()
    await tasks(page).getByText('2 / 2 已完成').waitFor()
    await page.waitForTimeout(1500)
    assert.ok(loads >= 1 && loads <= 2, `重新載入 ${loads} 次`)
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
  test('會員：收支讀取失敗不顯示錯誤金額，可重試；班表沒存成功會提示', async () => {
    const work = JSON.parse(storageFor()['et.guest-data.v2']).work
    const state = { expenses: false, save: false }
    const saved = []
    const api = (path, route) => {
      const method = route.request().method()
      const lists = ['passengers', 'trips', 'salary-deposits', 'financial-entries', 'life/month', 'daily-tasks']
      if (path === '/api/auth/me')
        return route.fulfill({ json: { email: 'member@example.test', userSeq: 7, roles: [] } })
      if (path === '/api/life/preferences')
        return route.fulfill({ json: { catalog: authConfig.themes, theme: null, timeZone: 'Australia/Sydney' } })
      if (path === '/api/dashboard-settings') return route.fulfill({ json: { language: 'zh-TW' } })
      if (path === '/api/salary-rates') return route.fulfill({ json: { ppeAllowance: 12.5, withholdingTaxRate: 0.15 } })
      if (path === '/api/work-records') return route.fulfill({ json: work })
      if (path.startsWith('/api/work-records/') && method === 'PUT') {
        if (!state.save) return route.fulfill({ status: 500, json: { detail: '測試用失敗' } })
        saved.push(route.request().postDataJSON())
        return route.fulfill({ json: {} })
      }
      if (path === '/api/expenses')
        return state.expenses ? route.fulfill({ json: [] }) : route.fulfill({ status: 500, json: {} })
      if (lists.some((name) => path === '/api/' + name)) return route.fulfill({ json: [] })
      return route.fulfill({ status: 404, json: {} })
    }
    const { page, ctx, issues } = await openPage(app, {
      api,
      storage: {
        ...storageFor(),
        'expense-tracker.session': JSON.stringify({ token: 'synthetic-token', email: 'member@example.test' }),
      },
    })
    await page.clock.setFixedTime(new Date('2026-11-13T10:00:00+11:00'))
    await page.goto(app.base + '/next')
    await page.locator('.next-notice[role=alert]').waitFor()
    assert.equal(await page.locator('[data-testid=weekly-balance]').count(), 0)
    state.expenses = true
    await page.locator('.next-notice button').click()
    assert.match(await text(page, '[data-testid=weekly-balance]'), /456\.25/)
    // 訪客的支出不可混進會員畫面
    assert.equal(await page.getByText('電話費').count(), 0)
    await pick(page, '2026-11-12')
    await page.locator('.et-confirm').click()
    await page.locator('.next-notice[role=alert]').waitFor()
    await page.locator('[data-nav=more]').click()
    await page.locator('[data-open=sign-out]').click()
    await page.getByText('還有班次未同步').waitFor()
    await page.locator('.et-settings .et-alert button').first().click()
    await page.locator('[data-nav=dashboard]').click()
    state.save = true
    await page.locator('.next-notice button').click()
    await page.locator('.next-notice').waitFor({ state: 'detached' })
    assert.deepEqual(saved.map((row) => [row.id, row.confirmed, row.grossPay]), [[7, true, 254.59]])
    assert.deepEqual(issues, [])
    await ctx.close()
  }),
])
await app.close()
finish()
