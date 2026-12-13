import { apiRequest, authToken } from '../services/authSession.js'
import { normalizeBlackoutNotice, upsertBlackoutNotice } from '../domain/leaveBlackouts.js'

import { readGuest, writeGuest, onGuestCleared } from '../services/guestData.js'

/** @type {Array<ReturnType<typeof normalizeBlackoutNotice>>} */
let guestNotices = readGuest('notices').filter((item) => item?.id)
onGuestCleared(() => {
  guestNotices = []
})

export const blackoutNoticeRepository = {
  async list() {
    if (authToken.value) return (await apiRequest('/blackout-notices')).map(normalizeBlackoutNotice)
    return guestNotices.map((item) => ({ ...item }))
  },
  /** @param {any} value */
  async save(value) {
    const notice = normalizeBlackoutNotice(value)
    if (authToken.value)
      return normalizeBlackoutNotice(
        await apiRequest(`/blackout-notices/${encodeURIComponent(notice.id)}`, {
          method: 'PUT',
          body: notice,
        }),
      )
    guestNotices = upsertBlackoutNotice(guestNotices, notice)
    writeGuest('notices', guestNotices)
    return notice
  },
  /** @param {string} id */
  async remove(id) {
    if (authToken.value)
      return apiRequest(`/blackout-notices/${encodeURIComponent(id)}`, { method: 'DELETE' })
    guestNotices = guestNotices.filter((item) => item.id !== id)
    writeGuest('notices', guestNotices)
    return null
  },
}

export function getGuestBlackoutNotices() {
  return guestNotices.map((item) => ({ ...item }))
}
