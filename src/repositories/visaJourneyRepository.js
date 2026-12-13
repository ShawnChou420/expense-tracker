import { apiRequest, authToken } from '../services/authSession.js'
import { normalizeVisaJourney } from '../domain/visaJourney.js'
import { guestExtrasStore } from '../services/guestExtrasStore.js'

// 訪客的集簽設定保存在這台裝置（guestExtrasStore）；會員保存在 PostgreSQL（visa_journey）。
/** @returns {import('../domain/visaJourney.js').VisaJourneySettings | null} */
function loadGuestJourney() {
  const saved = guestExtrasStore.read('visa')
  if (!saved) return null
  try {
    return normalizeVisaJourney(saved)
  } catch {
    return null
  }
}
/** @type {import('../domain/visaJourney.js').VisaJourneySettings | null} */
let guestJourney = loadGuestJourney()

export const visaJourneyRepository = {
  /** 尚未設定時回傳 null（首頁顯示首次設定） */
  async load() {
    if (!authToken.value) return guestJourney ? { ...guestJourney } : null
    const result = await apiRequest('/visa-journey')
    return result?.journey ? normalizeVisaJourney(result.journey) : null
  },
  /** @param {import('../domain/visaJourney.js').VisaJourneySettings} settings */
  async save(settings) {
    const journey = normalizeVisaJourney(settings)
    if (!authToken.value) {
      guestJourney = journey
      guestExtrasStore.write('visa', journey)
      return { ...journey }
    }
    const result = await apiRequest('/visa-journey', { method: 'PUT', body: journey })
    return normalizeVisaJourney(result?.journey)
  },
}

export function getGuestVisaJourney() {
  return guestJourney ? { ...guestJourney } : null
}

/** 清除記憶體中的訪客集簽設定（保存的資料由 guestExtrasStore.clear() 清除） */
export function resetGuestVisaJourney() {
  guestJourney = null
}
