/**
 * 訪客首頁的快速薪資試算：預估稅前薪資 ＝ 時薪 × 每週工時。
 * 只是體驗用的簡易公式，不含任何加成、扣除或稅金，也不寫入任何正式設定；
 * 正式薪資仍由 useShiftCalculator 計算。金額一律用整數 cents。
 */

/** 時薪：A$20–60，精度 0.01（滑桿與輸入框一致）。下限只是 UI 範圍，不代表合法最低時薪 */
export const QUICK_RATE = { minCents: 2000, maxCents: 6000, stepCents: 1 }
/** 每週工時：0–70 小時，精度 0.25 小時（以 1/100 小時儲存；滑桿與輸入框一致） */
export const QUICK_HOURS = { min: 0, max: 7000, step: 25, defaultHundredths: 3800 }

/** 試算沒有計入的項目（畫面上要列出） */
export const QUICK_ESTIMATE_EXCLUDES = [
  'Casual Loading',
  '夜班加成',
  '週末與假日加成',
  '加班費',
  'Smoko 扣除',
  'PPE 等津貼',
  'PAYG 稅額',
]

/**
 * @param {number} rateCents 時薪 cents
 * @param {number} hoursHundredths 工時（1/100 小時）
 * @returns {number} 稅前 cents（四捨五入到 cent）
 */
export function quickGrossCents(rateCents, hoursHundredths) {
  return Math.round((rateCents * hoursHundredths) / 100)
}

/**
 * 把輸入或滑桿的時薪整理成 cents：去掉 A$、$、逗號、空白，限制範圍。無效回傳 null。
 * @param {unknown} value
 */
export function parseQuickRate(value) {
  const number = toNumber(value)
  if (number === null) return null
  const cents = Math.round(number * 100)
  return Math.min(QUICK_RATE.maxCents, Math.max(QUICK_RATE.minCents, cents))
}

/**
 * 工時整理成 1/100 小時，進位到 0.25 小時，限制範圍。無效回傳 null。
 * @param {unknown} value
 */
export function parseQuickHours(value) {
  const number = toNumber(value)
  if (number === null) return null
  const quarters = Math.round((number * 100) / QUICK_HOURS.step) * QUICK_HOURS.step
  return Math.min(QUICK_HOURS.max, Math.max(QUICK_HOURS.min, quarters))
}

/** @param {unknown} value */
function toNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const text = String(value ?? '')
    .replace(/[A$,\s]/gi, '')
    .replace(/[．。]/g, '.')
    .replace(/[０-９]/g, (digit) => String.fromCharCode(digit.charCodeAt(0) - 0xfee0))
  if (!/^\d+(\.\d+)?$/.test(text)) return null
  return Number(text)
}

/** @param {number} hundredths */
export function formatQuickHours(hundredths) {
  return String(Number((hundredths / 100).toFixed(2)))
}

/** 每週房租試算：A$0–1,200，滑桿每 A$5 一格；輸入可精確到分。預設值只是試算範例 */
export const QUICK_RENT = { minCents: 0, maxCents: 120000, stepCents: 500, defaultCents: 22000 }
/** 每週生活費試算：A$0–1,000，滑桿每 A$5 一格；輸入可精確到分。預設值只是試算範例 */
export const QUICK_LIVING = { minCents: 0, maxCents: 100000, stepCents: 500, defaultCents: 30000 }

/**
 * 房租、生活費輸入整理成 cents：精確到分，限制在範圍內。無效回傳 null。
 * @param {unknown} value
 * @param {{ minCents: number, maxCents: number }} range
 */
export function parseQuickMoney(value, range) {
  const number = toNumber(value)
  if (number === null) return null
  const cents = Math.round(number * 100)
  return Math.min(range.maxCents, Math.max(range.minCents, cents))
}

/**
 * 每週預估剩餘（未扣稅）＝ 稅前基本週薪 − 房租 − 生活費。可能為負值（每週預估不足）。
 * @param {number} grossCents
 * @param {number} rentCents
 * @param {number} livingCents
 */
export function quickRemainingCents(grossCents, rentCents, livingCents) {
  return grossCents - rentCents - livingCents
}

/**
 * 訪客首頁的下一步：
 * - 'estimate'：還沒確認費率，顯示快速試算與「開始安排我的班表」
 * - 'first-shift'：費率已確認（手動或薪資單）但還沒有固定排班、也沒有任何班表，顯示「算這一班能賺多少」
 * - 'apply-week'：費率與每週固定排班都設定好了，但還沒有任何班表：首頁會是 $0，
 *   所以主要行動改成「預覽並套用本週班表」（使用者確認後才寫入）
 * - null：會員，或已經有班表（回到一般首頁）
 * 只看費率是否已確認（payReady），不能用包含排班完整度的 setup.ready 當門檻。
 * @param {{ isGuest: boolean, payReady: boolean, recordCount: number, scheduleReady?: boolean }} state
 * @returns {'estimate' | 'first-shift' | 'apply-week' | null}
 */
export function getGuestNextStep({ isGuest, payReady, recordCount, scheduleReady = false }) {
  if (!isGuest || recordCount > 0) return null
  if (!payReady) return 'estimate'
  return scheduleReady ? 'apply-week' : 'first-shift'
}

/**
 * 加成時數（夜班、週末、加班等）：0–70 小時，精度 0.25 小時；加成比例只提供常見選項。
 * 只是訪客試算，不代表任何 Award 的實際規定。
 */
export const QUICK_LOADING = {
  maxHundredths: 7000,
  stepHundredths: 25,
  defaultHundredths: 0,
  defaultBp: 2500,
  /** 可選的加成比例（basis points）：+25%、+50%、+100% */
  optionsBp: [2500, 5000, 10000],
}

/**
 * 加成時數帶來的額外稅前薪資（cents）：時薪 × 加成時數 × 加成比例。加成時數不會超過總工時。
 * @param {number} rateCents
 * @param {number} hoursHundredths 總工時（1/100 小時）
 * @param {number} loadingHundredths 其中有加成的工時（1/100 小時）
 * @param {number} loadingBp 加成比例（basis points）
 */
export function quickLoadingCents(rateCents, hoursHundredths, loadingHundredths, loadingBp) {
  if (!(rateCents > 0) || !(loadingHundredths > 0) || !(loadingBp > 0)) return 0
  const hours = Math.min(loadingHundredths, Math.max(0, hoursHundredths))
  return Math.round((rateCents * hours * loadingBp) / 100 / 10000)
}
