import { ref } from '../lib/state.js'
import { browserStorage, createJsonStore } from './safeStorage.js'
import { normalizeJourney } from '../domain/lifeJourney.js'

/**
 * 會員的旅程設定（抵澳日、城市、離澳日、目標）：Phase 1 只存在這台裝置，依帳號分開。
 * key 用帳號 Email 的雜湊，不把 Email 明文寫進 LocalStorage。
 * 之後若新增 life_journey 資料表，改成讀寫 API 即可（呼叫端不變）。
 */
const PREFIX = 'et.lifeJourney.'
const store = createJsonStore(browserStorage())
/** 每次保存加一：首頁用來重新讀取（例如登入後才把訪客的旅程搬進來） */
export const journeyVersion = ref(0)

/** FNV-1a 32-bit：只用來分開不同帳號的 key，不是安全用途 */
export function ownerKey(/** @type {string} */ email) {
  let hash = 0x811c9dc5
  for (const char of String(email).trim().toLowerCase()) {
    hash ^= char.codePointAt(0) ?? 0
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(36)
}

export const memberJourneyStore = {
  /** @param {string} email */
  load(email) {
    return email ? normalizeJourney(store.read(PREFIX + ownerKey(email))) : null
  },
  /** @param {string} email @param {unknown} journey */
  save(email, journey) {
    if (!email) return null
    const value = normalizeJourney(journey)
    if (value) store.write(PREFIX + ownerKey(email), value)
    else store.remove(PREFIX + ownerKey(email))
    journeyVersion.value += 1
    return value
  },
}
