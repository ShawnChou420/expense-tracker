import { formatAud } from './money.js'

/**
 * 顯示用的幣別。所有金額仍以 AUD cents 保存與計算，這裡只負責「依匯率換算後顯示」。
 * decimals：台幣、韓元等習慣不顯示小數。
 */
export const DISPLAY_CURRENCIES = [
  { code: 'AUD', name: '澳幣', symbol: '$', flag: '🇦🇺', decimals: 2 },
  { code: 'TWD', name: '台幣', symbol: 'NT$', flag: '🇹🇼', decimals: 0 },
  { code: 'NZD', name: '紐西蘭幣', symbol: 'NZ$', flag: '🇳🇿', decimals: 2 },
  { code: 'CNY', name: '人民幣', symbol: '¥', flag: '🇨🇳', decimals: 2 },
  { code: 'KRW', name: '韓元', symbol: '₩', flag: '🇰🇷', decimals: 0 },
  { code: 'THB', name: '泰銖', symbol: '฿', flag: '🇹🇭', decimals: 0 },
  { code: 'VND', name: '越南盾', symbol: '₫', flag: '🇻🇳', decimals: 0 },
  { code: 'USD', name: '美金', symbol: 'US$', flag: '🇺🇸', decimals: 2 },
  { code: 'CAD', name: '加幣', symbol: 'CA$', flag: '🇨🇦', decimals: 2 },
]

/** @param {string} code */
export function getDisplayCurrency(code) {
  return DISPLAY_CURRENCIES.find((item) => item.code === code) ?? DISPLAY_CURRENCIES[0]
}

/** 這台裝置上次選的顯示幣別。會員仍以伺服器設定為準，這裡用來避免重新整理時先閃成澳幣。 */
export const DISPLAY_CURRENCY_KEY = 'et.displayCurrency'
/** 上次成功取得的匯率（1 AUD = rates[code]），讓非澳幣在匯率回來前就能用同一個幣別顯示。 */
export const FX_RATES_KEY = 'et.fxRates.v1'

/**
 * @typedef {{ getItem: (key: string) => string | null, setItem: (key: string, value: string) => void }} KeyValueStorage
 */

function browserStorage() {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

/** @param {KeyValueStorage | null | undefined} [storage] */
export function readSavedDisplayCurrency(storage = browserStorage()) {
  try {
    const code = storage?.getItem(DISPLAY_CURRENCY_KEY)
    return DISPLAY_CURRENCIES.some((item) => item.code === code) ? code : null
  } catch {
    return null
  }
}

/** @param {string} code @param {KeyValueStorage | null | undefined} [storage] */
export function saveDisplayCurrency(code, storage = browserStorage()) {
  try {
    if (!storage || !DISPLAY_CURRENCIES.some((item) => item.code === code)) return
    storage.setItem(DISPLAY_CURRENCY_KEY, code)
  } catch {
    /* 私密模式寫不進去時，這次開啟期間仍用記憶體裡的選擇 */
  }
}

/**
 * @param {KeyValueStorage | null | undefined} [storage]
 * @returns {Record<string, number> | null}
 */
export function readCachedRates(storage = browserStorage()) {
  try {
    const raw = JSON.parse(storage?.getItem(FX_RATES_KEY) || 'null')
    if (!raw || typeof raw !== 'object') return null
    /** @type {Record<string, number>} */
    const rates = {}
    for (const [code, value] of Object.entries(raw)) {
      const rate = Number(value)
      if (/^[A-Z]{3}$/.test(code) && Number.isFinite(rate) && rate > 0) rates[code] = rate
    }
    return Object.keys(rates).length ? rates : null
  } catch {
    return null
  }
}

/**
 * @param {Record<string, unknown> | null | undefined} rates
 * @param {KeyValueStorage | null | undefined} [storage]
 */
export function saveCachedRates(rates, storage = browserStorage()) {
  try {
    if (!storage || !rates) return
    /** @type {Record<string, number>} */
    const clean = {}
    for (const [code, value] of Object.entries(rates)) {
      const rate = Number(value)
      if (/^[A-Z]{3}$/.test(code) && Number.isFinite(rate) && rate > 0) clean[code] = rate
    }
    if (Object.keys(clean).length) storage.setItem(FX_RATES_KEY, JSON.stringify(clean))
  } catch {
    /* 沒有快取時，匯率回來前先顯示所選幣別的佔位，不改回澳幣 */
  }
}

/**
 * 實際能用的顯示幣別。匯率還沒回來時維持使用者選的幣別（pending），
 * 只有確認取不到匯率才退回 AUD，避免先畫澳幣再跳成台幣。
 * @param {string} code
 * @param {Record<string, number>} rates 1 AUD = rates[code]
 * @param {{ pending?: boolean }} [options] pending：匯率仍在取得，先不要改顯示成 AUD
 */
export function resolveDisplayCurrency(code, rates, options = {}) {
  const currency = getDisplayCurrency(code)
  if (currency.code === 'AUD') return { ...currency, rate: 1, fallback: false, pending: false }
  const rate = Number(rates?.[currency.code])
  if (Number.isFinite(rate) && rate > 0)
    return { ...currency, rate, fallback: false, pending: false }
  if (options.pending) return { ...currency, rate: null, fallback: false, pending: true }
  return {
    ...DISPLAY_CURRENCIES[0],
    rate: 1,
    fallback: true,
    requested: currency.code,
    pending: false,
  }
}

/**
 * AUD cents → 顯示幣別的金額文字，例如 NT$12,345、$1,234.56。
 * @param {number} cents AUD cents
 * @param {{ code: string, rate?: number | null, pending?: boolean } | null | undefined} currency resolveDisplayCurrency 的結果
 */
export function formatCentsIn(cents, currency) {
  if (currency?.pending) return `${getDisplayCurrency(currency.code).symbol}…`
  if (!currency || currency.code === 'AUD') return formatAud(cents)
  const info = getDisplayCurrency(currency.code)
  const rate = Number(currency.rate)
  const value = ((Number(cents) || 0) / 100) * (Number.isFinite(rate) ? rate : 0)
  const text = Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: info.decimals,
    maximumFractionDigits: info.decimals,
  })
  const rounded = Number(Math.abs(value).toFixed(info.decimals))
  return `${value < 0 && rounded !== 0 ? '-' : ''}${info.symbol}${text}`
}

/**
 * 隱藏金額：保留幣別符號，把數字（含正負號）換成 •••，不透露金額大小。
 * @param {string} text formatCentsIn 的結果，例如 "$1,240.00"、"-NT$300"
 */
export function maskAmount(text) {
  return String(text)
    .replace(/^-/, '')
    .replace(/[\d.,]+/, '•••')
}
