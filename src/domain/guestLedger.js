/**
 * 訪客帳本（班表、支出、收支、車資、乘客）在這台裝置的保存格式與版本轉換（純函式）。
 * 讀寫在 src/services/guestLedgerStore.js。
 *
 * 規則：
 * - 只放訪客自己輸入的紀錄；不放密碼、Token、銀行或卡號，也不放任何會員資料。
 * - 壞掉的項目逐筆丟棄（沒有 id 的物件），不讓整份帳本失效。
 * - 每類最多保存 MAX_ITEMS 筆，避免 LocalStorage 爆量；超過時保留最新加入的。
 */
export const GUEST_LEDGER_VERSION = 1
export const MAX_ITEMS = 2000

export const GUEST_LEDGER_KINDS = /** @type {const} */ ([
  'expenses',
  'entries',
  'trips',
  'passengers',
  'workRecords',
])

/**
 * @typedef {{ schemaVersion: number, expenses: any[], entries: any[], trips: any[], passengers: any[],
 *   workRecords: any[], updatedAt: string | null }} GuestLedger
 */

/** @returns {GuestLedger} */
export function createGuestLedger() {
  return {
    schemaVersion: GUEST_LEDGER_VERSION,
    expenses: [],
    entries: [],
    trips: [],
    passengers: [],
    workRecords: [],
    updatedAt: null,
  }
}

/** @param {unknown} list */
function normalizeList(list) {
  if (!Array.isArray(list)) return []
  const items = list.filter(
    (item) =>
      item &&
      typeof item === 'object' &&
      !Array.isArray(item) &&
      (typeof item.id === 'string' || typeof item.id === 'number') &&
      String(item.id).length > 0,
  )
  // 深拷貝，避免外部修改影響保存的資料
  return JSON.parse(JSON.stringify(items.slice(-MAX_ITEMS)))
}

/**
 * 讀回來的帳本轉成目前版本；無法辨識就回傳 null（呼叫端改用空帳本）。
 * @param {any} raw
 * @returns {GuestLedger | null}
 */
export function migrateGuestLedger(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  if (raw.schemaVersion !== GUEST_LEDGER_VERSION) return null
  const ledger = createGuestLedger()
  for (const kind of GUEST_LEDGER_KINDS) ledger[kind] = normalizeList(raw[kind])
  ledger.updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt : null
  return ledger
}

/** @param {GuestLedger | null} ledger */
export function isGuestLedgerEmpty(ledger) {
  if (!ledger) return true
  return GUEST_LEDGER_KINDS.every((kind) => ledger[kind].length === 0)
}
