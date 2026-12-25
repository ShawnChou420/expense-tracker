// React 改寫對照用的固定訪客資料。全部是虛構資料，不含任何會員紀錄。
//
// 班表金額不手填，一律用專案現有的薪資計算產生（和 App.jsx 的 buildWorkRecordFromInputs 同一組函式），
// 所以「畫面上的數字」可以和「domain 算出的數字」互相核對。
import { ref } from '../../../src/lib/state.js'
import { useShiftCalculator } from '../../../src/composables/useShiftCalculator.js'
import { createWorkRecord } from '../../../src/utils/workRecord.js'
import { DEFAULT_ZONE } from '../../../src/domain/shiftClock.js'
import { createExpense } from '../../../src/domain/expenses.js'
import { createFinancialEntry } from '../../../src/domain/finances.js'
import { createPassenger, createTrip } from '../../../src/domain/trips.js'
import { createShoppingItem } from '../../../src/domain/shopping.js'
import { createEmptyWorkProfile, getRateFlags } from '../../../src/domain/workProfile.js'

export const NOW = '2026-11-11T10:00:00+11:00' // 週三，雪梨夏令時間
export const TODAY = '2026-11-11'
export const LAST_WEEK = '2026-11-04'
const STAMP = '2026-11-01T00:00:00.000Z'

/** 固定匯率：1 AUD 換多少。只用來對照換算與格式，不是真實匯率。 */
export const FX = { AUD: 1, TWD: 21.5, USD: 0.65, NZD: 1.1, CNY: 4.7, KRW: 900, THB: 21, VND: 16500, CAD: 0.9 }

const LOADINGS = {
  casualLoadingRate: 6.5,
  shiftLoadingRate: 4.25,
  saturdayOrdLoadingRate: 13,
  sundayLoadingRate: 19.5,
  timeHalfRate: 39,
  doubleRate: 52,
}
export const RATES = {
  baseRate: 26,
  ppeAllowance: 12.5,
  withholdingTaxRate: 0.15,
  confirmedLoadingRates: LOADINGS,
}

function shift(id, workDate, startTime, endTime, extra = {}) {
  const calc = useShiftCalculator({
    timeZone: ref(DEFAULT_ZONE),
    secondStart: ref(false),
    secondEnd: ref(false),
    workDate: ref(workDate),
    startTime: ref(startTime),
    endTime: ref(endTime),
    smokoMinutesPerBreak: ref(30),
    smokoCountOverride: ref(null),
    baseRate: ref(RATES.baseRate),
    ...Object.fromEntries(Object.entries(LOADINGS).map(([key, value]) => [key, ref(value)])),
  })
  const record = createWorkRecord({
    id,
    workDate,
    startTime,
    endTime,
    workSummary: calc.workSummary.value,
    paidSegmentedMinutes: calc.paidSegmentedMinutes.value,
    saturdayRuleBreakdown: calc.saturdayRuleBreakdown.value,
    payBreakdown: calc.payBreakdown.value,
  })
  return {
    ...record,
    shiftType: 'normal',
    isCleaningDay: false,
    remark: '',
    prepMinutes: 0,
    rateFlags: getRateFlags(calc.payBreakdown.value, {}),
    confirmed: true,
    ...extra,
  }
}

export const work = [
  shift(1, '2026-10-05', '06:00', '15:00'), // NSW Labour Day
  shift(2, '2026-11-02', '06:00', '15:00'),
  shift(3, '2026-11-04', '15:00', '23:50'),
  shift(4, '2026-11-07', '06:00', '14:00'), // 週六：1.5 倍與 2 倍
  shift(5, '2026-11-08', '20:45', '06:00'), // 跨午夜，也跨週（日 → 一）
  shift(6, '2026-11-10', '06:00', '15:00'),
  shift(7, '2026-11-12', '15:00', '23:50', { confirmed: false }), // 未來，只算預估
]

const expense = (id, date, amountCents, group, category, more = {}) => ({
  ...createExpense({ id, date, amountCents, group, category, status: 'PAID', ...more }),
  createdAt: STAMP,
  updatedAt: STAMP,
})
export const expenses = [
  expense('rent', '2026-11-02', 18000, 'HOUSING', 'RENT', { title: '房租', frequency: 'WEEKLY', paidDates: ['2026-11-02', '2026-11-09'] }),
  expense('food-1', '2026-11-05', 6435, 'FOOD', 'GROCERIES', { title: '週四採買' }),
  expense('coffee', TODAY, 550, 'FOOD', 'COFFEE', { title: '早上咖啡' }),
  expense('fuel', '2026-11-10', 4720, 'TRANSPORT', 'FUEL', { title: '加油' }),
  expense('phone', '2026-11-13', 3500, 'LIFE', 'PHONE', { title: '電話費', status: 'PLANNED' }),
]

