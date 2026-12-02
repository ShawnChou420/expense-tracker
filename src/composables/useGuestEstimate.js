import { ref } from 'vue'
import { getMinimumWage } from '../domain/minimumWage.js'
import { QUICK_HOURS, QUICK_LIVING, QUICK_RENT } from '../domain/quickEstimate.js'
import { formatLocalDate } from '../domain/date.js'

// 訪客快速試算的輸入值放在模組層級：離開首頁或收起試算後回來，數字仍在。
// 只存在這次開啟的記憶體，不寫入任何正式設定、預算或帳本。
const wage = getMinimumWage(formatLocalDate(new Date()))
const defaults = {
  rateCents: wage.hourlyCents,
  hoursHundredths: QUICK_HOURS.defaultHundredths,
  rentCents: QUICK_RENT.defaultCents,
  livingCents: QUICK_LIVING.defaultCents,
}
const state = ref({ ...defaults })

export function useGuestEstimate() {
  return {
    wage,
    defaults,
    state,
    reset() {
      state.value = { ...defaults }
    },
  }
}
