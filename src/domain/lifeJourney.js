import { dollarsToCents, sumCents } from './money.js'
import { parseLocalDate } from './date.js'

/**
 * 澳洲旅程（抵澳日、城市、離澳日、目標）、首頁狀態判斷、最近生活時間軸。
 * 全部是純函式；日期一律本地 YYYY-MM-DD，不經 UTC 轉換。
 */

export const JOURNEY_GOALS = Object.freeze([
  'save',
  'travel',
  'english',
  'friends',
  'visa',
  'explore',
])
export const MAX_CITY_LENGTH = 60

/**
 * @typedef {{ arrivalDate: string | null, currentCity: string, departureDate: string | null, goals: string[] }} Journey
 */

/**
 * 整理旅程設定：無效日期改成 null、城市去空白並截斷、目標只留白名單且不重複。
 * 全部都沒填時回傳 null（代表尚未設定）。
 * @param {any} raw
 * @returns {Journey | null}
 */
export function normalizeJourney(raw) {
  if (!raw || typeof raw !== 'object') return null
  const date = (/** @type {unknown} */ value) =>
    typeof value === 'string' && parseLocalDate(value) ? value : null
  const arrivalDate = date(raw.arrivalDate)
  let departureDate = date(raw.departureDate)
  if (arrivalDate && departureDate && departureDate < arrivalDate) departureDate = null
  const currentCity = String(raw.currentCity ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_CITY_LENGTH)
  const goals = Array.isArray(raw.goals)
    ? JOURNEY_GOALS.filter((goal) => raw.goals.includes(goal))
    : []
  if (!arrivalDate && !departureDate && !currentCity && goals.length === 0) return null
  return { arrivalDate, currentCity, departureDate, goals }
}

/** 兩個本地日期相差幾天（b − a） */
function daysBetween(/** @type {string} */ a, /** @type {string} */ b) {
  const from = parseLocalDate(a)
  const to = parseLocalDate(b)
  if (!from || !to) return null
  // 用 UTC 的日期序號計算，避開夏令時間造成的 23／25 小時
  const utc = (/** @type {Date} */ d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  return Math.round((utc(to) - utc(from)) / 86_400_000)
}

/**
 * 在澳天數：抵澳日是 Day 1；還沒抵澳顯示倒數；沒設定回傳 unset。
 * @param {string | null | undefined} arrivalDate
 * @param {string} today
 * @returns {{ status: 'unset' } | { status: 'before', daysUntil: number } | { status: 'in', day: number }}
 */
export function getJourneyDay(arrivalDate, today) {
  const diff = arrivalDate ? daysBetween(arrivalDate, today) : null
  if (diff === null) return { status: 'unset' }
  if (diff < 0) return { status: 'before', daysUntil: -diff }
  return { status: 'in', day: diff + 1 }
}

/**
 * 某個日期是旅程的第幾天（時間軸卡片用）；沒設定或在抵澳前回傳 null。
 * @param {string | null | undefined} arrivalDate
 * @param {string} date
 */
export function getDayNumber(arrivalDate, date) {
  const result = getJourneyDay(arrivalDate, date)
  return result.status === 'in' ? result.day : null
}

/**
 * 首頁狀態：
 * - A 首次訪客：未登入、沒有個人化設定、沒有班表
 * - B 已個人化訪客：未登入，有個人化設定或已完成費率，但還沒有班表
 * - legacy-guest：未登入但已有班表（沿用原本的一般首頁與訪客橫幅）
 * - C 新會員：已登入、沒有任何班表、收支或日記
 * - D 既有會員
 * @param {{ isMember: boolean, personalized: boolean, payReady: boolean, recordCount: number, hasLedger: boolean, hasLifeRecords: boolean }} input
 * @returns {'A' | 'B' | 'C' | 'D' | 'legacy-guest'}
 */
export function getHomeState({
  isMember,
  personalized,
  payReady,
  recordCount,
  hasLedger,
  hasLifeRecords,
}) {
  if (!isMember) {
    if (recordCount > 0) return 'legacy-guest'
    return personalized || payReady ? 'B' : 'A'
  }
  return recordCount > 0 || hasLedger || hasLifeRecords ? 'D' : 'C'
}

export const TIMELINE_PREVIEW_LIMIT = 3

/**
 * @typedef {{ date: string, mood?: string | null, excerpt?: string | null }} JournalSummary
 * @typedef {{ date: string, amountCents: number }} Money
 * @typedef {{
 *   date: string, dayNumber: number | null, mood: string | null, excerpt: string,
 *   incomeCents: number, expenseCents: number, balanceCents: number, hasMoney: boolean,
 *   shiftCount: number, estimatedGrossCents: number, kind: 'journal' | 'finance',
 * }} TimelineDay
 */

/**
 * 最近幾個有生活或財務紀錄的日期（新到舊）。只組合既有資料，不複製收支。
 * - 不含今天以後的日期（未來的班表不是「紀錄」）
 * - 收入、支出依實際收付款日（getActualTransactions 的結果）
 * - 班表只計算已經發生、不是請假的班；金額是預估，與實際收入分開
 * @param {{
 *   journals?: JournalSummary[], income?: Money[], outgoings?: Money[],
 *   workRecords?: Array<{ workDate: string, grossPay?: number, shiftType?: string, paidMinutes?: number }>,
 *   arrivalDate?: string | null, today: string, limit?: number,
 * }} input
 * @returns {TimelineDay[]}
 */
export function buildTimelinePreview({
  journals = [],
  income = [],
  outgoings = [],
  workRecords = [],
  arrivalDate = null,
  today,
  limit = TIMELINE_PREVIEW_LIMIT,
}) {
  /** @type {Map<string, { journal: JournalSummary | null, income: number[], outgoings: number[], shifts: number[] }>} */
  const days = new Map()
  const day = (/** @type {string} */ date) => {
    let entry = days.get(date)
    if (!entry) {
      entry = { journal: null, income: [], outgoings: [], shifts: [] }
      days.set(date, entry)
    }
    return entry
  }
  const usable = (/** @type {unknown} */ date) =>
    typeof date === 'string' && date <= today && Boolean(parseLocalDate(date))
  for (const journal of journals) {
    if (!usable(journal.date)) continue
    if (!journal.mood && !String(journal.excerpt ?? '').trim()) continue
    day(journal.date).journal = journal
  }
  for (const item of income)
    if (usable(item.date) && Number.isSafeInteger(item.amountCents))
      day(item.date).income.push(item.amountCents)
  for (const item of outgoings)
    if (usable(item.date) && Number.isSafeInteger(item.amountCents))
      day(item.date).outgoings.push(item.amountCents)
  for (const record of workRecords) {
    if (!usable(record.workDate)) continue
    if (record.shiftType === 'leave' || !(Number(record.paidMinutes) > 0)) continue
    day(record.workDate).shifts.push(dollarsToCents(record.grossPay) ?? 0)
  }
  return [...days.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, Math.max(0, limit))
    .map(([date, entry]) => {
      const incomeCents = sumCents(entry.income)
      const expenseCents = sumCents(entry.outgoings)
      return {
        date,
        dayNumber: getDayNumber(arrivalDate, date),
        mood: entry.journal?.mood ?? null,
        excerpt: String(entry.journal?.excerpt ?? '').trim(),
        incomeCents,
        expenseCents,
        balanceCents: incomeCents - expenseCents,
        hasMoney: entry.income.length > 0 || entry.outgoings.length > 0,
        shiftCount: entry.shifts.length,
        estimatedGrossCents: sumCents(entry.shifts),
        kind: entry.journal ? 'journal' : 'finance',
      }
    })
}