const entry = (id, input) => ({
  ...createFinancialEntry({ id, ...input }),
  createdAt: STAMP,
  updatedAt: STAMP,
})
export const entries = [
  entry('side', { date: '2026-11-10', type: 'INCOME', category: 'SIDE_JOB', title: '週末幫忙搬家', amountMinor: 12000 }),
  entry('sale', { date: '2026-11-03', type: 'INCOME', category: 'SECONDHAND_SALE', title: '賣腳踏車', amountMinor: 8050 }),
  entry('refund', { date: '2026-11-09', type: 'INCOME', category: 'REFUND', title: '押金退款', amountMinor: 5000 }),
  entry('planned', { date: '2026-11-14', type: 'INCOME', category: 'GIFT', title: '生日禮金', amountMinor: 3000, status: 'PLANNED' }),
]

const passengers = [
  createPassenger({ id: 'p1', name: '測試乘客甲', defaultOneWayFareCents: 500, defaultRoundTripFareCents: 1000, createdAt: STAMP }),
  createPassenger({ id: 'p2', name: '測試乘客乙', defaultOneWayFareCents: 500, createdAt: STAMP }),
].map((row) => ({ ...row, updatedAt: STAMP }))
export const trips = [
  createTrip({
    id: 't1', date: '2026-11-10', type: 'WORK', tripMode: 'ROUND_TRIP', createdAt: STAMP,
    charges: [
      { passengerId: 'p1', amountCents: 1000, amountStatus: 'DEFAULT', paymentStatus: 'PAID', paidAt: '2026-11-10' },
      { passengerId: 'p2', amountCents: 750, amountStatus: 'CUSTOM', paymentStatus: 'PENDING' },
    ],
  }),
].map((row) => ({ ...row, updatedAt: STAMP }))

const journey = { arrivalDate: '2026-03-01', currentCity: 'Griffith, NSW', departureDate: '2027-02-27', goals: ['save', 'visa'] }
const savingGoal = { name: '塔斯馬尼亞旅行', targetCents: 500000, initialCents: 100000, startDate: '2026-03-01', endDate: '2027-02-27' }
export const savings = [
  { id: 's1', date: '2026-10-01', amountCents: 210000 },
  { id: 's2', date: '2026-11-08', amountCents: 340000 },
]
const profile = {
  ...createEmptyWorkProfile(),
  payStatus: 'MANUAL_CONFIRMED',
  confirmedRateKeys: ['baseRate', 'withholdingTaxRate', ...Object.keys(LOADINGS)],
  taxRateSource: { type: 'MANUAL', payDate: null },
  scheduleStatus: 'CONFIGURED',
  shiftTemplates: [
    { id: 'early', name: '早班', startTime: '06:00', endTime: '15:00', cleaningStartTime: null, cleaningEndTime: null, preset: null },
    { id: 'middle', name: '中班', startTime: '15:00', endTime: '23:50', cleaningStartTime: null, cleaningEndTime: null, preset: null },
  ],
  weekPlan: { 0: null, 1: 'early', 2: 'early', 3: 'middle', 4: 'middle', 5: null, 6: null },
}
export const weeklyBudgetCents = 40000

const themes = {
  revision: 1,
  defaultId: 'classic',
  items: ['classic', 'passport', 'minimal', 'adventure', 'rpg'].map((id) => ({ id, published: true })),
}
/** 只在本機攔截用；正式環境由後端提供。 */
export const authConfig = { themes }

/** 產生要寫進 localStorage 的內容（key → 字串）。 */
export function storageFor({ currency = 'AUD', hidden = false, theme = 'classic', locale = 'zh-TW' } = {}) {
  const json = {
    'et.guest-data.v2': {
      version: 2,
      id: 'react-parity-fixture',
      work, expenses, entries, trips, passengers, savings,
      tasks: [
        { id: 1, title: '寄出工作證明', taskDate: TODAY, taskTime: '14:00', repeatType: 'NONE', completed: false },
        { id: 2, title: '洗工作服', taskDate: TODAY, taskTime: null, repeatType: 'NONE', completed: true },
      ],
      journals: [{ date: TODAY, content: '今天天氣很好，下班去河邊走走。', mood: 'GREAT' }],
      shopping: [
        createShoppingItem({ id: 'milk', name: '牛奶', quantity: 2, unit: '瓶' }),
        createShoppingItem({ id: 'rice', name: '白米', quantity: 1, unit: '包', purchasedQuantity: 1 }),
      ],
      profile: [{ timeZone: DEFAULT_ZONE, journey }],
    },
    'et.guestDraft': {
      schemaVersion: 1, guestSessionId: 'react-parity-fixture', planner: null, plannerTouched: false,
      savingGoal, weeklyBudgetCents, journey, paySetup: { rates: RATES, profile }, updatedAt: STAMP,
    },
    'et.theme-release.v1': themes,
    'et.guest.theme': theme,
    'et.fxRates.v1': FX,
  }
  return {
    ...Object.fromEntries(Object.entries(json).map(([key, value]) => [key, JSON.stringify(value)])),
    'et.guest.entered': 'yes',
    'et.displayCurrency': currency,
    'expense-tracker.locale': locale,
    ...(hidden ? { 'expense-tracker.hide-amounts': '1' } : {}),
  }
}
