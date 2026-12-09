import { apiRequest, authToken } from '../services/authSession.js'
import {
  normalizeLeaveBlackout,
  removeLeaveBlackout,
  upsertLeaveBlackout,
} from '../domain/leaveBlackouts.js'
import { guestExtrasStore } from '../services/guestExtrasStore.js'

// 訪客的禁休日保存在這台裝置（guestExtrasStore）；會員保存在 PostgreSQL。
/** @param {any[]} items */
function loadGuestBlackouts(items) {
  return items.flatMap((item) => {
    try {
      return [normalizeLeaveBlackout(item)]
    } catch {
      return []
    }
  })
}
let guestBlackouts = loadGuestBlackouts(guestExtrasStore.read('blackouts'))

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
    guestExtrasStore.write('blackouts', guestBlackouts)
    return blackout
  },
  async remove(date) {
    if (authToken.value) return apiRequest(`/leave-blackouts/${date}`, { method: 'DELETE' })
    guestBlackouts = removeLeaveBlackout(guestBlackouts, date)
    guestExtrasStore.write('blackouts', guestBlackouts)
    return null
  },
}

export function getGuestLeaveBlackouts() {
  return guestBlackouts.map((item) => ({ ...item }))
}

/** 清除記憶體中的訪客禁休日（保存的資料由 guestExtrasStore.clear() 清除） */
export function resetGuestLeaveBlackouts() {
  guestBlackouts = []
}
