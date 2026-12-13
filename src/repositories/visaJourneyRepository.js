import { apiRequest, authToken } from '../services/authSession.js'
import { normalizeVisaJourney } from '../domain/visaJourney.js'

import { readGuest, writeGuest, onGuestCleared } from '../services/guestData.js'

/** @type {import('../domain/visaJourney.js').VisaJourneySettings | null} */
let guestJourney = readGuest('visa')[0] ?? null
onGuestCleared(() => {
  guestJourney = null
})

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
      writeGuest('visa', [journey])
      return { ...journey }
    }
    const result = await apiRequest('/visa-journey', { method: 'PUT', body: journey })
    return normalizeVisaJourney(result?.journey)
  },
}

export function getGuestVisaJourney() {
  return guestJourney ? { ...guestJourney } : null
}
