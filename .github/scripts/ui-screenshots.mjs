// 用 Playwright 截取首頁（訪客模式）並走過主要流程。
// 日期固定在 2026-11-12（雪梨時間），讓前後版本的畫面可以比較。
//
// 新版（after）沒有任何預設費率與班表，所以先走「工作設定」：
// 手動設定費率 → 選班別與工作日 → Smoko 與預覽 → 填滿本週（預覽後確認）。
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(join(process.cwd(), 'package.json'))
const { chromium } = require('playwright')

const outDir = process.env.OUT_DIR || 'ui-screenshots'
const fixtureDir = process.env.FIXTURE_DIR || ''
mkdirSync(outDir, { recursive: true })

const targets = [
  { name: 'before', url: process.env.BEFORE_URL || 'http://127.0.0.1:4173' },
  { name: 'after', url: process.env.APP_URL || 'http://127.0.0.1:4174' },
]
const widths = [
  { name: '320', width: 320, height: 720 },
  { name: '360', width: 360, height: 800 },
  { name: '375', width: 375, height: 812 },
  { name: '390', width: 390, height: 844 },
  { name: '430', width: 430, height: 932 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1280, height: 900 },
]
const report = []

const overflowOf = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
// 彈出視窗內是否有水平溢出（例如設定精靈）
const popupOverflow = (page) =>
  page.evaluate(() =>
    Math.max(
      0,
      ...[...document.querySelectorAll('.van-popup')]
        .filter((el) => el.offsetParent !== null)
        .flatMap((el) => [el, ...el.querySelectorAll('*')])
        .map((el) => el.scrollWidth - el.clientWidth)
        .filter((value) => value > 1 && value < 2000),
    ),
  )
// 薪資頁分段（新版才有）：沒有分段時什麼都不做，前後版本都能跑
async function payrollView(page, name) {
  const view = page.getByRole('tab', { name, exact: true })
  if (await view.count()) await view.click()
}
async function enterAppIfLanding(page) {
  const explore = page.getByRole('button', { name: '先體驗 App' })
  if (await explore.count()) {
    await explore.first().click()
    await page.locator('[data-nav=dashboard], .van-tabbar-item').first().waitFor({ timeout: 20000 })
  }
}
async function tab(page, name) {
  await enterAppIfLanding(page)
  if (!await page.locator('[data-nav=more]').count()) {
    return page.locator('.van-tabbar-item', { hasText: name }).click()
  }
  await page.locator('[data-nav=more]').click()
  const key = name === '日曆' ? 'payroll' : 'stats'
  await page.locator('[data-open=' + key + ']').click()
  await page.locator(key === 'payroll' ? '.payroll-page' : '.home-header').waitFor()
}
const toastGone = (page) =>
  page.locator('.van-toast').waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {})

