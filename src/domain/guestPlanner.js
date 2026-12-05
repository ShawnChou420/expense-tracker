import { formatLocalDate, parseLocalDate } from './date.js'
import { getIncomeYear } from './incomeYear.js'
import { quickGrossCents } from './quickEstimate.js'
import { getWhmTaxBrackets } from './taxSettings.js'

/**
 * 訪客首頁的「薪資與生活試算」與「存款目標試算」。全部是示意，不寫入正式設定；
 * 正式薪資仍由 useShiftCalculator 依班表與使用者費率計算。金額一律用整數 cents（AUD）。
 */

export const WEEKS_PER_YEAR = 52
/** 六個月以 26 週計 */
export const WEEKS_PER_HALF_YEAR = 26
/** 預估達成週數超過這個值就不再列出日期（約 10 年），避免顯示不合理的日期 */
export const MAX_PROJECTION_WEEKS = 520

/**
 * 年所得套用級距的稅額（cents）。級距依所得年度設定，需以 ATO 公告確認。
 * @param {number} annualCents
 * @param {Array<{ upToCents: number | null, rateBp: number }>} brackets
 */
export function annualTaxCents(annualCents, brackets) {
  if (!(annualCents > 0)) return 0
  let tax = 0
  let lower = 0
  for (const { upToCents, rateBp } of brackets) {
    const upper = upToCents ?? Infinity
    if (annualCents > lower) tax += ((Math.min(annualCents, upper) - lower) * rateBp) / 10000
    if (annualCents <= upper) break
    lower = upper
  }
  return Math.round(tax)
}

/**
 * 每週稅額示意：週薪 × 52 年化後套 WHM 級距，再除回每週。
 * @param {number} weeklyGrossCents
 * @param {string} today YYYY-MM-DD，決定所得年度
 */
export function estimateWeeklyTaxCents(weeklyGrossCents, today) {
  if (!(weeklyGrossCents > 0)) return 0
  const year = getIncomeYear(today)
  const brackets = getWhmTaxBrackets(year?.startYear ?? new Date().getFullYear())
  return Math.round(annualTaxCents(weeklyGrossCents * WEEKS_PER_YEAR, brackets) / WEEKS_PER_YEAR)
}

/**
 * @param {{ rateCents: number, hoursHundredths: number, rentCents: number, livingCents: number }} input
 * @param {string} today
 */
export function summarizePlanner({ rateCents, hoursHundredths, rentCents, livingCents }, today) {
  const grossCents = quickGrossCents(rateCents, hoursHundredths)
  const taxCents = estimateWeeklyTaxCents(grossCents, today)
  const netCents = grossCents - taxCents
  const costCents = rentCents + livingCents
  const weeklyBalanceCents = netCents - costCents
  return {
    grossCents,
    taxCents,
    netCents,
    costCents,
    weeklyBalanceCents,
    monthlyBalanceCents: Math.round((weeklyBalanceCents * WEEKS_PER_YEAR) / 12),
    halfYearBalanceCents: weeklyBalanceCents * WEEKS_PER_HALF_YEAR,
  }
}

/** 預設存款目標（名稱由 i18n 翻譯 `guestHome.goalPresets.<id>`；金額只是建議值，使用者可改） */
export const SAVING_GOAL_PRESETS = Object.freeze([
  { id: 'car', targetCents: 800000 },
  { id: 'travel', targetCents: 500000 },
  { id: 'firstPot', targetCents: 1000000 },
  { id: 'goHome', targetCents: 2000000 },
  { id: 'custom', targetCents: 0 },
])

/**
 * 存款目標試算。永遠不回傳無限值、NaN 或負數週數。
 * @param {{ targetCents: number, currentCents: number, weeklySavingCents: number }} input
 * @param {string} today YYYY-MM-DD
 * @returns {{ status: 'invalid' } | { status: 'reached', percent: 100, remainingCents: 0 }
 *   | { status: 'no-surplus', percent: number, remainingCents: number }
 *   | { status: 'on-track', percent: number, remainingCents: number, weeks: number, date: string | null }}
 */
export function projectSavingGoal({ targetCents, currentCents, weeklySavingCents }, today) {
  if (!Number.isSafeInteger(targetCents) || targetCents <= 0) return { status: 'invalid' }
  const current = Number.isSafeInteger(currentCents) ? Math.max(0, currentCents) : 0
  if (current >= targetCents) return { status: 'reached', percent: 100, remainingCents: 0 }
  const remainingCents = targetCents - current
  const percent = Math.floor((current / targetCents) * 100)
  if (!Number.isSafeInteger(weeklySavingCents) || weeklySavingCents <= 0)
    return { status: 'no-surplus', percent, remainingCents }
  const weeks = Math.ceil(remainingCents / weeklySavingCents)
  const start = parseLocalDate(today)
  let date = /** @type {string | null} */ (null)
  if (start && weeks <= MAX_PROJECTION_WEEKS) {
    start.setDate(start.getDate() + weeks * 7)
    date = formatLocalDate(start)
  }
  return { status: 'on-track', percent, remainingCents, weeks, date }
}
