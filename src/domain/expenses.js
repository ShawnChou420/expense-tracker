import { categorySnapshot } from './customCategories.js'
import { formatLocalDate, isDateInRange, parseLocalDate } from './date.js'
import { dollarsToCents, formatCentsInput, sumCents } from './money.js'

export const EXPENSE_GROUPS = [
  {
    id: 'HOUSING',
    label: '住房',
    icon: 'home-o',
    categories: [
      { id: 'RENT', icon: 'home-o', label: '房租' },
      { id: 'UTILITIES', icon: 'bulb-o', label: '水電瓦斯' },
    ],
  },
  {
    id: 'FOOD',
    label: '飲食',
    icon: 'shop-o',
    categories: [
      { id: 'GROCERIES', icon: 'shopping-cart-o', label: '採買' },
      { id: 'DINING', icon: 'fire-o', label: '吃飯' },
      { id: 'COFFEE', icon: 'hot-o', label: '咖啡飲料' },
    ],
  },
  {
    id: 'TRANSPORT',
    label: '交通',
    icon: 'logistics',
    categories: [
      { id: 'FUEL', icon: 'logistics', label: '加油' },
      { id: 'CAR', icon: 'setting-o', label: '車輛維修' },
      { id: 'TRANSIT', icon: 'guide-o', label: '大眾運輸' },
    ],
  },
  {
    id: 'LIFE',
    label: '生活',
    icon: 'smile-o',
    categories: [
      { id: 'FITNESS', icon: 'medal-o', label: '健身房' },
      { id: 'PHONE', icon: 'phone-o', label: '手機網路' },
      { id: 'SHOPPING', icon: 'bag-o', label: '購物' },
      { id: 'TRAVEL', icon: 'location-o', label: '旅遊' },
      { id: 'FUN', icon: 'tv-o', label: '娛樂' },
    ],
  },
  {
    id: 'INSURANCE',
    label: '保險',
    icon: 'shield-o',
    categories: [
      { id: 'HEALTH_INSURANCE', icon: 'shield-o', label: '醫療保險' },
      { id: 'CAR_INSURANCE', icon: 'shield-o', label: '車險' },
      { id: 'OTHER_INSURANCE', icon: 'shield-o', label: '其他保險' },
    ],
  },
  {
    id: 'FINANCE',
    label: '財務',
    icon: 'balance-o',
    categories: [
      { id: 'LOAN', icon: 'balance-o', label: '貸款還款' },
      { id: 'INVESTMENT_LOSS', icon: 'chart-trending-o', label: '已實現投資虧損' },
    ],
  },
  {
    id: 'OTHER',
    label: '其他',
    icon: 'ellipsis',
    categories: [{ id: 'OTHER', icon: 'ellipsis', label: '其他支出' }],
  },
]

export const EXPENSE_FREQUENCIES = [
  { id: 'NONE', label: '單次' },
  { id: 'WEEKLY', label: '每週' },
  { id: 'BIWEEKLY', label: '每兩週' },
  { id: 'MONTHLY', label: '每月' },
  { id: 'CUSTOM', label: '自訂天數' },
]

/** 付款方式（與「來源」分開：Apple Pay 自動記帳的來源是 APPLE_PAY，現金記帳的來源是 MANUAL） */
export const PAYMENT_METHODS = ['APPLE_PAY', 'CASH', 'CARD', 'BANK_TRANSFER', 'UNKNOWN']

/** 自動記帳或手動記帳時一併保存的中繼資料：編輯、確認、標記付款都必須原樣保留 */
const EXPENSE_METADATA_FIELDS = [
  'source',
  'paymentMethod',
  'merchant',
  'merchantLocation',
  'card',
  'transactionAt',
  'transactionId',
  'currency',
  'categorySource',
]

export function getExpenseGroup(groupId) {
  return EXPENSE_GROUPS.find((group) => group.id === groupId)
}

export function getExpenseCategory(groupId, categoryId) {
  return getExpenseGroup(groupId)?.categories.find((category) => category.id === categoryId)
}

