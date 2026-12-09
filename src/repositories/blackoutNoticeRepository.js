import { apiRequest, authToken } from '../services/authSession.js'
import { normalizeBlackoutNotice, upsertBlackoutNotice } from '../domain/leaveBlackouts.js'
import { guestExtrasStore } from '../services/guestExtrasStore.js'

// 訪客的禁休公告保存在這台裝置（guestExtrasStore）；會員保存在 PostgreSQL（leave_blackout_notice）。
/** @type {Array<ReturnType<typeof normalizeBlackoutNotice>>} */
let guestNotices = guestExtrasStore.read('notices').flatMap((item) => {
  try {
    return [normalizeBlackoutNotice(item)]
  } catch {
    return []
  }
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
    guestExtrasStore.write('notices', guestNotices)
    return notice
  },
  /** @param {string} id */
  async remove(id) {
    if (authToken.value)
      return apiRequest(`/blackout-notices/${encodeURIComponent(id)}`, { method: 'DELETE' })
    guestNotices = guestNotices.filter((item) => item.id !== id)
    guestExtrasStore.write('notices', guestNotices)
    return null
  },
}

export function getGuestBlackoutNotices() {
  return guestNotices.map((item) => ({ ...item }))
}

/** 清除記憶體中的訪客禁休公告（保存的資料由 guestExtrasStore.clear() 清除） */
export function resetGuestBlackoutNotices() {
  guestNotices = []
}
