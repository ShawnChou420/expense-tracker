/**
 * 首頁「本週生活費」預算：每週重複使用的生活費上限（AUD 整數 cents），不結轉餘額。
 *
 * 計算口徑（付款日的現金支出）：
 * - 支出有 payments：用各筆 paidAt、amountCents（空陣列＝沒有已付款紀錄）
 * - 舊資料或訪客沒有 payments：單次已付款支出用 paidAt（如有）或 date；週期支出用 paidDates
 * - 已結清、有 convertedAudCents 的外幣支出用帳本鎖定的 AUD 金額；缺換算不當成 A$0，另外計數提示
 * - 排除房租、固定帳單、保險、貸款、投資虧損（BUDGET_EXCLUDED_CATEGORIES）；
 *   預定未付款、收入、車資、TRANSFER（含信用卡還款）本來就不是已付支出，不會進來
 * - Apple Pay 待確認（needsReview）的日常支出照算
 */
import { categorySnapshot, categoryKey } from './customCategories.js'
import { isDateInRange, parseLocalDate } from './date.js'
import { sumCents } from './money.js'
import { getExpenseGroupOfCategory } from './finances.js'

/** 週預算金額範圍：與訪客生活費試算一致（A$0.01–1,000）。設定表單的建議值 A$300 */
export const WEEKLY_BUDGET = Object.freeze({ minCents: 1, maxCents: 100000, suggestedCents: 30000 })

/** 預設不計入生活費預算的支出小類（房租和固定帳單） */
export const BUDGET_EXCLUDED_CATEGORIES = Object.freeze([
  'RENT',
  'UTILITIES',
  'PHONE',
  'FITNESS',
  'LOAN',
  'INVESTMENT_LOSS',
])
/** 整個大類都排除（保險群組） */
export const BUDGET_EXCLUDED_GROUPS = Object.freeze(['INSURANCE'])

/**
 * @param {string} category
 * @param {string} [group] 沒給時依小類推回大類
 */
export function isBudgetCategory(category, group) {
  if (BUDGET_EXCLUDED_CATEGORIES.includes(category)) return false
  const groupId = group || getExpenseGroupOfCategory(category)?.id
  return !BUDGET_EXCLUDED_GROUPS.includes(/** @type {string} */ (groupId))
}

/**
 * 週預算金額驗證：null＝停用；否則必須是範圍內的整數 cents。
 * @param {unknown} value
 * @returns {number | null}
 */
export function normalizeWeeklyBudget(value) {
  if (value === null || value === undefined || value === '') return null
  const cents = Number(value)
  if (
    !Number.isSafeInteger(cents) ||
    cents < WEEKLY_BUDGET.minCents ||
    cents > WEEKLY_BUDGET.maxCents
  )
    throw new Error('weeklyBudget.errors.range')
  return cents
}

/**
 * @typedef {object} BudgetLine
 * @property {string} key 支出 ID ＋ 付款 occurrence，唯一
 * @property {'EXPENSE' | 'FINANCIAL_ENTRY'} sourceType
 * @property {string} sourceId
 * @property {string} date 付款日
 * @property {number} amountCents AUD
 * @property {string} title
 * @property {string} category
 * @property {string} group
 * @property {string} [customCategoryName]
 * @property {string} [customCategoryId]
 * @property {boolean} needsReview
 * @property {string} [currency] 外幣原幣別
 */

/**
 * 本週納入預算的付款明細（卡片和明細共用這一份）。
 * @param {{ expenses?: any[], entries?: any[], range: { start: string, end: string } | null }} sources
 * @returns {{ lines: BudgetLine[], missingConversionCount: number }}
 */
export function getBudgetLines({ expenses = [], entries = [], range }) {
  /** @type {BudgetLine[]} */
  const lines = []
  let missingConversionCount = 0
  if (!range || !parseLocalDate(range.start) || !parseLocalDate(range.end))
    return { lines, missingConversionCount }
  const inRange = (/** @type {string} */ date) => isDateInRange(date, range)

  for (const expense of expenses) {
    if (!expense || !isBudgetCategory(expense.category, expense.group)) continue
    const base = {
      sourceType: /** @type {const} */ ('EXPENSE'),
      sourceId: String(expense.id),
      title: expense.merchant || expense.title || '',
      ...categorySnapshot(expense),
      category: expense.category,
      group: expense.group || getExpenseGroupOfCategory(expense.category)?.id || 'OTHER',
      needsReview: Boolean(expense.needsReview),
    }
    /** @type {Array<{ occurrence: string, paidAt: string, amountCents: number }>} */
    let payments
    if (Array.isArray(expense.payments)) {
      payments = expense.payments.map((/** @type {any} */ payment) => ({
        occurrence: payment.occurrenceDate || payment.paidAt,
        paidAt: payment.paidAt,
        amountCents: payment.amountCents,
      }))
    } else if ((expense.frequency || 'NONE') === 'NONE') {
      payments =
        expense.status === 'PAID'
          ? [
              {
                occurrence: expense.date,
                paidAt: expense.paidAt || expense.date,
                amountCents: expense.amountCents,
              },
            ]
          : []
    } else {
      payments = (expense.paidDates || []).map((/** @type {string} */ date) => ({
        occurrence: date,
        paidAt: date,
        amountCents: expense.amountCents,
      }))
    }
    for (const payment of payments) {
      if (!inRange(payment.paidAt) || !Number.isSafeInteger(payment.amountCents)) continue
      lines.push({
        ...base,
        key: `${base.sourceId}:${payment.occurrence}`,
        date: payment.paidAt,
        amountCents: payment.amountCents,
      })
    }
  }

  for (const entry of entries) {
    if (!entry || entry.type !== 'EXPENSE' || entry.status !== 'SETTLED' || !inRange(entry.date))
      continue
    if (!isBudgetCategory(entry.category)) continue
    if (!Number.isSafeInteger(entry.convertedAudCents)) {
      missingConversionCount += 1
      continue
    }
    lines.push({
      key: `entry:${entry.id}`,
      sourceType: 'FINANCIAL_ENTRY',
      sourceId: String(entry.id),
      date: entry.date,
      amountCents: entry.convertedAudCents,
      title: entry.title || '',
      category: entry.category,
      group: getExpenseGroupOfCategory(entry.category)?.id || 'OTHER',
      needsReview: false,
      currency: entry.currency,
    })
  }

  // 同 key 只算一次（同 ID 重送、或資料重複載入）
  const unique = [...new Map(lines.map((line) => [line.key, line])).values()]
  unique.sort((a, b) =>
    a.date === b.date ? a.key.localeCompare(b.key) : b.date.localeCompare(a.date),
  )
  return { lines: unique, missingConversionCount }
}