const browser = await chromium.launch()
for (const target of targets) {
  for (const size of widths) {
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      deviceScaleFactor: 2,
      locale: 'zh-TW',
      timezoneId: 'Australia/Sydney',
    })
    const page = await context.newPage()
    await page.clock.setFixedTime(new Date('2026-11-12T10:00:00+11:00'))
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    // 基準版會無限等候冷啟動。這項工作只測靜態訪客介面，不連正式 API 或匯率服務。
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.origin !== new URL(target.url).origin) return route.abort()
      if (url.pathname === '/api/ready') return route.fulfill({ status: 204 })
      if (url.pathname === '/api/auth/config') return route.fulfill({ json: {} })
      return route.continue()
    })
    await page.goto(target.url, { waitUntil: 'networkidle' })
    await page.waitForTimeout(800)
    const is390 = size.name === '390'
    const checks = {}
    const shot = (name) =>
      page.screenshot({ path: join(outDir, `${target.name}-${size.name}-${name}.png`) })

    if (is390 || size.name === '320') await shot('empty')

    if (target.name === 'before') {
      await tab(page, '日曆')
      await payrollView(page, '本週')
      await page.getByRole('button', { name: '填滿本週' }).click()
      await page.waitForTimeout(500)
      // 基準版本若已有工作設定閘門，關掉彈窗再截首頁
      if (await page.locator('.van-popup:visible').count()) await page.reload({ waitUntil: 'networkidle' })
    } else {
      try {
        await page.goto(target.url + '/app?view=stats', {waitUntil:'networkidle'})
        Object.assign(checks, await guestSetupFlow(page, is390 || size.name === '320' ? shot : null))
        checks.wizardOverflowPx = checks.wizardOverflowPx ?? 0
      } catch (error) {
        checks.error = String(error.message || error).slice(0, 400)
        await shot('error').catch(() => {})
        // 關掉卡住的彈窗，繼續截其他畫面
        await page.reload({ waitUntil: 'networkidle' })
      }
    }

    if (target.name === 'after') {
      await page.locator('[data-nav=dashboard]').click()
      await page.locator('.et-board.is-dashboard').waitFor()
    } else await tab(page, '首頁')
    await page.evaluate(() => window.scrollTo(0, 0))
    await toastGone(page)
    await page.waitForTimeout(500)
    const overflow = await overflowOf(page)
    await page.screenshot({ path: join(outDir, `${target.name}-${size.name}.png`), fullPage: true })
    if (is390) await shot('fold')

    if (target.name === 'after' && is390) {
      try {
        await tab(page, '首頁')
        const advancedToggle = page.getByRole('button', { name: /進階統計/ })
        await advancedToggle.scrollIntoViewIfNeeded()
        if ((await advancedToggle.getAttribute('aria-expanded')) !== 'true') {
          await advancedToggle.click()
          await page.waitForTimeout(1200)
        }
        checks.advancedOpened = await page.locator('#advanced-panel').isVisible()
        await page.evaluate(() => window.scrollTo(0, 0))
        await page.getByRole('button', { name: '新增支出' }).click()
        await page.waitForTimeout(800)
        checks.expenseFormOpened = await page.locator('.van-popup--bottom:visible').count() > 0
        await page.screenshot({ path: join(outDir, 'expense-form.png') })
        for (const key of '25.50') await page.locator('.cash-sheet .keypad').getByRole('button', { name:key, exact:true }).click()
        checks.expenseAmountFirst = (await page.locator('.cash-amount strong').innerText()).includes('25.50')
        // 返回鍵：先關彈窗、留在原分頁；再按一次回首頁（不會直接離開 App）
        await page.goBack()
        await page.waitForTimeout(700)
        checks.backClosesPopup =
          (await page.locator('.van-popup--bottom:visible').count()) === 0 &&
          page.url().startsWith('http://127.0.0.1')
        checks.backStaysOnTab = await page.locator('.expense-page').isVisible()
        // 3.0：支出是「收支」的子頁，返回先回收支，再按一次才回首頁
        await page.goBack()
        await page.waitForTimeout(700)
        checks.backReturnsFinances = await page.locator('.et-board.is-finances').isVisible()
        await page.goBack()
        await page.waitForTimeout(700)
        checks.backReturnsHome = await page.locator('.et-board.is-dashboard').isVisible()
      } catch (error) {
        checks.quickError = String(error.message || error).slice(0, 300)
      }
      if (fixtureDir) checks.payslip = await payslipFlow(page)
      checks.dayEditor = await dayEditorFlow(page)
    }
    report.push({ target: target.name, width: size.width, horizontalOverflowPx: overflow, errors, checks })
    await context.close()
  }
}

