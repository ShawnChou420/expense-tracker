import { themes, openBrowser, visit, check } from './fixtures.mjs'
import assert from 'node:assert/strict'
const browser = await openBrowser()
const layouts = [],
  errors = []
let passed = 0
const widths = [320, 390, 430, 1280]
const langs = ['zh-TW', 'en-AU', 'ja', 'ko']
const snap = (page, name, fullPage = false) =>
  page.screenshot({ path: import.meta.dirname + '/' + name + '.png', fullPage })
async function run(width, theme, lang, large) {
  const spec = [width, theme, lang, large]
  const { page, context, requests, problems } = await visit(browser, { width, theme, lang, large })
  const verify = async (state) => {
    const issues = await check(page)
    if (issues.length) layouts.push([spec, state, issues])
    assert.equal(await page.locator('html').getAttribute('data-theme'), theme)
    assert.equal(await page.locator('html').getAttribute('lang'), lang)
  }
  try {
    const header = (id) => page.locator('[data-today=' + id + '] h2 button')
    await page.locator('.fuel-summary').filter({ hasText: '179.9' }).waitFor()
    assert.equal(await page.locator('.et-event').count(), 3)
    assert.equal(await page.locator('[data-today]').count(), 5)
    assert.equal(
      await page
        .locator('button[aria-expanded][aria-controls]')
        .evaluateAll((els) =>
          els.every((el) => document.getElementById(el.getAttribute('aria-controls')) !== null),
        ),
      true,
    )
    await verify('overview')
    if (width === 390 && lang === 'zh-TW') {
      const y = await header('fuel').evaluate((el) => el.getBoundingClientRect().bottom)
      console.log('fuel summary ends', theme, y)
      assert.ok(
        y <= (await page.locator('.et-nav').evaluate((el) => el.getBoundingClientRect().top)),
        'fuel price on first screen',
      )
      await snap(page, theme + '-overview')
      await header('timeline').click()
      await page.evaluate(() => scrollTo(0, 0))
      await snap(page, theme + '-collapsed')
      await header('timeline').click()
    }
    await header('fuel').click()
    assert.equal(await page.locator('.fuel-card__list li').count(), 3)
    assert.equal(requests.filter((x) => x.includes('/fuel-prices')).length, 1)
    assert.ok(
      (await page.locator('.fuel-card__nav').first().getAttribute('href')).startsWith(
        'https://www.google.com/maps/dir/?api=1&destination=',
      ),
    )
    await verify('fuel')
    if (width === 390 && lang === 'zh-TW') {
      await page
        .locator('[data-today=fuel]')
        .evaluate((el) => scrollTo(0, el.getBoundingClientRect().top + scrollY - 16))
      await snap(page, theme + '-fuel')
    }
    await header('tasks').click()
    await header('savings').click()
    await header('tools').click()
    await verify('tasks, savings, tools')
    if (width === 390 && lang === 'zh-TW') {
      await page
        .locator('[data-today=tools]')
        .evaluate((el) => scrollTo(0, el.getBoundingClientRect().top + scrollY - 16))
      await snap(page, theme + '-tools')
    }
    await page.locator('.edit-home').click()
    await page.locator('[data-sheet=home]').waitFor()
    await page.waitForTimeout(70)
    await verify('editor')
    if (width === 390 && lang === 'zh-TW') await snap(page, theme + '-editor')
    assert.deepEqual(problems, [])
    passed++
  } catch (e) {
    console.log('FAIL', spec, e.message, problems)
    errors.push([spec, e.message, problems])
    await snap(page, 'fail-' + passed)
  } finally {
    await context.close()
  }
}
try {
  for (const theme of themes) {
    for (const lang of langs) {
      for (const width of widths) await run(width, theme, lang, false)
      await run(320, theme, lang, true)
    }
    console.log('finished', theme, passed, 'total')
    if (errors.length > 2) break
  }
  console.log('complete', passed, 'layout problems', layouts.length, 'errors', errors.length)
  if (layouts.length) console.log('layout examples', JSON.stringify(layouts.slice(0, 5)))
  assert.equal(errors.length, 0)
  assert.equal(layouts.length, 0)
} finally {
  await browser.close()
}
