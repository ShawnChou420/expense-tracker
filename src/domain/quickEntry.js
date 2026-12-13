// Apple Pay 自動記帳（iPhone 捷徑）：畫面用到的小工具，放在 domain 方便測試。

/** 捷徑「Authorization」標頭要填的值 */
export function authorizationHeader(token) {
  return `Bearer ${String(token || '').trim()}`
}

/** 是否為 iPhone／iPad（捷徑只在 iOS 上有） */
export function isAppleMobile(userAgent = globalThis.navigator?.userAgent || '') {
  return (
    /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && /Mobile/.test(userAgent))
  )
}

/** 只顯示金鑰開頭，避免整把金鑰露在畫面上 */
export function maskKey(prefix) {
  return prefix ? `${prefix}••••••••` : ''
}

/**
 * 相容舊版一次性配對。禁止把任何長期金鑰交給 URL scheme。
 * @param {string} name
 * @param {string} key
 */
export function shortcutRunUrl(name, key) {
  if (!isPairingCode(key)) throw new Error('INVALID_PAIRING_CODE')
  return `shortcuts://run-shortcut?name=${encodeURIComponent(name)}&input=text&text=${encodeURIComponent(key)}`
}

/**
 * 捷徑連結時會呼叫 ping、更新最後使用時間：在按下「連結」之後（容許 5 秒時差）就算已連結。
 * @param {string | null | undefined} lastUsedAt ISO 時間
 * @param {number} requestedAt 按下連結的時間（毫秒）
 */
export function isRecentlyLinked(lastUsedAt, requestedAt) {
  if (!lastUsedAt || !requestedAt) return false
  return new Date(lastUsedAt).getTime() >= requestedAt - 5000
}

/**
 * 「重新連結」時沿用這台裝置上次產生的金鑰：只有伺服器上目前有效的金鑰和它同一把（前綴相同）才沿用，
 * 否則回傳 null，表示要產生新金鑰。這樣重新連結不會讓已經存在捷徑裡的金鑰失效。
 * @param {string | null | undefined} stored 這台裝置保存的金鑰
 * @param {{ active?: boolean, prefix?: string } | null | undefined} status 伺服器上的金鑰狀態
 */
export function reusableKey(stored, status) {
  if (!stored || !status?.active || !status.prefix) return null
  return /^qe_[A-Za-z0-9]{32}$/.test(stored) && stored.startsWith(status.prefix) ? stored : null
}

// ---- 設定 V2：一次性配對與四步驟設定精靈 ----

/** 後端 setupState（GET /api/quick-entry-token） */
export const SETUP_STATES = Object.freeze([
  'NOT_CONFIGURED',
  'PAIRING',
  'LINKED',
  'WAITING_FOR_TRANSACTION',
  'VERIFIED',
  'REVOKED',
])

/** 配對碼格式（etp_ ＋ 32 個英數字） */
export function isPairingCode(code) {
  return /^etp_[A-Za-z0-9]{32}$/.test(String(code || ''))
}

/**
 * 啟動 ET AutoPay 並傳入一次性配對碼。URL 只帶配對碼，不帶記帳金鑰。
 * @param {string} name 捷徑名稱
 * @param {string} code 配對碼
 */
export function pairingRunUrl(name, code) {
  if (!isPairingCode(code)) throw new Error('配對碼格式不正確')
  return shortcutRunUrl(name, code)
}

/**
 * 只有後端確認過的配對才算「帳號已連結」。
 * @param {{ setupState?: string } | null | undefined} status
 */
export function isSetupConfirmed(status) {
  return status?.setupState === 'WAITING_FOR_TRANSACTION' || status?.setupState === 'VERIFIED'
}

/**
 * 支出頁卡片：card＝顯示「開始設定」功能卡；status＝精簡連線狀態；none＝不顯示（讀取中或失敗）。
 * @param {{ guest: boolean, status: { setupState?: string } | null | undefined }} input
 */
export function applePayEntryMode({ guest, status }) {
  if (guest) return 'card'
  if (!status?.setupState) return 'none'
  return isSetupConfirmed(status) ? 'status' : 'card'
}

/**
 * 打開設定精靈時從哪一步開始（1–4）。以後端狀態為主，前端只記使用者自己確認過的步驟。
 * @param {{ setupState?: string } | null | undefined} status
 * @param {{ installed?: boolean, automationDone?: boolean } | null | undefined} saved
 */
export function wizardStartStep(status, saved) {
  if (isSetupConfirmed(status)) return saved?.automationDone ? 4 : 3
  if (status?.setupState === 'PAIRING' || saved?.installed) return 2
  return 1
}

/**
 * 配對狀態（GET /api/quick-entry/pair/status 的 state）→ 畫面結果。
 * LINKED＝成功；PAIRING／ACTIVATED＝還在等捷徑；EXPIRED＝捷徑沒有執行（可能沒安裝或名稱不同）；FAILED＝捷徑交換了金鑰但沒完成確認。
 * @param {string | undefined} state
 */
export function pairingOutcome(state) {
  if (state === 'LINKED') return 'linked'
  if (state === 'PAIRING' || state === 'ACTIVATED') return 'waiting'
  if (state === 'EXPIRED') return 'expired'
  if (state === 'FAILED') return 'failed'
  return 'unknown'
}

/** 完成步驟等待第一筆消費時，自動檢查的間隔與上限（超過上限改回手動「重新檢查」） */
export const AUTO_CHECK_INTERVAL_MS = 6_000
export const AUTO_CHECK_MAX_MS = 10 * 60_000

/**
 * 是否繼續自動檢查第一筆 Apple Pay 消費。
 * @param {{ startedAt: number, now: number }} timing
 */
export function shouldKeepAutoChecking({ startedAt, now }) {
  return Number.isFinite(startedAt) && now - startedAt < AUTO_CHECK_MAX_MS
}

/**
 * 帳本裡第一筆由 Apple Pay 自動記帳的支出（依建立時間最早；同時間以日期、ID 排序）。
 * 只讀取使用者自己的真實紀錄，用來在設定完成時讓使用者確認分類；沒有就回傳 null。
 * @param {Array<{ id?: string, source?: string, createdAt?: string, date?: string }> | null | undefined} expenses
 */
export function firstAutoExpense(expenses) {
  const auto = (expenses ?? []).filter((expense) => expense?.source === 'APPLE_PAY')
  if (!auto.length) return null
  const key = (/** @type {any} */ expense) =>
    `${expense.createdAt ?? ''}|${expense.date ?? ''}|${expense.id ?? ''}`
  return [...auto].sort((a, b) => key(a).localeCompare(key(b)))[0]
}