// v4：英文 Landing、隱私說明、深層連結 /login，以及「重新整理後訪客資料仍在」
{
  const target = targets.find((item) => item.name === 'after')
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: 'en-AU',
    timezoneId: 'Australia/Sydney',
  })
  const page = await context.newPage()
  await page.clock.setFixedTime(new Date('2026-11-12T10:00:00+11:00'))
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const checks = {}
  const shot = (name) => page.screenshot({ path: join(outDir, `v4-${name}.png`) })
  try {
    await page.goto(target.url + '/app?view=stats', { waitUntil: 'networkidle' })
    await page.waitForTimeout(600)
    checks.landingVisible = await page.locator('.landing').isVisible()
    checks.landingEnglish = /Working in Australia/.test(await page.locator('.landing__title').innerText())
    await shot('landing-en')
    await page.locator('.landing').screenshot({ path: join(outDir, 'v4-landing-en-hero.png') })
    await page.getByRole('button', { name: 'Estimate my weekly pay' }).click()
    await page.waitForTimeout(800)
    checks.ctaFocusesRate = await page.evaluate(() => document.activeElement?.id === 'quick-rate')
    await page.getByRole('button', { name: /Add loadings/ }).click()
    await page.locator('#quick-loading-hours').fill('10')
    await page.locator('#quick-loading-hours').press('Enter')
    await page.getByRole('radio', { name: '+50%' }).click()
    await page.waitForTimeout(300)
    checks.breakdownVisible = await page.locator('.quick-pay__breakdown').isVisible()
    await page.locator('.quick-pay__card').screenshot({ path: join(outDir, 'v4-estimator-en.png') })

    // 重新整理：試算仍保留（保存在這台裝置）
    await page.reload({ waitUntil: 'networkidle' })
    await page.waitForTimeout(600)
    checks.estimateKeptAfterReload = await page.locator('#quick-loading-hours').isVisible()

    // 隱私說明（英文，不應出現中文）
    await page.goto(target.url + '/privacy', {waitUntil:'networkidle'})
    await page.locator('.public-page').waitFor()
    checks.privacyHasNoChinese = !/[\u4e00-\u9fff]/.test(await page.locator('.public-page').innerText())
    await shot('privacy-en')

    // 深層連結：/login 直接打開登入，不是 Not Found
    await page.goto(`${target.url}/login`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(800)
    checks.deepLinkLoginOpens = await page.locator('.auth-sheet').isVisible()
    checks.deepLinkUrlReset = new URL(page.url()).pathname === '/'
    await shot('deep-link-login')
  } catch (error) {
    checks.error = String(error.message || error).slice(0, 400)
    await shot('error').catch(() => {})
  }
  report.push({ target: 'after-v4-en', width: 390, horizontalOverflowPx: await overflowOf(page), errors, checks })
  await context.close()
}
await browser.close()

/**
 * 新訪客：沒有任何費率 → 填滿本週會被擋下 → 手動設定 → 班別 → Smoko → 完成 → 繼續填滿本週。
 * @param {import('playwright').Page} page
 * @param {null | ((name: string) => Promise<unknown>)} shot
 */
