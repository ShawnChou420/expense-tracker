import assert from 'node:assert/strict'
import { openBrowser, visit } from './fixtures.mjs'
const browser = await openBrowser()
const expected = ['timeline', 'fuel', 'savings', 'tasks', 'tools']
try {
  const { page, context, requests, problems } = await visit(browser)
  const card = (id) => page.locator('[data-today=' + id + ']')
  const title = (id) => card(id).locator('h2 button')
  const sheet = page.locator('[data-sheet=home]')
  const order = () =>
    page
      .locator('.et-board:not(.is-preview) [data-today]')
      .evaluateAll((els) => els.map((e) => e.dataset.today))
  const count = () => requests.filter((url) => url.includes('/fuel-prices')).length
  const waitHome = () => page.waitForSelector('[data-today=timeline] h2')
  const clickTool = async (id) => {
    await waitHome()
    if ((await title('tools').getAttribute('aria-expanded')) === 'false')
      await title('tools').click()
    await page.locator('[data-tool=' + id + ']').click()
  }
  const edit = () => page.locator('.edit-home').click()
  const save = () => sheet.locator('.et-primary').click()
  const cancel = () => sheet.locator('.et-secondary').click()
  const reset = () => sheet.getByText('恢復預設').click()
  const hide = (id) => sheet.locator('[data-card=' + id + '] [role=switch]').click()
  const prices = () => page.locator('.fuel-summary').filter({ hasText: '179.9' }).waitFor()
  const change = async () => {
    await edit()
    await sheet.locator('[data-card=savings] button').nth(1).click()
    await hide('fuel')
  }
  await prices()
  assert.deepEqual(await order(), expected)
  assert.equal(await page.locator('.et-event').count(), 3)
  await page.locator('.expand-events').click()
  assert.equal(await page.locator('.et-event').count(), 6)
  await page.locator('.expand-events').click()
  await title('timeline').press('Enter')
  assert.equal(await title('timeline').getAttribute('aria-expanded'), 'false')
  await title('timeline').press('Space')
  assert.equal(await title('timeline').getAttribute('aria-expanded'), 'true')
  await title('fuel').click()
  assert.equal(count(), 1)
  await title('savings').click()
  assert.match(await card('savings').innerText(), /3,?400/)
  const eye = page.locator('.et-head-tools [aria-pressed]')
  await eye.click()
  for (let i = 0; i < 2; i++) {
    for (const id of ['fuel', 'savings']) {
      const txt = await card(id).textContent()
      assert.doesNotMatch(txt, /179\.9|182\.5|183\.9|2\.6¢|68%|3,?400|5,?000/)
      assert.match(txt, /••/)
      if (!i) await title(id).click()
    }
  }
  await eye.click()
  await card('tasks').locator('.card-heading .et-link').click()
  const input = card('tasks').locator('input')
  assert.equal(await input.evaluate((el) => document.activeElement === el), true)
  await input.fill('帶水壺')
  await title('tasks').click()
  await title('tasks').click()
  assert.equal(await input.inputValue(), '帶水壺')
  await input.press('Enter')
  await card('tasks').getByText('帶水壺').click()
  assert.equal(await card('tasks').locator('[aria-checked=true]').count(), 1)
  await card('tasks').locator('.feelings button').first().click()
  await card('tasks').locator('.feelings [aria-pressed=true]').waitFor()
  await title('tasks').click()
  assert.match(await title('tasks').innerText(), /未完成 2 件/)
  await title('savings').click()
  await card('savings').locator('.et-goal').click()
  await page.locator('[data-sheet=goals] .et-sheet-title button').click()
  await change()
  await cancel()
  assert.deepEqual(await order(), expected)
  await change()
  await save()
  assert.deepEqual(await order(), ['timeline', 'savings', 'tasks', 'tools'])
  const before = count()
  await page.reload()
  await waitHome()
  assert.equal(count(), before)
  assert.deepEqual(await order(), ['timeline', 'savings', 'tasks', 'tools'])
  assert.equal(await title('savings').getAttribute('aria-expanded'), 'true')
  await card('tools').locator('.card-heading .et-link').click()
  await reset()
  await cancel()
  assert.deepEqual(await order(), ['timeline', 'savings', 'tasks', 'tools'])
  await edit()
  for (const row of ['savings', 'tasks']) await hide(row)
  await save()
  assert.deepEqual(await order(), ['timeline', 'tools'])
  await edit()
  await reset()
  await save()
  assert.deepEqual(await order(), expected)
  await prices()
  await page.locator('.et-date-line button').first().click()
  assert.match(await title('fuel').innerText(), /目前油價/)
  await page.locator('.et-return').click()
  const beforePreview = requests.length
  const layout = () => page.evaluate(() => localStorage.getItem('et.today.v1.guest'))
  const oldLayout = await layout()
  await page.locator('.et-head-tools button').last().click()
  await page
    .locator('[data-sheet=appearance] .is-preview [data-today=fuel]')
    .waitFor({ state: 'attached' })
  await page.locator('[data-choice=rpg]').click()
  assert.equal(requests.length, beforePreview)
  assert.equal(await layout(), oldLayout)
  await page.locator('[data-sheet=appearance] .et-actions .et-primary').click()
  await page.waitForSelector('html[data-theme=rpg]')
  assert.equal(await layout(), oldLayout)
  console.log(
    'timeline, keyboard, privacy, drafts, task, mood, goals, editor, persistence, historical date and isolated preview passed',
  )

  for (const id of [
    'today-shift',
    'weekly-pay',
    'weekly-budget',
    'pending-fares',
    'daily-quote',
    'today-tasks',
    'mood-journal',
    'weekly-balance',
    'visa-progress',
    'tax-progress',
    'advanced',
  ]) {
    await clickTool(id)
    const module = page.locator('[data-report="' + id + '"]')
    await module.waitFor()
    const box = await module.boundingBox()
    assert.ok(box.height > 0 && box.y < 450 && box.y >= -10, id + ' at ' + JSON.stringify(box))
    assert.equal(await module.evaluate((el) => el === document.activeElement), true, id + ' focus')
    console.log('report', id, 'height', box.height, 'at', box.y)
    await page.locator('[data-nav=dashboard]').click()
  }
  for (const [id, selector] of Object.entries({
    payroll: '.payroll-page',
    ledger: '.finances-page',
    trips: '.trip-page',
    shopping: '.shopping-page',
    'quick-actions': '[data-sheet=add]',
    rates: '.van-popup:visible',
    'work-setup': '.van-popup:visible',
    'latest-payslip': '.van-popup:visible',
    'change-currency': '.van-picker:visible',
  })) {
    await clickTool(id)
    try {
      await page.locator(selector).first().waitFor({ timeout: 3000 })
    } catch (e) {
      console.log(
        'check selector',
        id,
        await page
          .locator('.app-page:visible, .van-popup:visible')
          .evaluateAll((els) => els.map((e) => e.className)),
        (await page.locator('body').innerText()).slice(0, 150),
      )
      throw e
    }
    console.log('opened', id)
    await page.reload()
  }
  assert.deepEqual(problems, [])
  await context.close()
  const blank = await visit(browser, { seed: false, query: false })
  const p = blank.page
  assert.match(await p.locator('body').innerText(), /今天還沒有紀錄/)
  assert.match(await p.locator('body').innerText(), /設定存款目標/)
  assert.match(await p.locator('body').innerText(), /輸入郵遞區號查油價/)
  assert.equal(blank.requests.filter((url) => url.includes('fuel-prices')).length, 0)
  await p.locator('[data-today=fuel] h2 button').click()
  const postcode = p.locator('.fuel-card input')
  await postcode.fill('3000')
  await postcode.press('Enter')
  await p.locator('.fuel-card__error').filter({ hasText: 'NSW' }).waitFor()
  await p.locator('.fuel-card__buttons button').last().click()
  await postcode.fill('2680')
  await postcode.press('Enter')
  await p.locator('.fuel-card__list li').first().waitFor()
  assert.equal(blank.requests.filter((url) => url.includes('fuel-prices')).length, 1)
  await p.locator('.fuel-card__fuel').last().click()
  await p.locator('.fuel-card__list li').first().waitFor()
  assert.equal(blank.requests.filter((url) => url.includes('fuel-prices')).length, 2)
  await p.locator('.fuel-card__distance').click()
  await p.locator('.fuel-card__error').waitFor({ timeout: 12000 })
  assert.ok(await postcode.isVisible())
  assert.deepEqual(blank.problems, [])
  console.log('empty states, unsupported region, new postcode, grade, GPS denied passed')
} finally {
  await browser.close()
}