/**
 * 卡片數字。
 * - 狀態：低於 80% normal；80% 起 warning；剛好 100% reached；超過 over
 * - 剩餘天數含今天、以日曆天計；日均可花捨去到整分
 * @param {{ budgetCents: number, lines: BudgetLine[], today: string, range: { start: string, end: string } }} input
 */
export function summarizeWeeklyBudget({ budgetCents, lines, today, range }) {
  const spentCents = sumCents(lines.map((line) => line.amountCents))
  const remainingCents = budgetCents - spentCents
  const percent = budgetCents > 0 ? Math.round((spentCents / budgetCents) * 100) : 0
  /** @type {'normal' | 'warning' | 'reached' | 'over'} */
  let status = 'normal'
  if (spentCents > budgetCents) status = 'over'
  else if (spentCents === budgetCents) status = 'reached'
  else if (spentCents * 5 >= budgetCents * 4) status = 'warning'
  const daysLeft = calendarDaysInclusive(today < range.start ? range.start : today, range.end)
  const dailyAllowanceCents =
    remainingCents > 0 && daysLeft > 0 ? Math.floor(remainingCents / daysLeft) : 0
  return {
    budgetCents,
    spentCents,
    remainingCents,
    overCents: Math.max(0, -remainingCents),
    percent,
    barPercent: Math.min(100, Math.max(0, percent)),
    status,
    daysLeft,
    dailyAllowanceCents,
    reviewCount: lines.filter((line) => line.needsReview).length,
  }
}

/** 兩個本地日期之間的日曆天數（含頭尾）；用 UTC 日期計數，避免夏令時間的 23／25 小時 */
function calendarDaysInclusive(/** @type {string} */ start, /** @type {string} */ end) {
  const toDay = (/** @type {string} */ text) => {
    const [year, month, day] = text.split('-').map(Number)
    return Date.UTC(year, month - 1, day) / 86400000
  }
  if (!parseLocalDate(start) || !parseLocalDate(end) || end < start) return 0
  return toDay(end) - toDay(start) + 1
}

/**
 * 消費分布（依支出小類加總，大到小）。預算卡與圓環圖都傳同一份 budget lines，總額一定一致。
 * 超過 maxSlices 的小額分類只在圓環上合併成一塊「其他」（rest），明細仍保留各自的原始分類。
 * @param {Array<{ group: string, category: string, amountCents: number }>} items
 * @param {{ maxSlices?: number }} [options]
 * @returns {{ totalCents: number, slices: Array<{ group: string, category: string, amountCents: number }>, restCents: number, detail: Array<{ group: string, category: string, amountCents: number }> }}
 */
export function getSpendingDistribution(items, { maxSlices = 5 } = {}) {
  /** @type {Map<string, { group: string, category: string, amountCents: number }>} */
  const byCategory = new Map()
  for (const item of items) {
    if (!item || !Number.isSafeInteger(item.amountCents) || item.amountCents <= 0) continue
    const key = categoryKey(item)
    const current = byCategory.get(key)
    if (current) current.amountCents += item.amountCents
    else
      byCategory.set(key, {
        ...categorySnapshot(item),
        group: item.group,
        category: item.category,
        amountCents: item.amountCents,
      })
  }
  const detail = [...byCategory.values()].sort(
    (a, b) => b.amountCents - a.amountCents || a.category.localeCompare(b.category),
  )
  const totalCents = sumCents(detail.map((entry) => entry.amountCents))
  const slices = detail.length > maxSlices ? detail.slice(0, maxSlices - 1) : detail
  const restCents = totalCents - sumCents(slices.map((entry) => entry.amountCents))
  return { totalCents, slices, restCents, detail }
}
