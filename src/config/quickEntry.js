// Apple Pay 自動記帳用的 iPhone 捷徑（公開的 iCloud 分享連結，不含任何金鑰或配對碼）。
// 名稱要和捷徑 App 裡的名稱完全一樣，App 才能用 shortcuts://run-shortcut 把配對碼交給它。
export const QUICK_ENTRY_SHORTCUT_NAME =
  import.meta.env?.VITE_QUICK_ENTRY_SHORTCUT_NAME || 'ET AutoPay'

/** 新版捷徑版本（與 docs/shortcuts/build_shortcut.py 的 VERSION 一致） */
export const QUICK_ENTRY_SHORTCUT_VERSION = '2.0.0'

/** 舊版捷徑名稱：既有使用者繼續可用，進階設定裡的「舊版捷徑重新連結」會用到 */
export const QUICK_ENTRY_LEGACY_SHORTCUT_NAME = 'Expense Tracker 記帳'

// 開發者簽署新版捷徑、在 iPhone 分享後填入；也可以用環境變數覆寫。
// 未設定時畫面顯示「尚未開放安裝」，不使用無效或舊版連結。
export const QUICK_ENTRY_SHORTCUT_URL = import.meta.env?.VITE_QUICK_ENTRY_SHORTCUT_URL || ''
