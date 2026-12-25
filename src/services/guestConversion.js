import { ref } from '../lib/state.js'
import { browserStorage, createJsonStore } from './safeStorage.js'
import {
  CONVERSION_CONFIG,
  normalizeConversionState,
  shouldShowPayPrompt,
} from '../domain/guestConversion.js'

/**
 * GuestConversionService：管理註冊提示是否顯示過、最近一次提示時間、略過、註冊來源。
 * 規則在 src/domain/guestConversion.js；這裡只負責保存（LocalStorage）與本次 Session 的略過狀態。
 */
export const CONVERSION_KEY = 'et.guestConversion'

/** @param {import('./safeStorage.js').StorageLike | null} storage */
export function createGuestConversion(storage, { now = () => new Date() } = {}) {
  const store = createJsonStore(storage)
  const state = ref(normalizeConversionState(store.read(CONVERSION_KEY)))
  /** 本次開啟按過略過：同一個 Session 不再主動彈出 */
  const sessionDismissed = ref(false)
  const save = () => store.write(CONVERSION_KEY, state.value)

  return {
    state,
    sessionDismissed,
    canShowPayPrompt() {
      return shouldShowPayPrompt(state.value, {
        now: now(),
        sessionDismissed: sessionDismissed.value,
        cooldownHours: CONVERSION_CONFIG.cooldownHours,
      })
    },
    /** @param {string} source */
    markPromptShown(source) {
      const at = now().toISOString()
      state.value = {
        ...state.value,
        lastPromptAt: at,
        source,
        payPromptShownAt: source === 'PAY_RATE_COMPLETED' ? at : state.value.payPromptShownAt,
      }
      save()
    },
    dismiss() {
      sessionDismissed.value = true
      state.value = { ...state.value, dismissedAt: now().toISOString() }
      save()
    },
    /** @param {string} source 註冊來源（記錄最後一次從哪裡開始註冊） */
    setSource(source) {
      state.value = { ...state.value, source }
      save()
    },
  }
}

export const guestConversion = createGuestConversion(browserStorage())
