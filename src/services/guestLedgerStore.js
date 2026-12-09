import { browserStorage, createJsonStore } from './safeStorage.js'
import { createGuestLedger, migrateGuestLedger } from '../domain/guestLedger.js'

/**
 * 訪客帳本（班表、支出、收支、車資、乘客）保存在這台裝置的 LocalStorage。
 * - 只有訪客（未登入）時才會寫入；會員資料一律走 API，不會寫進這裡。
 * - Storage 不可用（無痕、被封鎖）或容量不足時，退回這次開啟的記憶體，畫面照常運作。
 * - 登入並完成匯入、或使用者按「清除這台裝置的訪客資料」時清除。
 */
export const GUEST_LEDGER_KEY = 'et.guestLedger'

/** @typedef {import('../domain/guestLedger.js').GuestLedger} GuestLedger */
/** @typedef {typeof import('../domain/guestLedger.js').GUEST_LEDGER_KINDS[number]} GuestLedgerKind */

/** @param {import('./safeStorage.js').StorageLike | null} storage */
export function createGuestLedgerStore(storage) {
  const store = createJsonStore(storage)
  let ledger = migrateGuestLedger(store.read(GUEST_LEDGER_KEY))
  // 壞掉或舊版的帳本直接移除，避免每次開啟都重新解析
  if (!ledger) store.remove(GUEST_LEDGER_KEY)

  return {
    /**
     * 讀取某一類紀錄（複本）
     * @param {GuestLedgerKind} kind
     * @returns {any[]}
     */
    read(kind) {
      return ledger ? JSON.parse(JSON.stringify(ledger[kind])) : []
    },
    /**
     * 整類覆寫（呼叫端傳入目前完整清單）
     * @param {GuestLedgerKind} kind
     * @param {any[]} items
     */
    write(kind, items) {
      const base = ledger ?? createGuestLedger()
      const next = migrateGuestLedger({
        ...base,
        [kind]: items,
        updatedAt: new Date().toISOString(),
      })
      if (!next) return false
      ledger = next
      return store.write(GUEST_LEDGER_KEY, next)
    },
    clear() {
      ledger = null
      store.remove(GUEST_LEDGER_KEY)
    },
  }
}

export const guestLedgerStore = createGuestLedgerStore(browserStorage())