async function guestSetupFlow(page, shot) {
  const result = {}
  const capture = async (name) => {
    await page.waitForTimeout(450) // 等彈窗動畫結束
    if (shot) await shot(name)
    result.wizardOverflowPx = Math.max(result.wizardOverflowPx ?? 0, await popupOverflow(page))
  }
  // 1. 新訪客：首頁是雙滑桿快速試算（預設 A$26.44 × 38 小時），手動輸入後即時更新
  result.quickEstimateDefault = (await page.locator('.quick-pay__amount').innerText()).trim() === 'A$1,004.72'
  await page.locator('#quick-rate').fill('31.67')
  await page.locator('#quick-rate').press('Enter')
  await page.locator('#quick-hours').fill('37.5')
  await page.locator('#quick-hours').press('Enter')
  result.quickEstimateTyped = (await page.locator('.quick-pay__amount').innerText()).trim() === 'A$1,187.63'
  if (shot) await shot('guest-quick-estimate')
  await page.getByRole('button', { name: '重設' }).click()
  result.quickEstimateReset = (await page.locator('.quick-pay__amount').innerText()).trim() === 'A$1,004.72'

  // 2. 薪資頁「填滿本週」→ 設定閘門，不會用任何預設費率產生班表
  await tab(page, '日曆')
  await page.waitForTimeout(300)
  if (shot) await shot('payroll-not-configured')
  await payrollView(page, '本週')
  await page.getByRole('button', { name: '填滿本週' }).click()
  await page.getByText('你還沒有設定薪資費率或預設班別').waitFor({ timeout: 5000 })
  result.gateShown = true
  await capture('gate')
  const recordsBefore = await page.locator('.schedule-pay').count()
  result.noRecordsWithoutSetup = recordsBefore === 0

  // 3. 手動設定費率
  await page.getByRole('button', { name: '手動設定費率' }).click()
  await page.getByText('輸入合約或薪資單上的費率').waitFor({ timeout: 5000 })
  await page.getByPlaceholder('例如 30.00').fill('30')
  await page.getByPlaceholder('例如 15').fill('15')
  await capture('wizard-1-manual')
  await page.getByRole('button', { name: '儲存，下一步' }).click()

  // 4. 班別：晚班＋早班，週一三四五晚班、週二早班（清潔日改在當天標記，不放進每週排班）
  await page.getByText('點選常見班別加入').waitFor({ timeout: 5000 })
  await page.getByRole('button', { name: /^晚班 23:50/ }).click()
  await page.getByRole('button', { name: /^早班 06:00/ }).click()
  // 每週班表：整週快速設定（預設週一到週五）→ 晚班 → 套用
  await page.getByRole('button', { name: /整週快速設定/ }).click()
  await page.locator('.day-sheet__shifts').getByRole('button', { name: '晚班', exact: true }).click()
  await page.getByRole('button', { name: /套用到 \d+ 天/ }).click()
  await page.waitForTimeout(400)
  await capture('wizard-2-shifts')
  if (shot) {
    await page.locator('.setup__body').evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await capture('wizard-2-week')
  }
  await page.getByRole('button', { name: '下一步', exact: true }).click()

  // 5. Smoko 與預覽
  await page.getByText('以本週為例').waitFor({ timeout: 5000 })
  result.previewShifts = await page.locator('.preview__days li:not(.is-off)').count()
  result.previewExcludedFlag = await page.locator('.van-popup').getByText(/未含/).first().isVisible()
  await capture('wizard-3-smoko')
  if (shot) {
    await page.locator('.setup__body').evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await capture('wizard-3-preview')
  }
  await page.getByRole('button', { name: '完成設定' }).click()
  await page.getByText('工作設定完成，現在可以開始預估薪資。').waitFor({ timeout: 5000 })
  await capture('wizard-4-done')

  // 6. 回到原本的「填滿本週」→ 預覽 → 確認
  await page.getByRole('button', { name: '繼續填滿本週' }).click()
  await page.getByText(/加入 \d+ 筆紀錄/).waitFor({ timeout: 5000 })
  await capture('fill-preview')
  result.fillPreviewCount = await page.locator('.fill__list li').count()
  await page.getByRole('button', { name: /加入 \d+ 筆紀錄/ }).click()
  await page.waitForTimeout(600)
  await toastGone(page)
  result.weekRecords = await page.locator('.calendar-wrapper .record-work-day').count()

  // 7. 再按一次填滿本週：已有紀錄的日期不會被覆蓋
  await payrollView(page, '本週')
  await page.getByRole('button', { name: '填滿本週' }).click()
  await page.getByText('沒有需要新增的班表').waitFor({ timeout: 5000 })
  result.noOverwrite = true
  await page.getByRole('button', { name: '關閉' }).click()
  await page.waitForTimeout(300)
  if (shot) {
    await shot('payroll-week')
    await payrollView(page, '班表')
    await page.locator('.van-calendar__selected-day').first().click()
    await page.waitForTimeout(300)
    await shot('day-summary-inline')
    await page.locator('[data-testid="day-edit-shift"]').click()
    await page.waitForTimeout(500)
    await shot('day-sheet')
    await page.locator('.pday__close').click()
    await page.waitForTimeout(400)
    await payrollView(page, '設定')
    await page.locator('.work-setup-card').scrollIntoViewIfNeeded()
    await shot('payroll-configured')
    // 設定完成後，班表段只留一行設定摘要
    await payrollView(page, '班表')
    await page.evaluate(() => window.scrollTo(0, 0))
    result.setupSummary = await page.locator('.work-setup-summary').isVisible()
    await shot('payroll-schedule')
  }
  return result
}

