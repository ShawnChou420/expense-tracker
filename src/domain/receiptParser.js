// 澳洲英文收據解析（Receipt OCR v1.0 §6）：從 OCR 文字找出商家、交易日期、時間、總金額與幣別。
// 原則：找不到或有疑義就回傳 null，讓使用者自己填，不猜。
// - 金額一律回傳整數 cents；日期為本地 YYYY-MM-DD；澳洲日期是「日/月/年」。
// - 避免把 GST、Subtotal、找零、現金付款、折扣、可用餘額當成總額。
// - 每行先截到 MAX_LINE_CHARS、總行數有上限；正規表達式都沒有巢狀重複，避免 ReDoS。
// 與 OCR 引擎無關：之後換成 Apple Vision／ML Kit 時，只要給同樣的「一行一筆文字」即可。

import { formatLocalDate, parseLocalDate } from './date.js'

export const MAX_LINE_CHARS = 200
export const MAX_LINES = 400
/** 總額合理上限 A$100,000，超過多半是辨識錯誤（例如把電話號碼當金額） */
export const MAX_TOTAL_CENTS = 10_000_000

/**
 * 已知商家：比對前面幾行的文字。順序有意義（較長、較明確的名稱在前）。
 * @type {Array<[string, RegExp]>}
 */
const KNOWN_MERCHANTS = [
  ['Woolworths', /\bWOOL\s?WORTHS\b|\bWOOLIES\b/],
  ['Coles', /\bCOLES\b/],
  ['ALDI', /\bALDI\b/],
  ['Kmart', /\bK\s?MART\b/],
  ['BIG W', /\bBIG\s?W\b/],
  ['IGA', /\bIGA\b/],
  ['Target', /\bTARGET\b/],
  ['Bunnings', /\bBUNNINGS\b/],
  ['Officeworks', /\bOFFICE\s?WORKS\b/],
  ['Chemist Warehouse', /\bCHEMIST\s+WAREHOUSE\b/],
  ['Priceline', /\bPRICELINE\b/],
  ['JB Hi-Fi', /\bJB\s?HI-?\s?FI\b/],
  ['7-Eleven', /\b7-?\s?ELEVEN\b/],
  ['Ampol', /\bAMPOL\b/],
  ['Shell', /\bSHELL\b/],
  ['BP', /\bBP\b/],
  ["McDonald's", /\bMC\s?DONALD'?S\b/],
  ['KFC', /\bKFC\b/],
  ["Hungry Jack's", /\bHUNGRY\s+JACK'?S\b/],
  ["Dan Murphy's", /\bDAN\s+MURPHY'?S\b/],
]

/** 商家名稱只看收據最上方幾行（店名通常在最上面；下面的品名可能含 COLES 等字） */
const MERCHANT_SEARCH_LINES = 8

/** 金額：1,234.56／1234.56／12,34（OCR 把小數點看成逗號）。前面可有 $ 與負號。 */
const AMOUNT_PATTERN = /(-?)\$?\s?(?<![\d.,])(\d{1,3}(?:,\d{3}){1,2}|\d{1,7})[.,](\d{2})(?![\d.,])/g

// OCR 常把 O 看成 0、L 看成 1／I，關鍵字比對時容許這些誤判
const TOTAL_WORD = String.raw`T[O0]T[A4][L1I]`
const GRAND_TOTAL = new RegExp(String.raw`\bGRAND\s?${TOTAL_WORD}\b`)
const TOTAL = new RegExp(
  String.raw`\b${TOTAL_WORD}\b|\bAMOUNT\s+(?:DUE|PAYABLE|PAID)\b|\bBALANCE\s+DUE\b|\bTO\s+PAY\b`,
)
/** 「TOTAL INC GST」「TOTAL (INCL. TAX)」是含稅總額，不是 GST 金額（「Total includes GST」才是） */
const TOTAL_INC_GST = new RegExp(
  String.raw`${TOTAL_WORD}\s?\(?\s?INC(?:L|LUDING)?\.?\s?(?:GST|TAX)\b`,
)
/** 付款行（刷卡金額通常等於總額） */
const PAYMENT =
  /\b(?:EFTPOS|VISA|MASTER\s?CARD|MASTERCARD|AMEX|AMERICAN\s+EXPRESS|DEBIT|CREDIT|CARD|APPLE\s?PAY|GOOGLE\s?PAY|PAY\s?WAVE|PURCHASE)\b/
/** 這些行的金額絕對不是總額 */
const EXCLUDED =
  /\bSUB\s?-?\s?T[O0]T[A4][L1I]\b|\bGST\b|\bTAX\b|\bCHANGE\b|\bCASH\b|\bTENDERED\b|\bDISCOUNTS?\b|\bSAVINGS?\b|\bSAVED\b|\bROUNDING\b|\bAVAIL(?:ABLE)?\b|\bBAL(?:ANCE)?\b(?!\s+DUE)|\bPOINTS\b|\bREWARDS?\b|\bCASH\s?OUT\b|\bTIP\b|\bSURCHARGE\b|\bREFUND\b|\bITEMS?\s+COUNT\b|\bQTY\b|\bQUANTITY\b|\bLIMIT\b/

const MONTHS = /** @type {Record<string, number>} */ ({
  JAN: 1,
  FEB: 2,
  MAR: 3,
  APR: 4,
  MAY: 5,
  JUN: 6,
  JUL: 7,
  AUG: 8,
  SEP: 9,
  SEPT: 9,
  OCT: 10,
  NOV: 11,
  DEC: 12,
})
// dd/MM/yyyy、dd-MM-yy、dd.MM.yyyy（澳洲日在前）
const DMY = /(?<![\d/.-])(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?![\d/.-])/
// yyyy-MM-dd
const YMD = /(?<!\d)(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?!\d)/
// 12 Dec 2026、12DEC26、12-Dec-2026
const D_MON_Y = /(?<!\d)(\d{1,2})[\s-]?([A-Z]{3,4})[\s-]?,?\s?(\d{4}|\d{2})(?!\d)/
// Dec 12, 2026
const MON_D_Y = /\b([A-Z]{3,4})\s(\d{1,2}),?\s(\d{4})(?!\d)/
// 14:05、14:05:33、2:05 PM
const TIME = /(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?!\d)(?:\s?([AP])\.?M\b)?/

const CURRENCY = /\b(AUD|NZD|USD|EUR|GBP|JPY|TWD|KRW|SGD|HKD|CNY)\b/

/**
 * @typedef {{
 *   merchant: string | null,
 *   merchantSuggestion: string | null,
 *   date: string | null,
 *   time: string | null,
 *   totalCents: number | null,
 *   currency: string,
 *   evidence: { merchant: number | null, date: number | null, total: number | null },
 *   warnings: string[],
 * }} ParsedReceipt
 */

/**
 * @param {string | string[]} input OCR 文字（一整段或一行一筆）
 * @param {{ today?: string }} [options] today：本地日期，用來排除未來日期（預設今天）
 * @returns {ParsedReceipt}
 */
export function parseReceipt(input, options = {}) {
  const raw = Array.isArray(input) ? input : String(input || '').split(/\r?\n/)
  const lines = raw
    .slice(0, MAX_LINES)
    .map((line) => normalizeLine(String(line ?? '').slice(0, MAX_LINE_CHARS)))
  const today = options.today || formatLocalDate(new Date())
  /** @type {string[]} */
  const warnings = []

  const merchant = findMerchant(lines)
  const date = findDate(lines, today)
  const time = findTime(lines, date.lineIndex)
  const total = findTotal(lines)
  if (total.ambiguous) warnings.push('AMBIGUOUS_TOTAL')
  if (date.ambiguous) warnings.push('AMBIGUOUS_DATE')
  const currency = findCurrency(lines)

  return {
    merchant: merchant.name,
    merchantSuggestion: merchant.name ? null : merchant.suggestion,
    date: date.value,
    time,
    totalCents: total.cents,
    currency,
    evidence: { merchant: merchant.lineIndex, date: date.lineIndex, total: total.lineIndex },
    warnings,
  }
}

/** 全形與相似字元換成一般字元、轉大寫、合併空白 */
function normalizeLine(line) {
  return line
    .normalize('NFKC')
    .replace(/[‐-―−]/g, '-')
    .replace(/[‘’`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
}

/**
 * 把一行裡的金額全部找出來（cents），負數與超過上限的略過
 * @param {string} line
 * @returns {number[]}
 */
export function extractAmounts(line) {
  const amounts = []
  for (const match of line.matchAll(AMOUNT_PATTERN)) {
    if (match[1] === '-') continue
    const cents = Number(match[2].replace(/,/g, '')) * 100 + Number(match[3])
    if (Number.isSafeInteger(cents) && cents > 0 && cents <= MAX_TOTAL_CENTS) amounts.push(cents)
  }
  return amounts
}

/** 一行裡最右邊的金額（收據的金額欄在右側） */
function lastAmount(line) {
  const amounts = extractAmounts(line)
  return amounts.length ? amounts[amounts.length - 1] : null
}

/** 這一行只有金額（可前置 AUD；可能是上一行標籤的金額被拆到下一行） */
function isAmountOnly(line) {
  return /^(?:AUD\s?)?\$?\s?[\d,]{1,12}[.,]\d{2}$/.test(line)
}

/**
 * @param {string[]} lines
 * @returns {{ name: string | null, suggestion: string | null, lineIndex: number | null }}
 */
function findMerchant(lines) {
  const top = lines.slice(0, MERCHANT_SEARCH_LINES)
  for (const [name, pattern] of KNOWN_MERCHANTS) {
    const index = top.findIndex((line) => pattern.test(line))
    if (index >= 0) return { name, suggestion: null, lineIndex: index }
  }
  // 不認得的商家：不直接填入，只提供第一個像店名的行讓使用者一鍵採用
  const index = top.findIndex(
    (line) =>
      /[A-Z]{3}/.test(line) &&
      (line.match(/[A-Z]/g) || []).length >= line.replace(/\s/g, '').length * 0.6 &&
      !/TAX\s+INVOICE|RECEIPT|\bABN\b|\bPH(?:ONE)?\b|\bTEL\b|WELCOME|STORE\s?\d|\bDATE\b|WWW\.|HTTP/.test(
        line,
      ),
  )
  if (index < 0) return { name: null, suggestion: null, lineIndex: null }
  const suggestion = lines[index]
    .replace(/[^A-Z0-9&'.\- ]/g, '')
    .trim()
    .slice(0, 60)
  return {
    name: null,
    suggestion: suggestion.length >= 3 ? titleCase(suggestion) : null,
    lineIndex: index,
  }
}

/** @param {string} text */
function titleCase(text) {
  return text
    .toLowerCase()
    .replace(/(^|[\s-])([a-z])/g, (_, space, letter) => space + letter.toUpperCase())
}

/**
 * @param {number} year
 * @param {number} month
 * @param {number} day
 */
function toDate(year, month, day) {
  const fullYear = year < 100 ? 2000 + year : year
  const text = `${fullYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  return parseLocalDate(text) ? text : null
}

/**
 * @param {string} line
 * @returns {string | null}
 */
function dateInLine(line) {
  let match = YMD.exec(line)
  if (match) return toDate(Number(match[1]), Number(match[2]), Number(match[3]))
  match = DMY.exec(line)
  if (match) return toDate(Number(match[3]), Number(match[2]), Number(match[1]))
  match = D_MON_Y.exec(line)
  if (match && MONTHS[match[2]]) return toDate(Number(match[3]), MONTHS[match[2]], Number(match[1]))
  match = MON_D_Y.exec(line)
  if (match && MONTHS[match[1]]) return toDate(Number(match[3]), MONTHS[match[1]], Number(match[2]))
  return null
}

/**
 * 交易日期：優先「DATE」標籤行或同一行有時間的日期；不可晚於今天、不可早於兩年前。
 * 找到兩個以上不同日期而且沒有標籤可判斷時，回傳 null（例如退換貨期限、會員到期日）。
 * @param {string[]} lines
 * @param {string} today
 */
function findDate(lines, today) {
  const earliest = `${Number(today.slice(0, 4)) - 2}${today.slice(4)}`
  /** @type {Array<{ value: string, lineIndex: number, score: number }>} */
  const found = []
  lines.forEach((line, lineIndex) => {
    const value = dateInLine(line)
    if (!value || value > today || value < earliest) return
    // 退貨期限、到期日、出生日期等不是交易日期
    if (
      /\bEXP(?:IRY|IRES|\.)?\b|\bVALID\b|\bRETURNS?\b|\bBEST\s+BEFORE\b|\bUSE\s+BY\b|\bDOB\b/.test(
        line,
      )
    )
      return
    const score = (/\bDATE\b/.test(line) ? 2 : 0) + (TIME.test(line) ? 1 : 0)
    found.push({ value, lineIndex, score })
  })
  if (!found.length) return { value: null, lineIndex: null, ambiguous: false }
  const best = Math.max(...found.map((item) => item.score))
  const top = found.filter((item) => item.score === best)
  const distinct = new Set(top.map((item) => item.value))
  if (distinct.size > 1) return { value: null, lineIndex: null, ambiguous: true }
  return { value: top[0].value, lineIndex: top[0].lineIndex, ambiguous: false }
}

/**
 * 交易時間：先看日期那一行，再看「TIME」標籤行，最後是第一個時間。回傳 HH:MM（24 小時制）。
 * @param {string[]} lines
 * @param {number | null} dateLine
 */
function findTime(lines, dateLine) {
  const order = [
    ...(dateLine === null ? [] : [dateLine, dateLine + 1, dateLine - 1]),
    ...lines.map((line, index) => (/\bTIME\b/.test(line) ? index : -1)).filter((i) => i >= 0),
    ...lines.map((_, index) => index),
  ]
  for (const index of order) {
    const line = lines[index]
    if (line === undefined) continue
    const match = TIME.exec(line)
    if (!match) continue
    let hour = Number(match[1])
    if (match[3]) {
      if (hour < 1 || hour > 12) continue
      hour = (hour % 12) + (match[3] === 'P' ? 12 : 0)
    }
    return `${String(hour).padStart(2, '0')}:${match[2]}`
  }
  return null
}

/**
 * 總金額：
 * 1. 「TOTAL／GRAND TOTAL／AMOUNT DUE」行（排除 SUBTOTAL、GST、折扣、找零等）。
 * 2. 刷卡付款行（EFTPOS／VISA／MASTERCARD…）用來互相確認；沒有 TOTAL 行時才單獨採用。
 * 3. 候選金額彼此不一致、又無法用付款金額確認時，回傳 null，交給使用者填。
 * @param {string[]} lines
 */
function findTotal(lines) {
  /** @type {Array<{ cents: number, lineIndex: number }>} */
  const grand = []
  /** @type {Array<{ cents: number, lineIndex: number }>} */
  const totals = []
  /** @type {Array<{ cents: number, lineIndex: number }>} */
  const payments = []

  lines.forEach((line, lineIndex) => {
    if (EXCLUDED.test(line) && !TOTAL_INC_GST.test(line)) return
    const isGrand = GRAND_TOTAL.test(line)
    const isTotal = isGrand || TOTAL.test(line)
    const isPayment = !isTotal && PAYMENT.test(line)
    if (!isTotal && !isPayment) return
    let cents = lastAmount(line)
    // 標籤與金額被 OCR 拆成兩行
    if (cents === null && isAmountOnly(lines[lineIndex + 1] || ''))
      cents = lastAmount(lines[lineIndex + 1])
    if (cents === null) return
    const item = { cents, lineIndex }
    if (isGrand) grand.push(item)
    else if (isTotal) totals.push(item)
    else payments.push(item)
  })

  const paid = new Set(payments.map((item) => item.cents))
  for (const group of [grand, totals]) {
    if (!group.length) continue
    const distinct = new Set(group.map((item) => item.cents))
    if (distinct.size === 1)
      return { cents: group[0].cents, lineIndex: group[0].lineIndex, ambiguous: false }
    // 多個不同的 TOTAL 金額：只有其中一個與刷卡金額相同時才採用
    const confirmed = group.filter((item) => paid.has(item.cents))
    const confirmedDistinct = new Set(confirmed.map((item) => item.cents))
    if (confirmedDistinct.size === 1)
      return { cents: confirmed[0].cents, lineIndex: confirmed[0].lineIndex, ambiguous: false }
    return { cents: null, lineIndex: null, ambiguous: true }
  }
  if (payments.length) {
    if (paid.size === 1)
      return { cents: payments[0].cents, lineIndex: payments[0].lineIndex, ambiguous: false }
    return { cents: null, lineIndex: null, ambiguous: true }
  }
  return { cents: null, lineIndex: null, ambiguous: false }
}

/**
 * 幣別：收據上明確寫了其他幣別代碼才改，否則預設 AUD
 * @param {string[]} lines
 */
function findCurrency(lines) {
  const codes = new Set()
  for (const line of lines) {
    const match = CURRENCY.exec(line)
    if (match) codes.add(match[1])
  }
  codes.delete('AUD')
  return codes.size === 1 ? [...codes][0] : 'AUD'
}
