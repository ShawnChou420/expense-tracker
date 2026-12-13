import {
  QUICK_HOURS,
  QUICK_LIVING,
  QUICK_LOADING,
  QUICK_RATE,
  QUICK_RENT,
} from './quickEstimate.js'
import { parseLocalDate } from './date.js'
import { normalizeJourney } from './lifeJourney.js'

/**
 * 訪客本機草稿的格式與版本轉換（純函式）。讀寫在 src/services/guestDraftStore.js。
 * 只放訪客自己輸入的設定；不放密碼、Token、銀行或卡號、照片，也不放任何會員資料。
 */
export const GUEST_DRAFT_VERSION = 1
/** 草稿裡最多保存的金額（A$1,000,000），超過視為壞資料 */
const MAX_CENTS = 100_000_000

/**
 * @typedef {{ rateCents: number, hoursHundredths: number, rentCents: number, livingCents: number,
 *   loadingHundredths: number, loadingBp: number }} PlannerInput
 * @typedef {{
 *   schemaVersion: number, guestSessionId: string, planner: PlannerInput | null, plannerTouched: boolean,
 *   savingGoal: any, weeklyBudgetCents: number | null, journey: import('./lifeJourney.js').Journey | null,
 *   paySetup: { rates: Record<string, any> | null, profile: Record<string, any> | null } | null,
 *   updatedAt: string | null,
 * }} GuestDraft
 */

/** @param {string} guestSessionId @returns {GuestDraft} */
export function createGuestDraft(guestSessionId) {
  return {
    schemaVersion: GUEST_DRAFT_VERSION,
    guestSessionId,
    planner: null,
    plannerTouched: false,
    savingGoal: null,
    weeklyBudgetCents: null,
    journey: null,
    paySetup: null,
    updatedAt: null,
  }
}

const inRange = (
  /** @type {unknown} */ value,
  /** @type {number} */ min,
  /** @type {number} */ max,
) =>
  Number.isSafeInteger(value) &&
  /** @type {number} */ (value) >= min &&
  /** @type {number} */ (value) <= max

/** @param {any} raw @returns {PlannerInput | null} */
function normalizePlanner(raw) {
  if (!raw || typeof raw !== 'object') return null
  if (
    !inRange(raw.rateCents, QUICK_RATE.minCents, QUICK_RATE.maxCents) ||
    !inRange(raw.hoursHundredths, QUICK_HOURS.min, QUICK_HOURS.max) ||
    !inRange(raw.rentCents, QUICK_RENT.minCents, QUICK_RENT.maxCents) ||
    !inRange(raw.livingCents, QUICK_LIVING.minCents, QUICK_LIVING.maxCents)
  )
    return null
  // 加成時數與比例是後來加的選填欄位：舊草稿沒有或值不合理時，視為沒有加成（不丟棄整份試算）
  const loadingHundredths = inRange(raw.loadingHundredths, 0, QUICK_LOADING.maxHundredths)
    ? raw.loadingHundredths
    : QUICK_LOADING.defaultHundredths
  const loadingBp = QUICK_LOADING.optionsBp.includes(raw.loadingBp)
    ? raw.loadingBp
    : QUICK_LOADING.defaultBp
  return {
    rateCents: raw.rateCents,
    hoursHundredths: raw.hoursHundredths,
    rentCents: raw.rentCents,
    livingCents: raw.livingCents,
    loadingHundredths,
    loadingBp,
  }
}

/** 存款目標沿用首頁的格式（validateSavingGoal）；壞掉就丟棄 */
function normalizeSavingGoal(/** @type {any} */ raw) {
  if (!raw || typeof raw !== 'object') return null
  const name = String(raw.name ?? '')
    .trim()
    .slice(0, 60)
  if (!name || !inRange(raw.targetCents, 1, MAX_CENTS) || !inRange(raw.initialCents, 0, MAX_CENTS))
    return null
  if (typeof raw.startDate !== 'string' || !parseLocalDate(raw.startDate)) return null
  return {
    name,
    targetCents: raw.targetCents,
    initialCents: raw.initialCents,
    startDate: raw.startDate,
    endDate:
      typeof raw.endDate === 'string' && parseLocalDate(raw.endDate) && raw.endDate >= raw.startDate
        ? raw.endDate
        : null,
  }
}

const plainObject = (/** @type {unknown} */ value) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? /** @type {Record<string, any>} */ (JSON.parse(JSON.stringify(value)))
    : null

/**
 * 讀回來的草稿轉成目前版本；無法辨識就回傳 null（只是草稿，丟棄即可）。
 * @param {any} raw
 * @returns {GuestDraft | null}
 */
export function migrateDraft(raw) {
  if (!raw || typeof raw !== 'object') return null
  // 目前只有第 1 版；之後改格式時在這裡把舊版轉成新版
  if (raw.schemaVersion !== GUEST_DRAFT_VERSION) return null
  if (typeof raw.guestSessionId !== 'string' || !raw.guestSessionId) return null
  const paySetup =
    raw.paySetup && typeof raw.paySetup === 'object'
      ? { rates: plainObject(raw.paySetup.rates), profile: plainObject(raw.paySetup.profile) }
      : null
  return {
    schemaVersion: GUEST_DRAFT_VERSION,
    guestSessionId: raw.guestSessionId.slice(0, 64),
    planner: normalizePlanner(raw.planner),
    plannerTouched: raw.plannerTouched === true,
    savingGoal: normalizeSavingGoal(raw.savingGoal),
    weeklyBudgetCents: inRange(raw.weeklyBudgetCents, 0, MAX_CENTS) ? raw.weeklyBudgetCents : null,
    journey: normalizeJourney(raw.journey),
    paySetup: paySetup && (paySetup.rates || paySetup.profile) ? paySetup : null,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
  }
}

/**
 * 訪客是否已個人化（決定首頁 A／B 狀態）：改過試算、設定過存款目標／預算／旅程，或已保存費率。
 * @param {GuestDraft | null} draft
 */
export function isPersonalizedDraft(draft) {
  if (!draft) return false
  return Boolean(
    draft.plannerTouched ||
    draft.savingGoal ||
    draft.weeklyBudgetCents !== null ||
    draft.journey ||
    draft.paySetup?.profile,
  )
}