/**
 * 薪資頁單日編輯器（#45）：時間直接輸入、未儲存提醒、資料管理只剩匯出。
 * 重新載入成全新訪客，在當天面板操作 11/15（沒有班表）；不需要費率。實際儲存由 e2e-member 驗證。
 * @param {import('playwright').Page} page
 */
async function dayEditorFlow(page) {
  const result = {}
  const shot = (name) => page.screenshot({ path: join(outDir, `day-editor-${name}.png`) })
  const day = (n) =>
    page.locator('.calendar-wrapper .van-calendar__day').filter({ hasText: new RegExp(`^\\D*${n}(?!\\d)`) }).first()
  const sheet = page.locator('.payroll-day-sheet')
  const times = sheet.locator('.time-text-field input')
  const prompt = page.locator('.unsaved-prompt')
  try {
    await page.evaluate(() => localStorage.clear())
    await page.reload({ waitUntil: 'networkidle' })
    await page.waitForTimeout(600)
    await tab(page, '日曆')
    await toastGone(page)
    await day(15).click()
    await page.waitForTimeout(400)
    // Phase 4：點日期只更新月曆下方摘要，按「新增班表」才開編輯面板
    result.summaryFirst = (await page.locator('[data-testid="day-edit-shift"]').isVisible()) && !(await sheet.isVisible())
    await shot('0-day-summary')
    await page.locator('[data-testid="day-edit-shift"]').click()
    await sheet.waitFor()
    await page.waitForTimeout(300)
    await times.nth(0).fill('900')
    await times.nth(0).press('Enter')
    await times.nth(1).fill('1730')
    await sheet.getByText('→ 17:30').waitFor({ timeout: 3000 })
    result.liveHint = true
    await times.nth(1).scrollIntoViewIfNeeded()
    await shot('1-time-input')
    await times.nth(1).press('Enter')
    result.normalized = (await times.nth(0).inputValue()) === '09:00' && (await times.nth(1).inputValue()) === '17:30'

    // 無效時間：顯示錯誤
    await times.nth(0).fill('25:00')
    await times.nth(0).press('Enter')
    result.invalidShown = await sheet.getByText('請輸入像 17:00 的時間').isVisible()
    await times.nth(0).fill('09:00')
    await times.nth(0).press('Enter')

    // 關閉面板 → 提醒；取消留在面板
    await sheet.locator('.pday__close').click()
    await prompt.getByText('這天還沒儲存').waitFor({ timeout: 3000 })
    await page.waitForTimeout(450)
    await shot('2-unsaved-prompt')
    await prompt.getByRole('button', { name: '取消' }).click()
    await page.waitForTimeout(400)
    result.cancelStays = (await sheet.isVisible()) && (await times.nth(1).inputValue()) === '17:30'
    // 再關一次 → 不儲存 → 面板收起，11/15 沒有被寫入
    await sheet.locator('.pday__close').click()
    await prompt.getByRole('button', { name: '不儲存', exact: true }).click()
    await sheet.waitFor({ state: 'hidden', timeout: 8000 })
    await day(15).click()
    await page.locator('[data-testid="day-edit-shift"]').click()
    await sheet.waitFor()
    await page.waitForTimeout(300)
    result.discardNotSaved = (await sheet.getByText('尚未加入班表').isVisible()) && (await times.nth(1).inputValue()) === ''
    // 沒修改：關閉不提醒
    await sheet.locator('.pday__close').click()
    await sheet.waitFor({ state: 'hidden', timeout: 8000 })
    result.noPromptWhenClean = true

    // 資料管理（設定段）：沒有匯入
    await page.getByRole('tab', { name: '設定', exact: true }).click()
    await page.getByText('打開 匯出備份操作區').click()
    await page.waitForTimeout(400)
    const panel = page.locator('.data-management-collapse')
    await panel.scrollIntoViewIfNeeded()
    result.noImport = !(await panel.innerText()).includes('匯入') && (await panel.locator('input[type=file]').count()) === 0
    await panel.screenshot({ path: join(outDir, 'day-editor-3-data-management.png') })
  } catch (error) {
    result.error = String(error.message || error).slice(0, 400)
    await shot('error').catch(() => {})
  }
  return result
}

