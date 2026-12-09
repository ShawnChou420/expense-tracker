// 相機偵測：只用 enumerateDevices 看裝置類型，不要求相機權限、不看 User Agent。
// 拍照入口用 <input capture>，由系統相機處理權限；這裡只決定要不要顯示「拍照」按鈕。

/**
 * 確定沒有相機才回傳 true。瀏覽器不支援、列表是空的（部分隱私模式）或出錯時都當作「不確定」，
 * 回傳 false 保留拍照入口（沒有相機時系統會改開檔案選擇）。
 * @param {{ enumerateDevices?: () => Promise<Array<{ kind: string }>> } | undefined} [mediaDevices]
 */
export async function hasNoCamera(mediaDevices = globalThis.navigator?.mediaDevices) {
  try {
    if (typeof mediaDevices?.enumerateDevices !== 'function') return false
    const devices = await mediaDevices.enumerateDevices()
    if (!Array.isArray(devices) || !devices.length) return false
    return !devices.some((device) => device.kind === 'videoinput')
  } catch {
    return false
  }
}
