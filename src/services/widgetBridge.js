import { watch } from '../lib/state.js'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { buildWidgetSnapshot } from '../domain/widgetSnapshot.js'

/**
 * iPhone 主畫面小工具同步：把班表整理成快照（src/domain/widgetSnapshot.js），
 * 交給原生外掛 WidgetBridge（ios/App/App/WidgetBridge.swift）寫進 App Group，小工具再讀出來顯示。
 * 只在 iOS App 內執行；網頁版與 Android 直接略過。同步失敗不影響 App 本身。
 */

/** @type {{ saveSnapshot: (options: { json: string }) => Promise<void> }} */
const WidgetBridge = registerPlugin('WidgetBridge')

export const isWidgetSupported = () => Capacitor.getPlatform() === 'ios'

/** @param {any[]} records */
export async function syncHomeWidget(records, now = new Date()) {
  if (!isWidgetSupported()) return
  try {
    await WidgetBridge.saveSnapshot({ json: JSON.stringify(buildWidgetSnapshot(records, now)) })
  } catch {
    // 小工具同步失敗不影響記帳
  }
}

/**
 * 班表有變動、或 App 回到前景時同步（登出後班表變空，小工具也會一起清空）。
 * @param {import('../lib/state.js').Ref<any[]>} records
 */
export function useHomeWidgetSync(records) {
  if (!isWidgetSupported()) return
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer
  const schedule = () => {
    clearTimeout(timer)
    timer = setTimeout(() => syncHomeWidget(records.value), 500)
  }
  watch(records, schedule, { deep: true, immediate: true })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') schedule()
  })
}
