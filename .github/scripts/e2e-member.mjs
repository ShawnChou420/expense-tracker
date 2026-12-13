// 會員端對端流程（真實後端＋PostgreSQL）。任何一步失敗就以非 0 結束，讓 CI 失敗。
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(join(process.cwd(), 'package.json'))
const { chromium } = require('playwright')

const outDir = process.env.OUT_DIR || 'e2e-screenshots'
const fixtureDir = process.env.FIXTURE_DIR
const url = (process.env.APP_URL || 'http://127.0.0.1:4174') + '/app'
mkdirSync(outDir, { recursive: true })

const email = `e2e-${Date.now()}@example.com`
let password = 'E2e-pas1' // 8 個字元：最短長度，含大小寫、數字、符號
const mailApi = process.env.MAILPIT_URL || 'http://127.0.0.1:8025'

// 從測試用的 Mailpit 取得最新一封寄給 email 的驗證碼
async function latestCode(subjectPrefix) {
  for (let i = 0; i < 30; i++) {
    const res = await fetch(`${mailApi}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
    const data = await res.json()
    const message = (data.messages || []).find((m) => m.Subject.startsWith(subjectPrefix))
    if (message) {
      const code = message.Subject.match(/(\d{6})$/)?.[1]
      if (code) return code
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`沒有收到「${subjectPrefix}」的驗證信`)
}
async function clearMailbox() {
  await fetch(`${mailApi}/api/v1/messages`, { method: 'DELETE' })
}
const result = {}

const browser = await chromium.launch()
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  locale: 'zh-TW',
  timezoneId: 'Australia/Sydney',
})
const page = await context.newPage()
await page.clock.setFixedTime(new Date('2026-11-12T10:00:00+11:00'))
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
let step = 0
const shot = (name) => page.screenshot({ path: join(outDir, `${String(++step).padStart(2, '0')}-${name}.png`) })
async function openTool(key) {
  await page.locator('[data-nav="more"]').click()
  await page.locator('[data-open="' + key + '"]').click()
  if (key === 'stats') await page.locator('.home-header').waitFor()
  if (key === 'payroll') await page.locator('.payroll-page').waitFor()
}
const toastGone = () =>
  page.locator('.van-toast').waitFor({ state: 'hidden', timeout: 6000 }).catch(() => {})
const check = (name, value) => {
  result[name] = value
  if (!value) throw new Error(`檢查失敗：${name}`)
}

async function signIn(mode) {
  await page.locator('[data-nav="more"]').click()
  await page.locator('.et-settings .et-actions .et-secondary').click()
  await page.locator('.auth-sheet').waitFor()
  const switchLabel = mode === 'register' ? '沒有帳號？註冊' : '已有帳號？登入'
  // 只在登入面板裡找切換按鈕：訪客首頁（#83）也有一顆「已有帳號？登入」，
  // 面板開著時它被遮罩蓋住，抓到它會點不到而逾時
  const switcher = page.locator('.auth-sheet').getByRole('button', { name: switchLabel })
  if (await switcher.isVisible()) await switcher.click()
  await page.locator('.auth-sheet input[type=email]').fill(email)
  await page.locator('.auth-sheet input[type=password]').fill(password)
  if (mode === 'register') {
    await clearMailbox()
    await page.getByRole('button', { name: '寄送驗證碼' }).click()
    await page.getByText('驗證碼已寄到').waitFor({ timeout: 15000 })
    await shot('register-code')
    // 先輸入錯誤的驗證碼，應該被擋下
    await page.getByLabel('6 位數驗證碼').fill('000000')
    await page.getByRole('button', { name: '完成註冊' }).click()
    await page.getByText(/驗證碼不正確/).waitFor({ timeout: 10000 })
    result.wrongCodeRejected = true
    await page.getByLabel('6 位數驗證碼').fill(await latestCode('你的註冊驗證碼'))
    await page.getByRole('button', { name: '完成註冊' }).click()
  } else {
    await page.locator('.auth-sheet').getByRole('button', { name: '登入', exact: true }).click()
  }
  await page.locator('.auth-sheet').waitFor({ state: 'hidden', timeout: 15000 })
  await page.waitForTimeout(1500)
  await toastGone()
}

try {
  await page.goto(url, { waitUntil: 'networkidle' })
  await page.waitForTimeout(600)

  // 1. 註冊新會員：沒有任何預設費率
  await signIn('register')
  await page.locator('[data-nav=dashboard]').click()
  await page.getByText('開始設定', { exact: true }).first().waitFor()
  check('memberHeroAsksSetup', await page.locator('.et-board .et-row', {hasText:'設定薪資費率'}).isVisible())
  await shot('member-home-new')

  // 2. 匯入薪資單並同時記錄入帳
  await openTool('payslip')
  await page
    .locator('input[type=file][accept*="pdf"]')
    .setInputFiles(join(fixtureDir, 'sample-payslip.pdf'))
  await page.getByText('確認薪資單內容').waitFor({ timeout: 20000 })
  check('depositCheckedByDefault', await page.getByRole('checkbox', { name: /同時記錄這筆薪資入帳/ }).isChecked().catch(async () =>
    (await page.locator('.payslip__footer .van-checkbox[aria-checked="true"]').count()) > 0,
  ))
  await shot('payslip-review')
  await page.getByRole('button', { name: '確認並保存' }).click()
  await page.getByText('點選常見班別加入').waitFor({ timeout: 10000 })
  check('wizardOpensAtShifts', true)

  // 3. 班別：晚班，週一到週五
  await page.getByRole('button', { name: /^晚班 23:50/ }).click()
  // 每週班表：整週快速設定（預設週一到週五）→ 晚班
  await page.getByRole('button', { name: /整週快速設定/ }).click()
  const daySheet = page.locator('.day-sheet')
  await daySheet.getByRole('button', { name: '晚班', exact: true }).click()
  await daySheet.getByRole('button', { name: '套用到 5 天' }).click()
  await daySheet.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: '下一步', exact: true }).click()
  await page.getByText('以本週為例').waitFor()
  await page.getByRole('radio', { name: '1 次' }).click()
  await shot('wizard-preview')
  await page.getByRole('button', { name: '完成設定' }).click()
  await page.getByText('工作設定完成，現在可以開始預估薪資。').waitFor()
  await page.getByRole('button', { name: '完成', exact: true }).click()
  await page.waitForTimeout(500)

  // 4. 首頁看到最近一期薪資與入帳
  await openTool('stats')
  await page.evaluate(() => window.scrollTo(0, 0))
  await toastGone()
  check('latestPayslipCard', await page.getByText('最近一期薪資').isVisible())
  check('latestNetPay', await page.locator('.latest-pay').getByText('$1,653.00').isVisible())
  await shot('member-home-payslip')

  // 重新整理不會登出：仍是會員，薪資單還在
  await page.reload({ waitUntil: 'networkidle' })
  await openTool('stats')
  await page.getByText('最近一期薪資').waitFor({ timeout: 15000 })
  check('staysSignedInAfterReload', true)

  // 5. 填滿此月：預覽 → 確認
  await openTool('payroll')
  await page.getByRole('button', { name: '填滿此月' }).click()
  await page.getByText(/加入 \d+ 筆紀錄/).waitFor()
  const planned = await page.locator('.fill__list li').count()
  check('monthPreviewHasShifts', planned >= 15)
  await shot('fill-month-preview')
  await page.getByRole('button', { name: /加入 \d+ 筆紀錄/ }).click()
  await page.waitForTimeout(2500) // 等班表寫入後端
  result.monthShifts = planned

  // 6. 登出再登入：設定、薪資單、班表都要還在，且不會出現任何預設費率
  await openTool('stats')
  await openTool('account')
  await page.getByRole('button', { name: '登出' }).click()
  await page.waitForTimeout(1500)
  // 登出後檢查訪客設定，看不到會員資料
  await page.locator('[data-nav=more]').click()
  check('guestAfterLogout', (await page.locator('.et-settings .et-identity').innerText()).includes('訪客模式') && !await page.locator('[data-open=account]').count())
  // 忘記密碼：用驗證碼重設後直接登入
  await page.locator('[data-nav="more"]').click()
  await page.locator('.et-settings .et-actions .et-secondary').click()
  await page.locator('.auth-sheet').waitFor()
  await page.locator('.auth-sheet input[type=email]').fill(email)
  await page.locator('.auth-sheet input[type=password]').fill('wrong-password')
  await page.locator('.auth-sheet').getByRole('button', { name: '登入', exact: true }).click()
  await page.getByRole('button', { name: '忘記密碼？用 Email 重設' }).click()
  await page.locator('.auth-sheet input[type=email]').fill(email)
  await clearMailbox()
  await page.getByRole('button', { name: '寄送驗證碼' }).click()
  await page.getByText('驗證碼已寄到').waitFor({ timeout: 15000 })
  password = 'New-pass9'
  await page.getByLabel('6 位數驗證碼').fill(await latestCode('你的重設密碼驗證碼'))
  await page.locator('.auth-sheet input[type=password]').fill(password)
  await shot('reset-password')
  await page.getByRole('button', { name: '重設密碼並登入' }).click()
  await page.locator('.auth-sheet').waitFor({ state: 'hidden', timeout: 15000 })
  await page.waitForTimeout(1500)
  await openTool('stats')
  await page.locator('.latest-pay').waitFor()
  check('resetPasswordSignedIn', await page.getByText('最近一期薪資').isVisible())
  // 再登出，用新密碼登入
  await openTool('account')
  await page.getByRole('button', { name: '登出' }).click()
  await page.waitForTimeout(1500)
  await signIn('login')
  await openTool('stats')
  await page.locator('.latest-pay').waitFor()
  check('payslipRestored', await page.getByText('最近一期薪資').isVisible())
  await shot('member-home-after-relogin')
  await openTool('payroll')
  const settingsView = page.getByRole('tab', { name: '設定', exact: true })
  if (await settingsView.count()) await settingsView.click()
  await page.locator('.work-setup-card').scrollIntoViewIfNeeded()
  check('payRestored', await page.getByText(/\$30\.00／時/).isVisible())
  check('scheduleRestored', await page.locator('.work-setup-card').getByText(/晚班 23:50–06:00（隔天） · 週一二三四五/).isVisible())
  await shot('payroll-after-relogin')
  const scheduleView = page.getByRole('tab', { name: '班表', exact: true })
  if (await scheduleView.count()) await scheduleView.click()
  await page.getByRole('button', { name: '填滿此月' }).click()
  await page.getByText('沒有需要新增的班表').waitFor()
  check('noDuplicateAfterRelogin', true)
  await page.getByRole('button', { name: '關閉' }).click()
  await page.waitForTimeout(300)

  // 7. 當天面板（#45）：手動輸入時間，不儲存就關閉面板 → 提醒；取消留在面板，儲存後重新整理仍在
  const day = (n) =>
    page.locator('.calendar-wrapper .van-calendar__day').filter({ hasText: new RegExp(`^\\D*${n}(?!\\d)`) }).first()
  const sheet = page.locator('.payroll-day-sheet')
  const times = sheet.locator('.time-text-field input')
  const prompt = page.locator('.unsaved-prompt')
  await day(15).click() // 11/15 週日，沒有班表
  // Phase 4：點日期只更新月曆下方的摘要，不開彈窗；按「新增班表／編輯班表」才開編輯面板
  await page.locator('[data-testid="day-inline-summary"]').getByText('2026-11-15').waitFor()
  check('dateTapNoSheet', !(await sheet.isVisible()))
  await page.locator('[data-testid="day-edit-shift"]').click()
  await sheet.waitFor()
  await page.waitForTimeout(300)
  await times.nth(0).fill('0900')
  await times.nth(0).press('Enter')
  await times.nth(1).fill('17:00')
  await times.nth(1).press('Enter')
  check('manualTimesNormalized', (await times.nth(0).inputValue()) === '09:00' && (await times.nth(1).inputValue()) === '17:00')
  await sheet.locator('.pday__close').click()
  await prompt.getByText('2026-11-15 的修改還沒儲存。').waitFor({ timeout: 5000 })
  await page.waitForTimeout(400)
  await shot('unsaved-prompt')
  await prompt.getByRole('button', { name: '取消' }).click()
  await page.waitForTimeout(400)
  check('promptCancelKeepsSheet', (await sheet.isVisible()) && (await times.nth(1).inputValue()) === '17:00')
  await sheet.locator('.pday__close').click()
  await prompt.getByRole('button', { name: '儲存', exact: true }).click()
  await sheet.waitFor({ state: 'hidden', timeout: 8000 })
  check('promptSaveClosesSheet', true)
  await page.waitForTimeout(2500) // 等班表寫入後端
  await page.reload({ waitUntil: 'networkidle' })
  await openTool('stats')
  await page.getByText('最近一期薪資').waitFor({ timeout: 15000 })
  await openTool('payroll')
  await day(15).click()
  await page.locator('[data-testid="day-edit-shift"]').click()
  await sheet.waitFor()
  await page.waitForTimeout(400)
  check('promptSavePersisted', await sheet.getByText('已排班 · 09:00–17:00').isVisible())
  check('manualTimePersisted', (await times.nth(0).inputValue()) === '09:00' && (await times.nth(1).inputValue()) === '17:00')
  await shot('manual-time-after-reload')

  // Apple Pay 自動記帳（#67、#78）：快速記帳金鑰只能新增支出，正常交易直接入帳（不再待確認），重送不重複
  const api = process.env.API_URL || 'http://127.0.0.1:8080/api'
  const session = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('expense-tracker.session') || 'null'),
  )
  const authed = { Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/json' }
  const issued = await (await fetch(`${api}/quick-entry-token`, { method: 'POST', headers: authed })).json()
  check('quickKeyIssued', /^qe_[A-Za-z0-9]{32}$/.test(issued.token))
  const keyHeaders = { Authorization: `Bearer ${issued.token}`, 'Content-Type': 'application/json' }
  const payment = JSON.stringify({ amount: '$12.50', merchant: 'Woolworths Griffith', card: 'Test Card', date: '2026-11-12' })
  const quick = await fetch(`${api}/quick-expense`, { method: 'POST', headers: keyHeaders, body: payment })
  const quickBody = await quick.json()
  check('quickExpenseCreated', quick.status === 200 && quickBody.duplicate === false)
  const again = await (await fetch(`${api}/quick-expense`, { method: 'POST', headers: keyHeaders, body: payment })).json()
  check('quickExpenseDeduped', again.duplicate === true && again.id === quickBody.id)
  check('quickKeyCannotRead', (await fetch(`${api}/expenses`, { headers: keyHeaders })).status === 401)
  const expenseList = await (await fetch(`${api}/expenses`, { headers: authed })).json()
  const booked = expenseList.find((expense) => expense.id === quickBody.id)
  check(
    'quickExpenseBooked',
    booked?.needsReview === false && booked.amountCents === 1250 && booked.category === 'GROCERIES' && booked.status === 'PAID',
  )
  const ping = await fetch(`${api}/quick-expense/ping`, { headers: keyHeaders })
  check('quickPing', ping.status === 200 && (await ping.json()).ok === true)
  const keyStatus = await (await fetch(`${api}/quick-entry-token`, { headers: authed })).json()
  check('quickKeyStatus', keyStatus.active === true && Boolean(keyStatus.lastUsedAt) && !('token' in keyStatus))
  check('quickLastEntry', Boolean(keyStatus.lastEntryAt))

  await fetch(`${api}/quick-entry-token`, { method: 'DELETE', headers: authed })
  const afterRevoke = await fetch(`${api}/quick-expense`, { method: 'POST', headers: keyHeaders, body: payment })
  check('quickKeyRevoked', afterRevoke.status === 401)
  check('quickPingRevoked', (await fetch(`${api}/quick-expense/ping`, { headers: keyHeaders })).status === 401)

  // 以下用重新發的金鑰（每把金鑰每分鐘最多 10 次，和上面分開計算）
  const issued2 = await (await fetch(`${api}/quick-entry-token`, { method: 'POST', headers: authed })).json()
  const key2Headers = { Authorization: `Bearer ${issued2.token}`, 'Content-Type': 'application/json' }

  // 真實 PostgreSQL：同一個 transactionId 併發送達只建立一筆（advisory lock ＋ client_id 唯一）
  const txPayment = JSON.stringify({ amount: '$7.80', merchant: 'Gloria Jeans', transactionId: 'e2e-tx-1', date: '2026-11-13' })
  const concurrent = await Promise.all(
    Array.from({ length: 4 }, () => fetch(`${api}/quick-expense`, { method: 'POST', headers: key2Headers, body: txPayment }).then((r) => r.json())),
  )
  const txIds = new Set(concurrent.map((body) => body.id))
  check('quickConcurrentSingle', txIds.size === 1 && concurrent.filter((body) => body.duplicate === false).length === 1)
  const txConflict = await fetch(`${api}/quick-expense`, {
    method: 'POST', headers: key2Headers, body: JSON.stringify({ amount: '$9.99', merchant: 'Gloria Jeans', transactionId: 'e2e-tx-1' }),
  })
  check('quickTxConflict', txConflict.status === 409)

  // 個人商家分類規則：記住後同一家店（含分店後綴）自動套用，且優先於關鍵字分類
  const savedRule = await fetch(`${api}/merchant-category-rules`, {
    method: 'PUT', headers: authed, body: JSON.stringify({ merchant: 'Woolworths Griffith', group: 'LIFE', category: 'SHOPPING' }),
  })
  check('merchantRuleSaved', savedRule.status === 200)
  const ruled = await (await fetch(`${api}/quick-expense`, {
    method: 'POST', headers: key2Headers, body: JSON.stringify({ amount: '$3.00', merchant: 'WOOLWORTHS 1234', date: '2026-11-14' }),
  })).json()
  const ruledRecord = (await (await fetch(`${api}/expenses`, { headers: authed })).json()).find((expense) => expense.id === ruled.id)
  check('merchantRuleApplied', ruledRecord?.category === 'SHOPPING' && ruledRecord.group === 'LIFE')
  const rules = await (await fetch(`${api}/merchant-category-rules`, { headers: authed })).json()
  check('merchantRuleListed', Array.isArray(rules) && rules.length === 1)
  check('merchantRuleKeyCannotRead', (await fetch(`${api}/merchant-category-rules`, { headers: key2Headers })).status === 401)

  // 設定 V2（真實 PostgreSQL）：一次性配對碼 → 捷徑交換金鑰 → 確認；併發交換只有一個成功，確認後舊金鑰才失效
  const json = { 'Content-Type': 'application/json' }
  const paired = await (await fetch(`${api}/quick-entry/pair`, { method: 'POST', headers: authed })).json()
  check('pairCodeIssued', /^etp_[A-Za-z0-9]{32}$/.test(paired.pairingCode) && Boolean(paired.pairingId))
  check('pairKeepsOldKey', (await fetch(`${api}/quick-expense/ping`, { headers: key2Headers })).status === 200)
  const exchanges = await Promise.all(
    Array.from({ length: 3 }, () =>
      fetch(`${api}/quick-entry/activate`, {
        method: 'POST', headers: json, body: JSON.stringify({ pairingCode: paired.pairingCode, shortcutVersion: '2.0.0' }),
      }).then(async (r) => ({ status: r.status, body: await r.json() })),
    ),
  )
  const winners = exchanges.filter((r) => r.status === 200)
  check('pairExchangeOnce', winners.length === 1 && exchanges.filter((r) => r.status === 400).length === 2)
  const pairedKey = winners[0]?.body.token || ''
  check('pairNoLoginToken', /^qe_[A-Za-z0-9]{32}$/.test(pairedKey) && !JSON.stringify(winners[0]?.body || {}).includes(session.token))
  const pairedHeaders = { Authorization: `Bearer ${pairedKey}`, 'Content-Type': 'application/json' }
  const beforeConfirm = await (await fetch(`${api}/quick-entry/pair/status?pairingId=${paired.pairingId}`, { headers: authed })).json()
  check('pairNotLinkedBeforeConfirm', beforeConfirm.state === 'ACTIVATED' && !('pairingCode' in beforeConfirm))
  check('pairOldKeyUntilConfirm', (await fetch(`${api}/quick-expense/ping`, { headers: key2Headers })).status === 200)
  const confirmed = await fetch(`${api}/quick-entry/confirm`, { method: 'POST', headers: pairedHeaders, body: '{}' })
  check('pairConfirmed', confirmed.status === 200)
  const afterConfirm = await (await fetch(`${api}/quick-entry/pair/status?pairingId=${paired.pairingId}`, { headers: authed })).json()
  check('pairLinked', afterConfirm.state === 'LINKED' && Boolean(afterConfirm.confirmedAt))
  check('pairOldKeyRevoked', (await fetch(`${api}/quick-expense/ping`, { headers: key2Headers })).status === 401)
  const reused = await fetch(`${api}/quick-entry/activate`, {
    method: 'POST', headers: json, body: JSON.stringify({ pairingCode: paired.pairingCode }),
  })
  check('pairCodeSingleUse', reused.status === 400)
  const waiting = await (await fetch(`${api}/quick-entry-token`, { headers: authed })).json()
  check('setupWaiting', waiting.setupState === 'WAITING_FOR_TRANSACTION' && Boolean(waiting.confirmedAt))
  await fetch(`${api}/quick-expense`, {
    method: 'POST', headers: pairedHeaders, body: JSON.stringify({ amount: '$4.20', merchant: 'Coles', date: '2026-11-15' }),
  })
  const verified = await (await fetch(`${api}/quick-entry-token`, { headers: authed })).json()
  check('setupVerified', verified.setupState === 'VERIFIED')
  check('pairedKeyCannotRead', (await fetch(`${api}/expenses`, { headers: pairedHeaders })).status === 401)
  check('pairStatusUnknownId', (await fetch(`${api}/quick-entry/pair/status?pairingId=not-mine`, { headers: authed })).status === 404)
} catch (error) {
  result.error = String(error.message || error).slice(0, 500)
  await shot('error').catch(() => {})
}
result.pageErrors = errors
await browser.close()
writeFileSync(join(outDir, 'result.json'), JSON.stringify(result, null, 2))
console.log(JSON.stringify(result, null, 2))
if (result.error || errors.length) process.exit(1)
