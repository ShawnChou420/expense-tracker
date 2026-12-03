// 這台裝置最後一次產生的快速記帳金鑰：讓「重新連結」可以把同一把再交給捷徑，而不是每次都換新的。
// 只存在這台裝置；登出時清掉。讀寫失敗（無痕模式等）就當作沒有，重新連結時會產生新金鑰。
const STORAGE_KEY = 'expense-tracker.quick-entry-key'

export function loadQuickEntryKey() {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

/** @param {string} key */
export function saveQuickEntryKey(key) {
  try {
    localStorage.setItem(STORAGE_KEY, key)
  } catch {
    // ignore
  }
}

export function forgetQuickEntryKey() {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore
  }
}
