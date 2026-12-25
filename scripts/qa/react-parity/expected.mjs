// 用 domain 函式算出每個欄位應有的 AUD cents，和畫面上讀到的字核對。
import { activityIndex, periodSummary, weeklyPosition } from '../../../src/domain/lifeDashboard.js'
import { getWeeklyPaySummary } from '../../../src/domain/weeklyPay.js'
import { getMonthRange, getWeekRange } from '../../../src/domain/date.js'
import { LAST_WEEK, RATES, TODAY, entries, expenses, trips, work } from './fixture.mjs'

const source = { workRecords: work, expenses, entries, trips, salaryDeposits: [] }
const index = activityIndex(source)
const week = (date) => {
  const row = weeklyPosition(source, date, RATES)
  return { weekNet: row.net, weekGross: row.gross, weekSpent: row.spent, forecast: row.forecast }
}
const period = (range) => {
  const row = periodSummary(source, index, range)
  return { periodNet: row.netCents, periodIncome: row.confirmedIncomeCents, periodSpent: row.paidExpenseCents }
}
const pay = getWeeklyPaySummary(work, TODAY, RATES)
const ledger = periodSummary(source, index, getWeekRange(TODAY))

export const expected = {
  dashboard: week(TODAY),
  'dashboard-last-week': week(LAST_WEEK),
  finances: period(getWeekRange(TODAY)),
  'finances-last-week': period(getWeekRange(LAST_WEEK)),
  'finances-month': period(getMonthRange(TODAY.slice(0, 7))),
  'payroll-week': { shifts: pay.shiftCents, ppe: pay.ppeCents, gross: pay.grossCents, tax: -pay.taxCents, net: pay.netCents },
  ledger: {
    net: ledger.netCents,
    income: ledger.confirmedIncomeCents,
    spent: ledger.paidExpenseCents,
    estimatedPay: ledger.estimatedPayCents,
    receivable: ledger.receivable.totalCents,
  },
}
