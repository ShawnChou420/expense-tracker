import { ref, watch } from '../lib/state.js'
import { getMinimumWage } from '../domain/minimumWage.js'
import { QUICK_HOURS, QUICK_LIVING, QUICK_LOADING, QUICK_RENT } from '../domain/quickEstimate.js'
import { formatLocalDate } from '../domain/date.js'
import { guestDraftStore } from '../services/guestDraftStore.js'
import { authToken } from '../services/authSession.js'
import { track } from '../services/analytics.js'

// 訪客快速試算的輸入值放在模組層級：離開首頁或收起試算後回來，數字仍在。
// 3.0：訪客的試算值同時存進這台裝置的本機草稿（guestDraftStore），重新整理後仍保留；
// 不寫入任何正式設定、預算或帳本。
const wage = getMinimumWage(formatLocalDate(new Date()))
const defaults = {
  rateCents: wage.hourlyCents,
  hoursHundredths: QUICK_HOURS.defaultHundredths,
  rentCents: QUICK_RENT.defaultCents,
  livingCents: QUICK_LIVING.defaultCents,
  // 選填：其中有加成的時數與加成比例（舊草稿沒有這兩個欄位，讀回時會補上預設值）
  loadingHundredths: QUICK_LOADING.defaultHundredths,
  loadingBp: QUICK_LOADING.defaultBp,
}
const state = ref({ ...defaults, ...(guestDraftStore.draft.value?.planner ?? {}) })

const isDefault = (/** @type {typeof defaults} */ value) =>
  value.rateCents === defaults.rateCents &&
  value.hoursHundredths === defaults.hoursHundredths &&
  value.rentCents === defaults.rentCents &&
  value.livingCents === defaults.livingCents &&
  value.loadingHundredths === defaults.loadingHundredths &&
  value.loadingBp === defaults.loadingBp

watch(
  state,
  (value) => {
    // 會員畫面上的試算（嵌入式）不寫入訪客草稿
    if (authToken.value) return
    const touched = !isDefault(value)
    // 從沒動過、也沒有草稿時不建立草稿（首次訪客維持 A 狀態）
    if (!touched && !guestDraftStore.draft.value) return
    guestDraftStore.update({ planner: { ...value }, plannerTouched: touched })
    if (touched) track('salary_calculated', {}, { once: true })
  },
  { deep: true },
)
// 本機草稿被清除時，試算回到預設值
watch(
  () => guestDraftStore.draft.value,
  (draft) => {
    if (!draft && !isDefault(state.value)) state.value = { ...defaults }
  },
)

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
