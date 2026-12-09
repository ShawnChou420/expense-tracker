import { browserStorage, createJsonStore } from './safeStorage.js'
import { createGuestExtras, migrateGuestExtras } from '../domain/guestLedger.js'

/**
 * 訪客的採買清單、禁休日、禁休公告、集簽設定保存在這台裝置（與 guestLedgerStore 相同規則）。
 * 只有訪客寫入路徑會呼叫；登入並完成匯入、或清除訪客資料時清除。
 */
export const GUEST_EXTRAS_KEY = 'et.guestExtras'

/** @typedef {import('../domain/guestLedger.js').GuestExtras} GuestExtras */
/** @typedef {'shopping' | 'blackouts' | 'notices' | 'visa'} GuestExtrasKind */

/** @param {import('./safeStorage.js').StorageLike | null} storage */
export function createGuestExtrasStore(storage) {
  const store = createJsonStore(storage)
  let extras = migrateGuestExtras(store.read(GUEST_EXTRAS_KEY))
  if (!extras) store.remove(GUEST_EXTRAS_KEY)

  return {
    /**
     * @template {GuestExtrasKind} K
     * @param {K} kind
     * @returns {GuestExtras[K]}
     */
    read(kind) {
      const value = (extras ?? createGuestExtras())[kind]
      return value === null ? value : JSON.parse(JSON.stringify(value))
    },
    /**
     * @param {GuestExtrasKind} kind
     * @param {unknown} value
     */
    write(kind, value) {
      const next = migrateGuestExtras({
        ...(extras ?? createGuestExtras()),
        [kind]: value,
        updatedAt: new Date().toISOString(),
      })
      if (!next) return false
      extras = next
      return store.write(GUEST_EXTRAS_KEY, next)
    },
    clear() {
      extras = null
      store.remove(GUEST_EXTRAS_KEY)
    },
  }
}

export const guestExtrasStore = createGuestExtrasStore(browserStorage())
