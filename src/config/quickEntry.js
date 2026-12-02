// Apple Pay 自動記帳用的 iPhone 捷徑（公開的 iCloud 分享連結，不含任何金鑰）。
// 名稱要和捷徑 App 裡的名稱完全一樣，App 才能用 shortcuts://run-shortcut 把金鑰交給它。
export const QUICK_ENTRY_SHORTCUT_NAME =
  import.meta.env?.VITE_QUICK_ENTRY_SHORTCUT_NAME || 'Expense Tracker 記帳'

// 使用者用新的捷徑檔（不含金鑰）分享後填入；也可以用環境變數覆寫
export const QUICK_ENTRY_SHORTCUT_URL = import.meta.env?.VITE_QUICK_ENTRY_SHORTCUT_URL || ''
