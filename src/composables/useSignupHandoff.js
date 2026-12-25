import { ref } from '../lib/state.js'
import { authToken } from '../services/authSession.js'

// 訪客轉會員的邀請狀態，放在模組層級讓首頁與班表頁共用；只存在本次開啟的記憶體。
/** 第一次帶來結果的來源：shift＝已記的班表／費率，expense＝週預算／支出 */
const invite = ref(/** @type {null | { source: 'shift' | 'expense' }} */ (null))
/** 按「繼續當訪客」後，本次訪客期間不再顯示 */
const dismissed = ref(false)
/** 按「建立帳號並保留資料」時記下來源與返回畫面，登入成功後回到這裡 */
/** next: 'quick-entry'＝回到原畫面後再打開帳號頁的 Apple Pay 設定 */
const handoff = ref(
  /** @type {null | { source: 'shift' | 'expense', tab: string, date: string, next?: 'quick-entry' }} */ (
    null
  ),
)

export function useSignupHandoff() {
  return {
    invite,
    dismissed,
    handoff,
    /** 儲存第一班或第一筆支出後呼叫；已有邀請或已關閉時不改變 */
    trigger(/** @type {'shift' | 'expense'} */ source) {
      if (authToken.value || dismissed.value || invite.value) return
      invite.value = { source }
    },
    dismiss() {
      dismissed.value = true
    },
  }
}
