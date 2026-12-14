// 收據辨識結果 → 記帳表單：確認畫面的驗證、預設分類、付款方式與重複記帳提示。
// 只產生「建議」，實際寫入一律要使用者在記帳表單按儲存。

import { parseLocalDate } from './date.js'
import { dollarsToCents } from './money.js'
import { MAX_TOTAL_CENTS } from './receiptParser.js'

export const MAX_MERCHANT_CHARS = 120

/** 已知商家的預設分類（使用者自己的商家分類規則優先） */
const MERCHANT_CATEGORIES = /** @type {Record<string, { group: string, category: string }>} */ ({
  Woolworths: { group: 'FOOD', category: 'GROCERIES' },
  Coles: { group: 'FOOD', category: 'GROCERIES' },
  ALDI: { group: 'FOOD', category: 'GROCERIES' },
  IGA: { group: 'FOOD', category: 'GROCERIES' },
  Kmart: { group: 'LIFE', category: 'SHOPPING' },
  'BIG W': { group: 'LIFE', category: 'SHOPPING' },
  Target: { group: 'LIFE', category: 'SHOPPING' },
  Bunnings: { group: 'LIFE', category: 'SHOPPING' },
  Officeworks: { group: 'LIFE', category: 'SHOPPING' },
  'JB Hi-Fi': { group: 'LIFE', category: 'SHOPPING' },
  'Chemist Warehouse': { group: 'LIFE', category: 'SHOPPING' },
  Priceline: { group: 'LIFE', category: 'SHOPPING' },
  Ampol: { group: 'TRANSPORT', category: 'FUEL' },
  Shell: { group: 'TRANSPORT', category: 'FUEL' },
  BP: { group: 'TRANSPORT', category: 'FUEL' },
  '7-Eleven': { group: 'TRANSPORT', category: 'FUEL' },
  "McDonald's": { group: 'FOOD', category: 'DINING' },
  KFC: { group: 'FOOD', category: 'DINING' },
  "Hungry Jack's": { group: 'FOOD', category: 'DINING' },
  Qantas: { group: 'LIFE', category: 'TRAVEL' },
  Jetstar: { group: 'LIFE', category: 'TRAVEL' },
  'Virgin Australia': { group: 'LIFE', category: 'TRAVEL' },
  'Spirit of Tasmania': { group: 'LIFE', category: 'TRAVEL' },
})

const merchantKey = (value) =>
  String(value || '')
    .normalize('NFKC')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

/**
 * 建議分類：先找使用者的商家分類規則，再用已知商家，最後交給記帳表單的預設值。
 * @param {string} merchant
 * @param {Array<{ merchant: string, group: string, category: string }>} [rules]
 * @returns {{ group: string, category: string } | null}
 */
export function suggestReceiptCategory(merchant, rules = []) {
  const key = merchantKey(merchant)
  if (!key) return null
  const rule = rules.find((item) => {
    const ruleKey = merchantKey(item?.merchant)
    return (
      ruleKey && (ruleKey === key || key.startsWith(`${ruleKey} `) || ruleKey.startsWith(`${key} `))
    )
  })
  if (rule?.group && rule?.category) return { group: rule.group, category: rule.category }
  const known = Object.keys(MERCHANT_CATEGORIES).find((name) => {
    const knownKey = merchantKey(name)
    return knownKey === key || (knownKey.length > 3 && key.includes(knownKey))
  })
  return known ? MERCHANT_CATEGORIES[known] : null
}

/**
 * 從收據文字判斷付款方式：有刷卡行就是 CARD；只有現金行是 CASH；判斷不出來是 UNKNOWN（不假設現金）。
 * @param {string | string[]} input
 * @returns {'CARD' | 'CASH' | 'UNKNOWN'}
 */
export function detectReceiptPaymentMethod(input) {
  const text = (Array.isArray(input) ? input.join('\n') : String(input || ''))
    .slice(0, 20_000)
    .toUpperCase()
  if (
    /\b(?:EFTPOS|VISA|MASTER\s?CARD|AMEX|DEBIT|CREDIT|APPLE\s?PAY|GOOGLE\s?PAY|PAY\s?WAVE)\b/.test(
      text,
    )
  )
    return 'CARD'
  if (/\bCASH\b/.test(text) && !/\bCASH\s?OUT\b/.test(text)) return 'CASH'
  return 'UNKNOWN'
}

/**
 * 確認畫面的欄位檢查。回傳錯誤代碼（i18n key 的最後一段），沒有錯誤時為空物件。
 * @param {{ merchant: string, date: string, time: string, amount: string, currency: string }} form
 * @param {{ today: string }} options
 */
export function validateReceiptForm(form, { today }) {
  /** @type {Record<string, string>} */
  const errors = {}
  const amountText = String(form.amount || '').trim()
  const cents = /^\d{1,7}(?:\.\d{1,2})?$/.test(amountText)
    ? (dollarsToCents(amountText) ?? NaN)
    : NaN
  if (!amountText) errors.amount = 'required'
  else if (!Number.isSafeInteger(cents) || cents <= 0 || cents > MAX_TOTAL_CENTS)
    errors.amount = 'invalid'
  if (!form.date) errors.date = 'required'
  else if (!parseLocalDate(form.date) || form.date > today) errors.date = 'invalid'
  if (form.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(form.time)) errors.time = 'invalid'
  if (String(form.merchant || '').length > MAX_MERCHANT_CHARS) errors.merchant = 'tooLong'
  const currency = String(form.currency || '')
    .trim()
    .toUpperCase()
  if (!/^[A-Z]{3}$/.test(currency)) errors.currency = 'invalid'
  // 目前記帳一律以澳幣儲存（#84）；其他幣別要使用者自己換算
  else if (currency !== 'AUD') errors.currency = 'audOnly'
  return { errors, amountCents: errors.amount ? null : cents }
}

/**
 * 可能重複記帳：同一天、同金額的單次支出；有商家名稱時還要名稱相近。
 * 只用來提醒，不會自動合併或阻擋。
 * @param {Array<{ id: string, date: string, amountCents: number, frequency?: string, title?: string, merchant?: string }>} expenses
 * @param {{ date: string, amountCents: number, merchant?: string }} candidate
 */
export function findPossibleDuplicates(expenses, candidate) {
  const key = merchantKey(candidate.merchant)
  return expenses.filter((expense) => {
    if (expense.frequency && expense.frequency !== 'NONE') return false
    if (expense.date !== candidate.date || expense.amountCents !== candidate.amountCents)
      return false
    if (!key) return true
    const names = [expense.title, expense.merchant].map(merchantKey).filter(Boolean)
    // 舊紀錄沒有名稱時，同日同金額仍提醒
    return !names.length || names.some((name) => name.includes(key) || key.includes(name))
  })
}