// 薪資單匯入：合成的加密 PDF → 錯誤密碼 → 正確密碼 → 確認並保存 → 首頁看到最近一期薪資
async function payslipFlow(page) {
  const result = {}
  const shot = (name) => page.screenshot({ path: join(outDir, `payslip-${name}.png`) })
  try {
    // 訪客會保留紀錄。此測試使用獨立的空白瀏覽器儲存空間。
    await page.evaluate(() => localStorage.clear())
    await page.reload({ waitUntil: 'networkidle' })
    await page.waitForTimeout(600)
    await page.locator('[data-nav=more]').click()
    await page.locator('[data-open=payslip]').click()
    await page.waitForTimeout(600)
    await shot('1-choose')
    await page
      .locator('input[type=file][accept*="pdf"]')
      .setInputFiles(join(fixtureDir, 'sample-payslip-locked.pdf'))
    await page.getByLabel('PDF 密碼').waitFor({ timeout: 15000 })
    await page.getByLabel('PDF 密碼').fill('wrong-password')
    await page.getByRole('button', { name: '解鎖並讀取' }).click()
    await page.getByText('密碼不正確').waitFor({ timeout: 15000 })
    result.wrongPasswordRejected = true
    await page.getByLabel('PDF 密碼').fill('sample1234')
    await page.getByRole('button', { name: '解鎖並讀取' }).click()
    await page.getByText('確認薪資單內容').waitFor({ timeout: 15000 })
    await page.waitForTimeout(400)
    result.netPayShown = await page.getByText('$1,653.00').first().isVisible()
    await shot('2-summary')
    await page.getByRole('tab', { name: '工作費率' }).click()
    await page.waitForTimeout(400)
    await shot('3-rates')
    result.paygLabel = await page.getByText('本期實際預扣比例').first().isVisible()
    await page.getByRole('button', { name: '確認並保存' }).click()
    // 還沒設定班別 → 直接接著打開設定精靈 Step 2
    await page.getByText('點選常見班別加入').waitFor({ timeout: 8000 })
    result.wizardOpenedAtShifts = true
    await toastGone(page)
    await shot('4-wizard-shifts')
    await page.getByRole('button', { name: /^早班 06:00/ }).click()
    // 新版每週班表：整週快速設定（預設週一到週五）→ 早班 → 套用
    await page.getByRole('button', { name: /整週快速設定/ }).click()
    await page.locator('.day-sheet__shifts').getByRole('button', { name: '早班', exact: true }).click()
    await page.getByRole('button', { name: /套用到 \d+ 天/ }).click()
    await page.waitForTimeout(400)
    await page.getByRole('button', { name: '下一步', exact: true }).click()
    await page.getByText('以本週為例').waitFor({ timeout: 5000 })
    await page.getByRole('radio', { name: '1 次' }).click()
    await page.waitForTimeout(300)
    await shot('5-wizard-smoko')
    await page.getByRole('button', { name: '完成設定' }).click()
    await page.getByText('工作設定完成，現在可以開始預估薪資。').waitFor({ timeout: 5000 })
    await page.getByRole('button', { name: '完成', exact: true }).click()
    await page.waitForTimeout(400)
    await tab(page, '首頁')
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForTimeout(500)
    result.latestPayslipCard = await page.getByText('最近一期薪資').isVisible()
    await shot('6-dashboard')
    await page.locator('.latest-pay').screenshot({ path: join(outDir, 'payslip-7-latest-card.png') })
    // 年度稅務預設不在首頁（UI 2.0 Sprint 2）：從「自訂首頁」打開
    const taxHeading = page.getByRole('heading', { name: /年度稅務追蹤/ })
    result.taxHiddenByDefault = (await taxHeading.count()) === 0
    await page.getByRole('button', { name: '自訂首頁' }).click()
    const customize = page.locator('.customize-sheet')
    await customize.waitFor()
    await page.waitForTimeout(400)
    await shot('8a-customize-sheet')
    await customize.locator('.customize__row', { hasText: '年度稅務追蹤' }).locator('.van-switch').click()
    await customize.getByRole('button', { name: '關閉' }).click()
    await customize.waitFor({ state: 'hidden' })
    await taxHeading.scrollIntoViewIfNeeded()
    result.taxBadge = await page.getByText('薪資單 YTD').first().isVisible()
    await shot('8-dashboard-tax')
    // 切換成生活優先：今日班表在最前面
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.getByRole('button', { name: '自訂首頁' }).click()
    await customize.waitFor()
    await customize.getByRole('radio', { name: '生活優先' }).click()
    await page.locator('.van-dialog').getByRole('button', { name: '切換' }).click()
    await page.waitForTimeout(400)
    await customize.getByRole('button', { name: '關閉' }).click()
    await customize.waitFor({ state: 'hidden' })
    await page.evaluate(() => window.scrollTo(0, 0))
    const firstModule = await page.evaluate(() => {
      const items = [...document.querySelectorAll('.home-modules > *')].filter((el) => el.offsetParent !== null || getComputedStyle(el).display === 'contents')
      const flat = items.flatMap((el) => (getComputedStyle(el).display === 'contents' ? [...el.children] : [el]))
      flat.sort((a, b) => Number(getComputedStyle(a).order) - Number(getComputedStyle(b).order))
      return flat[0]?.querySelector('.today-shift, .hero-card') ? flat[0].querySelector('.today-shift, .hero-card').className : flat[0]?.className
    })
    result.lifeModeShiftFirst = String(firstModule).includes('today-shift')
    await shot('8b-dashboard-life-mode')
    await tab(page, '日曆')
    await payrollView(page, '設定')
    await page.locator('.work-setup-card').scrollIntoViewIfNeeded()
    await shot('9-payroll-setup-card')
    result.rateStatusShown = await page.getByText(/薪資單確認/).first().isVisible()
  } catch (error) {
    result.error = String(error.message || error).slice(0, 400)
    await shot('error').catch(() => {})
  }
  return result
}
writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2))
console.log(JSON.stringify(report, null, 2))

// 仍先輸出完整報告與畫面，任何新版操作失敗都讓 CI 明確失敗。
const failedCheck = (checks) => Object.entries(checks).some(([name, value]) => {
  if (value && typeof value === 'object') return failedCheck(value)
  if (/error$/i.test(name) || value === false) return true
  if (name === 'wizardOverflowPx') return value > 1
  if (['previewShifts', 'fillPreviewCount', 'weekRecords'].includes(name)) return value !== 5
  return false
})
const failed = report.filter(row => row.target.startsWith('after') &&
  (row.horizontalOverflowPx > 1 || row.errors.length || failedCheck(row.checks)))
if (failed.length) throw new Error('新版介面回歸失敗，檢查 report.json：' + failed.map(row => row.width).join(', '))
