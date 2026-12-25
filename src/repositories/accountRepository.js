import { apiRequest, authToken } from '../services/authSession.js'
import { normalizeNickname } from '../domain/account.js'

// 會員資料只存在後端；訪客模式沒有帳號資料，呼叫時直接拒絕。
function requireMember() {
  if (!authToken.value) throw new Error('請先登入')
}

export const accountRepository = {
  /** @returns {Promise<{ email: string, nickname: string | null, createdAt: string | null, hasPassword?: boolean, googleLinked?: boolean }>} */
  async get() {
    requireMember()
    return apiRequest('/account')
  },
  /** @param {string} nickname 空字串代表清除 */
  async saveNickname(nickname) {
    requireMember()
    return apiRequest('/account/profile', {
      method: 'PUT',
      body: { nickname: normalizeNickname(nickname) },
    })
  },
  /** 成功後後端會撤銷此會員其他裝置的登入，目前這個 token 保留。 */
  async changePassword(currentPassword, newPassword) {
    requireMember()
    return apiRequest('/account/password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    })
  },
  /** 刪除帳號與所有私人資料；成功後後端已刪除所有 session，前端需自行清除登入狀態。 */
  async deleteAccount(password, googleIdToken = '') {
    requireMember()
    const body = !password && googleIdToken ? { googleIdToken } : { password }
    return apiRequest('/account/delete', { method: 'POST', body })
  },
  /** Apple Pay 自動記帳：目前金鑰狀態（不含金鑰本身） */
  async quickEntryStatus() {
    requireMember()
    return apiRequest('/quick-entry-token')
  },
  /** 產生新金鑰（舊的立即停用）；完整金鑰只在這次回傳 */
  async issueQuickEntryKey() {
    requireMember()
    return apiRequest('/quick-entry-token', { method: 'POST' })
  },
  async revokeQuickEntryKey() {
    requireMember()
    return apiRequest('/quick-entry-token', { method: 'DELETE' })
  },
  /** 設定 V2：產生 5 分鐘有效的一次性配對碼（不停用現有金鑰） */
  async pairQuickEntry() {
    requireMember()
    return apiRequest('/quick-entry/pair', { method: 'POST' })
  },
  /** 設定 V2：查詢自己某次配對的狀態（不含配對碼或金鑰） */
  async quickEntryPairStatus(pairingId) {
    requireMember()
    return apiRequest(`/quick-entry/pair/status?pairingId=${encodeURIComponent(pairingId)}`)
  },
}
