import { readGuest, writeGuest, onGuestCleared } from '../services/guestData.js'
import { nextTick, watch } from '../lib/state.js'
import { apiRequest, authToken } from '../services/authSession.js'
import { normalizeWorkRecord } from '../utils/workRecord.js'
import { createWorkRecordSync } from './workRecordSync.js'

/**
 * 訪客班表只在本機保存；會員班表同步到 API。
 * 會員同步只送出與伺服器上次確認狀態不同的紀錄（見 workRecordSync.js），
 * 而且必須等 loadMemberRecords() 為目前 token 建立基準後才開始，
 * 避免登入過程中把訪客班表誤寫進會員帳號。
 */
export function useWorkRecordsPersistence(records, onError, syncOptions = {}) {
  let guestRecords = readGuest('work')
    .filter(
      (row) => row && Number.isSafeInteger(Number(row.id)) && typeof row.workDate === 'string',
    )
    .map(normalizeWorkRecord)
  let memberOwner = null
  onGuestCleared(() => {
    guestRecords = []
    if (!authToken.value && !memberOwner) records.value = []
  })
  const sync = createWorkRecordSync({
    request: apiRequest,
    getToken: () => authToken.value,
    onError,
    ...syncOptions,
  })

  watch(
    records,
    (next) => {
      // 401 或切換帳號的空窗期，畫面可能仍是會員的班表。不可寫到訪客儲存。
      if (!authToken.value) {
        if (memberOwner) return
        guestRecords = next.map((record) => ({ ...record }))
        writeGuest('work', guestRecords)
        return
      }
      // 會員：只同步有差異的紀錄
      if (memberOwner === authToken.value) sync.update(next)
    },
    { deep: true },
  )

  /** @param {Array<any>} [preloaded] 登入流程剛讀到的同一份 /work-records，提供時不再重複請求 */
  async function loadMemberRecords(preloaded) {
    const token = authToken.value
    const loaded = preloaded ?? (await apiRequest('/work-records'))
    if (!token || token !== authToken.value) return
    memberOwner = token
    const normalized = loaded.map(normalizeWorkRecord)
    // 先設定基準再更新畫面，剛載入的紀錄不會被重新上傳
    sync.reset(token, normalized)
    records.value = normalized
    await nextTick()
  }

  async function restoreGuestRecords() {
    // 先停止會員同步，再換回訪客資料
    if (authToken.value) return
    sync.detach()
    memberOwner = null
    records.value = guestRecords.map((record) => ({ ...record }))
    await nextTick()
  }

  /** 訪客班表已匯入帳號或使用者要求清除：清掉訪客副本與保存的資料（不動目前畫面上的會員班表） */
  function clearGuestRecords() {
    guestRecords = []
    writeGuest('work', [])
  }

  return {
    clearGuestRecords,
    getGuestRecords: () => guestRecords.map((record) => ({ ...record })),
    loadMemberRecords,
    restoreGuestRecords,
    flush: () => sync.flush(),
    hasPendingChanges: () => sync.hasPendingChanges(),
  }
}
