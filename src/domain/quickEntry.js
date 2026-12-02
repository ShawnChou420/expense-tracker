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
