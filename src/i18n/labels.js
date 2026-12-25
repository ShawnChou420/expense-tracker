// domain 常數（支出分類、頻率等）的顯示名稱：依 id 查翻譯，查不到才用 domain 內的繁中 label。
// 儲存的資料只有 id，切換語言不會改動任何紀錄。
import { t, te } from './index.js'

/** @param {string} key @param {string | undefined} fallback */
function labelOr(key, fallback) {
  return te(key) ? t(key) : (fallback ?? '')
}

export const expenseGroupLabel = (/** @type {string} */ id, /** @type {string=} */ fallback) =>
  labelOr(`expenseGroups.${id}`, fallback)
export const expenseCategoryLabel = (/** @type {string} */ id, /** @type {string=} */ fallback) =>
  labelOr(`expenseCategories.${id}`, fallback)
export const expenseFrequencyLabel = (/** @type {string} */ id, /** @type {string=} */ fallback) =>
  labelOr(`expenseFrequencies.${id}`, fallback)
export const leaveTypeLabel = (
  /** @type {string | null | undefined} */ id,
  /** @type {string=} */ fallback,
) => (id ? labelOr(`leaveTypes.${id}`, fallback) : (fallback ?? t('payrollPage.leaveTag')))
export const leaveTypeShortLabel = (/** @type {string} */ id, /** @type {string=} */ fallback) =>
  labelOr(`leaveTypesShort.${id}`, fallback)
export const rateLabel = (/** @type {string} */ key, /** @type {string=} */ fallback) =>
  labelOr(`payrollPage.rates.${key}`, fallback)
export const incomeCategoryLabel = (/** @type {string} */ id, /** @type {string=} */ fallback) =>
  labelOr(`incomeCategories.${id}`, fallback)

// 預設班別（SHIFT_PRESETS）在資料裡存的是繁中名稱；使用者沒改名時依目前語言顯示，改過名就照使用者的名稱。
// 只影響顯示，不改寫任何已保存的班表或設定。
const PRESET_DEFAULT_NAMES = /** @type {Record<string, string>} */ ({
  BAIADA_EARLY: '早班',
  BAIADA_MIDDLE: '中班',
  BAIADA_NIGHT: '晚班',
})
const DEFAULT_NAME_TO_PRESET = Object.fromEntries(
  Object.entries(PRESET_DEFAULT_NAMES).map(([preset, name]) => [name, preset]),
)
/**
 * @param {string | null | undefined} name 保存的班別名稱
 * @param {string | null | undefined} [preset] 班別的預設來源（沒有時只依名稱判斷）
 */
export function shiftNameLabel(name, preset) {
  if (!name) return ''
  const key =
    preset && PRESET_DEFAULT_NAMES[preset] === name ? preset : DEFAULT_NAME_TO_PRESET[name]
  if (key) return labelOr(`wizard.presetNames.${key}`, name)
  if (name === '休息') return labelOr('wizard.rest', name)
  return name
}

// 班表紀錄裡的「未確認／未計入費率」清單是保存當下的繁中名稱，顯示時依目前語言翻譯
const RATE_FLAG_KEYS = /** @type {Record<string, string>} */ ({
  'Casual 加給': 'payrollPage.rates.casualLoadingRate',
  夜班加給: 'payrollPage.rates.shiftLoadingRate',
  週六加給: 'payrollPage.rates.saturdayOrdLoadingRate',
  '加班 1.5 倍加成': 'payrollPage.rates.timeHalfRate',
  '加班 2 倍加成': 'payrollPage.rates.doubleRate',
  週日加給: 'payrollPage.rates.sundayLoadingRate',
  國定假日加給: 'payrollPage.holidayLoading',
})
/** @param {string[] | null | undefined} labels */
export const rateFlagLabels = (labels) =>
  (labels ?? []).map((label) =>
    RATE_FLAG_KEYS[label] ? labelOr(RATE_FLAG_KEYS[label], label) : label,
  )
