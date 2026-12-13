import { apiRequest, authToken } from '../services/authSession.js'
import {
  normalizeLeaveBlackout,
  removeLeaveBlackout,
  upsertLeaveBlackout,
} from '../domain/leaveBlackouts.js'

import { readGuest, writeGuest, onGuestCleared } from '../services/guestData.js'
let guestBlackouts = readGuest('blackouts').filter((item) => item?.date)
onGuestCleared(() => {
  guestBlackouts = []
})

export const leaveBlackoutRepository = {
  async list() {
    if (authToken.value) return (await apiRequest('/leave-blackouts')).map(normalizeLeaveBlackout)
    return guestBlackouts.map((item) => ({ ...item }))
  },
  async save(value) {
    const blackout = normalizeLeaveBlackout(value)
    if (authToken.value)
      return apiRequest(`/leave-blackouts/${blackout.date}`, {
        method: 'PUT',
        body: { reason: blackout.reason },
      })
    guestBlackouts = upsertLeaveBlackout(guestBlackouts, blackout)
    writeGuest('blackouts', guestBlackouts)
    return blackout
  },
  async remove(date) {
    if (authToken.value) return apiRequest(`/leave-blackouts/${date}`, { method: 'DELETE' })
    guestBlackouts = removeLeaveBlackout(guestBlackouts, date)
    writeGuest('blackouts', guestBlackouts)
    return null
  },
}

export function getGuestLeaveBlackouts() {
  return guestBlackouts.map((item) => ({ ...item }))
}