export function createExpense(input) {
  if (!parseLocalDate(input.date)) throw new Error('請選擇有效日期')
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) {
    throw new Error('請輸入大於 0 的有效金額')
  }
  const snapshot = categorySnapshot(input)
  if (!snapshot && !getExpenseCategory(input.group, input.category))
    throw new Error('請選擇支出大類與小類')
  const frequency = input.frequency || 'NONE'
  if (!EXPENSE_FREQUENCIES.some((item) => item.id === frequency)) throw new Error('請選擇有效頻率')
  const customIntervalDays = Number(input.intervalDays)
  if (
    frequency === 'CUSTOM' &&
    (!Number.isSafeInteger(customIntervalDays) ||
      customIntervalDays < 1 ||
      customIntervalDays > 365)
  ) {
    throw new Error('自訂頻率請輸入 1–365 天')
  }
  if (!['PAID', 'PLANNED'].includes(input.status)) throw new Error('請選擇付款狀態')
  if (input.category === 'INVESTMENT_LOSS' && (frequency !== 'NONE' || input.status !== 'PAID')) {
    throw new Error('已實現投資虧損只能記為單次紀錄')
  }
  const endDate = frequency === 'NONE' ? null : input.endDate || null
  if (endDate && (!parseLocalDate(endDate) || endDate < input.date)) {
    throw new Error('結束日期不可早於起始日期')
  }
  const paidDates =
    frequency === 'NONE'
      ? []
      : [...new Set(input.paidDates || (input.status === 'PAID' ? [input.date] : []))]
  if (paidDates.some((date) => !parseLocalDate(date))) throw new Error('付款日期無效')
  if (endDate && paidDates.some((date) => date > endDate)) {
    throw new Error('結束日期不可早於已付紀錄')
  }

  const expense = {
    id: input.id || `expense-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    date: input.date,
    amountCents: input.amountCents,
    group: input.group,
    category: input.category,
    title: String(input.title || '').trim(),
    note: String(input.note || '').trim(),
    frequency,
    intervalDays: frequency === 'CUSTOM' ? customIntervalDays : null,
    endDate,
    status: frequency === 'NONE' ? input.status : 'PLANNED',
    paidDates,
    createdAt: input.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
  if (snapshot) Object.assign(expense, snapshot)
  if (typeof input.time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.time))
    expense.time = input.time
  // 來源與付款方式等中繼資料（Apple Pay 自動記帳、現金記帳）：有值就原樣保留
  for (const field of EXPENSE_METADATA_FIELDS) {
    if (input[field]) expense[field] = String(input[field])
  }
  if (expense.paymentMethod && !PAYMENT_METHODS.includes(expense.paymentMethod)) {
    throw new Error('付款方式無效')
  }
  // 舊版 Apple Pay 紀錄的待確認標記：確認或編輯儲存後拿掉
  if (input.needsReview) expense.needsReview = true
  return expense
}

/** 自動記帳進來、還沒確認的支出（不限週次），新的在前 */
export function getExpensesNeedingReview(expenses) {
  return expenses
    .filter((expense) => expense.needsReview === true)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
}

function occurrenceDate(expense, index) {
  const start = parseLocalDate(expense.date)
  if (!start) throw new Error('固定支出的起始日期無效')
  if (expense.frequency === 'MONTHLY') {
    const first = new Date(start.getFullYear(), start.getMonth() + index, 1)
    const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
    return formatLocalDate(
      new Date(first.getFullYear(), first.getMonth(), Math.min(start.getDate(), lastDay)),
    )
  }
  const days =
    expense.frequency === 'WEEKLY'
      ? 7
      : expense.frequency === 'BIWEEKLY'
        ? 14
        : expense.intervalDays
  if (typeof days !== 'number' || !Number.isSafeInteger(days) || days < 1) {
    throw new Error('固定支出的間隔天數無效')
  }
  start.setDate(start.getDate() + index * days)
  return formatLocalDate(start)
}

export function getExpenseOccurrences(expenses, range) {
  if (!range) return []
  return expenses.flatMap((expense) => {
    if (expense.frequency === 'NONE')
      return isDateInRange(expense.date, range)
        ? [{ ...expense, sourceId: expense.id, occurrenceId: expense.id }]
        : []
    const occurrences = []
    // The selected week is short; stop once a generated due date has passed its end.
    for (let index = 0; index < 10000; index += 1) {
      const date = occurrenceDate(expense, index)
      if (date > range.end || (expense.endDate && date > expense.endDate)) break
      if (date >= range.start)
        occurrences.push({
          ...expense,
          date,
          sourceId: expense.id,
          occurrenceId: `${expense.id}@${date}`,
          status: expense.paidDates.includes(date) ? 'PAID' : 'PLANNED',
        })
    }
    return occurrences
  })
}

export function getExpenseSummary(expenses, range) {
  const weekly = getExpenseOccurrences(expenses, range)
  const paid = weekly.filter((expense) => expense.status === 'PAID')
  const planned = weekly.filter((expense) => expense.status === 'PLANNED')
  // Investment performance is tracked separately: a realized loss is not itself a cash payment.
  const cashPaid = paid.filter((expense) => expense.category !== 'INVESTMENT_LOSS')
  const cashPlanned = planned.filter((expense) => expense.category !== 'INVESTMENT_LOSS')
  return {
    paidCents: sumCents(cashPaid.map((expense) => expense.amountCents)),
    plannedCents: sumCents(cashPlanned.map((expense) => expense.amountCents)),
    investmentLossCents: sumCents(
      paid
        .filter((expense) => expense.category === 'INVESTMENT_LOSS')
        .map((expense) => expense.amountCents),
    ),
    count: weekly.length,
    byGroup: EXPENSE_GROUPS.map((group) => ({
      ...group,
      amountCents: sumCents(
        cashPaid
          .filter((expense) => expense.group === group.id)
          .map((expense) => expense.amountCents),
      ),
    })).filter((group) => group.amountCents > 0),
  }
}

/** 新使用者還沒有紀錄時的常用分類 */
const DEFAULT_QUICK_CATEGORIES = [
  ['FOOD', 'GROCERIES'],
  ['FOOD', 'DINING'],
  ['TRANSPORT', 'FUEL'],
  ['LIFE', 'TRAVEL'],
  ['HOUSING', 'RENT'],
]

/**
 * 記帳表單上方的「常用分類」：最近用過的分類優先，不足再補預設，不重複。
 * @param {Array<{ group: string, category: string, createdAt?: string, date?: string }>} expenses
 * @param {number} [limit]
 * @returns {Array<{ group: string, category: string, label: string }>}
 */
export function getQuickCategories(expenses, limit = 5, defaults = DEFAULT_QUICK_CATEGORIES) {
  const recent = [...expenses].sort((a, b) =>
    (b.createdAt || b.date || '').localeCompare(a.createdAt || a.date || ''),
  )
  const pairs = [...recent.map((expense) => [expense.group, expense.category]), ...defaults]
  const seen = new Set()
  const result = []
  for (const [group, category] of pairs) {
    const key = `${group}:${category}`
    const found = getExpenseCategory(group, category)
    if (!found || seen.has(key)) continue
    seen.add(key)
    result.push({ group, category, label: found.label })
    if (result.length >= limit) break
  }
  return result
}

/** 現金快速記帳的常用分類：固定順序，熟悉後不用找位置 */
export const CASH_QUICK_CATEGORIES = [
  ['FOOD', 'DINING'],
  ['FOOD', 'GROCERIES'],
  ['TRANSPORT', 'FUEL'],
  ['LIFE', 'TRAVEL'],
  ['HOUSING', 'RENT'],
  ['FOOD', 'COFFEE'],
  ['OTHER', 'OTHER'],
]

/** 記帳表單可選的付款方式。Apple Pay 自動記帳寫入 CARD；舊資料的 APPLE_PAY 也視為刷卡。 */
export const FORM_PAYMENT_METHODS = ['CARD', 'CASH', 'BANK_TRANSFER']

/**
 * 表單上的付款方式。沒填就回空字串（選填）；自動記帳的 APPLE_PAY 顯示成刷卡。
 * @param {{ paymentMethod?: string, source?: string } | null | undefined} expense
 * @returns {'' | 'CARD' | 'CASH' | 'BANK_TRANSFER'}
 */
export function paymentMethodForForm(expense) {
  const raw = expense?.paymentMethod
  const method = raw === 'APPLE_PAY' || (!raw && expense?.source === 'APPLE_PAY') ? 'CARD' : raw
  if (method === 'CARD' || method === 'CASH' || method === 'BANK_TRANSFER') return method
  return ''
}

/**
 * 現金快速記帳：只需要金額與分類；日期預設今天，商家、備註選填。
 * @param {{ id?:string, amountCents: number, group: string, category: string, customCategoryId?:string, customCategoryName?:string, date: string, time?:string, title?: string, note?: string, paymentMethod?: string }} input
 */
export function createCashExpense(input) {
  return createExpense({
    id: input.id,
    time: input.time,
    ...categorySnapshot(input),
    date: input.date,
    amountCents: input.amountCents,
    group: input.group,
    category: input.category,
    title: input.title,
    note: input.note,
    frequency: 'NONE',
    status: 'PAID',
    source: 'MANUAL',
    // 收據掃描會帶入辨識出的付款方式（CARD／UNKNOWN）；其他情況維持現金
    paymentMethod: input.paymentMethod || 'CASH',
  })
}

/**
 * 使用者自己寫的備註。手動記帳與 Apple Pay 自動記帳的備註都只放使用者的文字；
 * 舊版自動記帳會把「Apple Pay · 卡片」寫進備註（卡片另有欄位），這種系統文字不當成備註顯示。
 * @param {{ note?: string, source?: string, card?: string }} expense
 */
export function getUserNote(expense) {
  const note = String(expense?.note || '').trim()
  if (expense?.source === 'APPLE_PAY' && note === `Apple Pay · ${expense.card || ''}`.trim())
    return ''
  return note
}

/**
 * 付款方式：舊資料沒有記錄時，Apple Pay 自動記帳視為 APPLE_PAY，其餘一律 UNKNOWN（不假設是現金）。
 * @param {{ paymentMethod?: string, source?: string }} expense
 */
export function getPaymentMethod(expense) {
  if (expense.paymentMethod && PAYMENT_METHODS.includes(expense.paymentMethod)) {
    return expense.paymentMethod
  }
  return expense.source === 'APPLE_PAY' ? 'APPLE_PAY' : 'UNKNOWN'
}

/**
 * 列表上的來源文字：自動記帳／現金／刷卡…；固定帳單另外標示。
 * @param {{ paymentMethod?: string, source?: string, frequency?: string }} expense
 * @returns {'AUTO' | 'CASH' | 'CARD' | 'BANK_TRANSFER' | 'RECURRING' | 'MANUAL'}
 */
/**
 * 消費詳情「更多明細」的初始值（商家／標題、金額、日期、備註）。
 * @param {any} expense
 * @param {string} [fallbackDate]
 */
export function expenseDetailDraft(expense, fallbackDate = '') {
  return {
    title: expense?.title || '',
    note: expense ? getUserNote(expense) : '',
    amount: expense ? formatCentsInput(expense.amountCents) : '',
    date: expense?.date || fallbackDate,
  }
}

/**
 * 消費詳情的明細是否被改過：用來決定要不要顯示「儲存變更」。
 * 金額以 cents 比較（40 和 40.00 視為相同），文字忽略前後空白。
 * @param {{ title: string, note: string, amount: string, date: string }} draft
 * @param {{ title: string, note: string, amount: string, date: string }} original
 */
export function isExpenseDetailChanged(draft, original) {
  const text = (value) => String(value ?? '').trim()
  if (text(draft.title) !== text(original.title)) return true
  if (text(draft.note) !== text(original.note)) return true
  if (text(draft.date) !== text(original.date)) return true
  const amount = dollarsToCents(text(draft.amount))
  return amount === null || amount !== dollarsToCents(text(original.amount))
}

/**
 * 能不能在「已付款」與「待付（預定）」之間切換。
 * Apple Pay 自動記帳是已經發生的實際付款，不提供改成待付；
 * 舊資料若已經被改成待付，仍允許改回已付款。
 * @param {{ source?: string, status?: string } | null | undefined} expense
 */
export function canChangePaymentStatus(expense) {
  if (!expense) return false
  return !(expense.source === 'APPLE_PAY' && expense.status === 'PAID')
}

export function getExpenseSourceKind(expense) {
  if (expense.source === 'APPLE_PAY') return 'AUTO'
  if (expense.frequency && expense.frequency !== 'NONE') return 'RECURRING'
  const method = getPaymentMethod(expense)
  if (method === 'CASH' || method === 'CARD' || method === 'BANK_TRANSFER') return method
  return 'MANUAL'
}

/**
 * 最近消費：依日期分組，新的在前；同一天依建立時間新到舊。
 * @template {{ date: string, createdAt?: string }} T
 * @param {T[]} items
 * @returns {Array<{ date: string, items: T[] }>}
 */
export function groupExpensesByDate(items) {
  const sorted = [...items].sort(
    (a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''),
  )
  /** @type {Array<{ date: string, items: T[] }>} */
  const groups = []
  for (const item of sorted) {
    const last = groups[groups.length - 1]
    if (last && last.date === item.date) last.items.push(item)
    else groups.push({ date: item.date, items: [item] })
  }
  return groups
}

/** 數字鍵盤上限：與後端相同，最多 99,999.99 */
const KEYPAD_MAX_INTEGER_DIGITS = 5

/**
 * 自訂數字鍵盤：把一個按鍵套用到目前的金額文字（例如 "12.5"）。
 * 只允許一個小數點、最多兩位小數；開頭不留多餘的 0。
 * @param {string} text
 * @param {string} key '0'–'9'、'.' 或 'BACKSPACE'
 */
export function applyKeypadInput(text, key) {
  const current = String(text || '')
  if (key === 'BACKSPACE') return current.slice(0, -1)
  if (key === '.') {
    if (current.includes('.')) return current
    return current === '' ? '0.' : `${current}.`
  }
  if (!/^\d$/.test(key)) return current
  const [whole, fraction] = current.split('.')
  if (fraction !== undefined) return fraction.length >= 2 ? current : `${current}${key}`
  if (whole === '0') return key
  if (whole.length >= KEYPAD_MAX_INTEGER_DIGITS) return current
  return `${current}${key}`
}
