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
 * 執行已安裝的捷徑並把金鑰當成文字輸入傳進去（捷徑收到 qe_ 開頭的文字就存起來）。
 * @param {string} name 捷徑名稱（可含中文）
 * @param {string} key 快速記帳金鑰
 */
export function shortcutRunUrl(name, key) {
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
