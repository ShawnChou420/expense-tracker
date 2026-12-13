import { guestExtrasStore } from '../services/guestExtrasStore.js'
import { resetGuestShopping } from './shoppingRepository.js'
import { resetGuestLeaveBlackouts } from './leaveBlackoutRepository.js'
import { resetGuestBlackoutNotices } from './blackoutNoticeRepository.js'
import { resetGuestVisaJourney } from './visaJourneyRepository.js'

/**
 * 清除訪客的採買清單、禁休日、禁休公告、集簽設定（記憶體與這台裝置保存的資料）。
 * 只在「清除這台裝置的訪客資料」或登入後訪客資料已全部匯入帳號時呼叫；不影響任何會員資料。
 */
export function clearGuestExtras() {
  resetGuestShopping()
  resetGuestLeaveBlackouts()
  resetGuestBlackoutNotices()
  resetGuestVisaJourney()
  guestExtrasStore.clear()
}
