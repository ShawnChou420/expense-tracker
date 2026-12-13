// 品牌設定集中在這裡：之後更換產品名稱、主色或圖示時只改這個檔案。
// 這個檔案也會被 vite.config.js 在建置時讀取（產生 PWA manifest、深層連結頁），
// 所以只能放純資料，不可 import Vue 或任何瀏覽器 API。

export const BRAND = Object.freeze({
  /** 正式產品名稱（瀏覽器分頁、PWA、首頁）。目前暫時保留 Expense Tracker */
  name: 'Expense Tracker',
  /** 主畫面圖示下方的短名稱（PWA short_name，建議 12 字元內） */
  shortName: 'Expense Tracker',
  /** 首頁的主題文字，不是正式產品名稱 */
  theme: 'My Australian Life',
  /** 品牌主色（與 base.css 的 --color-primary 相同） */
  color: '#1268da',
  /** 啟動畫面與 PWA 背景色 */
  background: '#f7f8fa',
})

/**
 * 可直接開啟的網址（靜態網站沒有伺服器端路由，建置時會為每個路徑產生一份 index.html）。
 * App 開啟後依路徑打開對應畫面，再把網址改回 `/`。
 */
export const DEEP_LINKS = Object.freeze({
  '/login': 'login',
  '/signup': 'register',
  '/register': 'register',
})
