import { sanitizeEvent } from '../domain/analyticsEvents.js'

/**
 * 基本轉換事件追蹤。事件只接受白名單與去識別化屬性（sanitizeEvent）。
 * Phase 1 沒有後端收集端：事件只放在記憶體環形緩衝，開發模式印在 console，不增加任何服務費用。
 * 之後要接收集端時呼叫 setAnalyticsSink。
 */
const BUFFER_SIZE = 50
/** @type {Array<{ name: string, props: Record<string, string>, at: number }>} */
const buffer = []
/** @type {null | ((event: { name: string, props: Record<string, string>, at: number }) => void)} */
let sink = null
/** 每個 Session 只記一次的事件（例如 guest_home_view） */
const onceKeys = new Set()

/** @param {typeof sink} next */
export function setAnalyticsSink(next) {
  sink = next
}

/**
 * @param {string} name
 * @param {Record<string, unknown>} [props]
 * @param {{ once?: boolean }} [options]
 */
export function track(name, props = {}, { once = false } = {}) {
  const event = sanitizeEvent(name, props)
  if (!event) return
  if (once) {
    if (onceKeys.has(name)) return
    onceKeys.add(name)
  }
  const entry = { ...event, at: Date.now() }
  buffer.push(entry)
  if (buffer.length > BUFFER_SIZE) buffer.shift()
  try {
    sink?.(entry)
  } catch {
    // 收集端失敗不影響畫面
  }
  if (import.meta.env?.DEV) console.debug('[analytics]', entry.name, entry.props)
}

/** 只供測試與除錯 */
export function getTrackedEvents() {
  return [...buffer]
}
