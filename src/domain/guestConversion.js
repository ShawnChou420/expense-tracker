/**
 * 訪客轉會員的提示頻率規則（純函式）。狀態的讀寫在 src/services/guestConversion.js。
 *
 * - 完成費率的柔性提示只出現一次（payPromptShownAt 有值就不再顯示）
 * - 本次 Session 按過略過，就不再主動彈出任何提示
 * - 兩次主動提示至少間隔 cooldownHours
 * - 明確需要帳號的正式操作（required）不受上面限制
 */

export const CONVERSION_CONFIG = Object.freeze({
  /** 主動提示的冷卻時間（小時） */
  cooldownHours: 24,
})

export const SIGNUP_SOURCES = Object.freeze([
  'PAY_RATE_COMPLETED',
  'SAVING_GOAL_SAVE',
  'JOURNEY_SAVE',
  'SCHEDULE_SAVE',
  'EXPENSE_SAVE',
  'DIARY_SAVE',
  'PHOTO_UPLOAD',
  'AUTO_EXPENSE_SETUP',
  'MANUAL_SIGNUP',
])

/**
 * @typedef {{ payPromptShownAt: string | null, lastPromptAt: string | null, dismissedAt: string | null, source: string | null }} ConversionState
 */

/** @returns {ConversionState} */
export function createConversionState() {
  return { payPromptShownAt: null, lastPromptAt: null, dismissedAt: null, source: null }
}

/**
 * 讀回來的狀態可能是舊版或被手動改過：只留已知欄位，型別不對就當成沒有。
 * @param {any} raw
 * @returns {ConversionState}
 */
export function normalizeConversionState(raw) {
  const base = createConversionState()
  if (!raw || typeof raw !== 'object') return base
  const time = (/** @type {unknown} */ value) =>
    typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null
  return {
    payPromptShownAt: time(raw.payPromptShownAt),
    lastPromptAt: time(raw.lastPromptAt),
    dismissedAt: time(raw.dismissedAt),
    source: SIGNUP_SOURCES.includes(raw.source) ? raw.source : null,
  }
}

/**
 * 是否顯示「你的薪資設定已完成！」柔性提示。
 * @param {ConversionState} state
 * @param {{ now: Date, sessionDismissed: boolean, cooldownHours?: number }} context
 */
export function shouldShowPayPrompt(
  state,
  { now, sessionDismissed, cooldownHours = CONVERSION_CONFIG.cooldownHours },
) {
  if (sessionDismissed || state.payPromptShownAt) return false
  return isOutsideCooldown(state.lastPromptAt, now, cooldownHours)
}

/**
 * @param {string | null} lastPromptAt
 * @param {Date} now
 * @param {number} cooldownHours
 */
export function isOutsideCooldown(lastPromptAt, now, cooldownHours) {
  if (!lastPromptAt) return true
  const last = Date.parse(lastPromptAt)
  if (Number.isNaN(last)) return true
  // 時間倒退（裝置時鐘被調整）時視為仍在冷卻，避免重複提示
  return now.getTime() - last >= cooldownHours * 3_600_000
}

/** 登入後可以返回的站內分頁（App 沒有 URL 路由；不接受任何網址，避免 Open Redirect） */
export const SAFE_RETURN_TABS = Object.freeze([
  'dashboard',
  'payroll',
  'finances',
  'expenses',
  'trips',
  'more',
  'shopping',
  'journey',
  'stats',
  'ledger',
])

/** @param {unknown} tab */
export function isSafeReturnTab(tab) {
  return typeof tab === 'string' && SAFE_RETURN_TABS.includes(tab)
}
