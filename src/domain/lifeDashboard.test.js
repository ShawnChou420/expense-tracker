import { it, expect } from 'vitest'
import {
  activityIndex,
  dayEvents,
  goalPosition,
  periodSummary,
  weeklyPosition,
  weekCopyCandidates,
} from './lifeDashboard.js'
import { flatShift, overlaps } from './shiftClock.js'
import { getWeekRange } from './date.js'
const date = '2026-12-09'
const source = {
  workRecords: [
    { id: 1, workDate: date, grossPay: 620, paidMinutes: 1200, confirmed: true },
    { id: 2, workDate: date, grossPay: 120, paidMinutes: 240, confirmed: false },
  ],
  expenses: [
    {
      date,
      id: 'rent',
      category: 'RENT',
      group: 'HOUSING',
      frequency: 'NONE',
      status: 'PAID',
      amountCents: 18500,
    },
  ],
  salaryDeposits: [{ id: 'pay', amountCents: 52500, paidAt: date }],
}
it('separates earned estimates, planned shifts, cash and actual savings', () => {
  expect(weeklyPosition(source, date, {})).toMatchObject({
    gross: 62000,
    forecast: 12000,
    spent: 18500,
    net: 43500,
  })
  const week = periodSummary(source, activityIndex(source), getWeekRange(date))
  expect(week.netCents).toBe(34000)
  expect(week.days[2]).toMatchObject({ income: 52500, spent: 18500, work: 2 })
  const goal = { targetCents: 500000, initialCents: 1000, startDate: date }
  expect(goalPosition(goal, [{ date, amountCents: 340000 }], date).percent).toBe(68)
  expect(goalPosition(null, [], date).balance).toBeNull()
  expect(weeklyPosition({ workRecords: [] }, date, {}).net).toBeNull()
})
it('attributes actuals to payment dates and does not assume unpaid estimates are income', () => {
  const other = {
    ...source,
    expenses: [{ ...source.expenses[0], payments: [{ amountCents: 18500, paidAt: '2026-12-16' }] }],
  }
  expect(weeklyPosition(other, date, {}).net).toBe(62000)
  expect(activityIndex(other).get('2026-12-16').spent).toBe(18500)
})
it('shows one actionable source for a night ending and the next shift starting', () => {
  const records = ['2026-12-08', date].map((workDate, id) =>
    flatShift({
      id,
      workDate,
      startTime: '23:45',
      endTime: '06:00',
      rateCents: 3000,
      breakMinutes: 0,
    }),
  )
  const events = dayEvents(
    { ...source, workRecords: records },
    date,
    'Australia/Sydney',
    Date.parse('2026-12-09T09:00:00+11:00'),
  )
  expect(events.filter((e) => e.shift).map((e) => e.time)).toEqual(['06:00', '23:45'])
})
it('previews overlapping previous-week shifts without replacing the target week', () => {
  const shift = { workDate: '2026-12-02', startTime: '08:00', endTime: '13:00' }
  const records = [
    { ...shift, id: 1 },
    { ...shift, workDate: date, id: 2 },
  ]
  const preview = weekCopyCandidates(
    records,
    date,
    (row, workDate) => ({ ...row, id: 3, workDate }),
    overlaps,
  )
  expect(preview[0].blocked).toBe(true)
  expect(records.length).toBe(2)
})
