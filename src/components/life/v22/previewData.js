import { getMonthRange, getWeekRange } from '../../../domain/date.js'
import { flatShift, DEFAULT_ZONE } from '../../../domain/shiftClock.js'
import {
  weeklyPosition,
  periodSummary,
  activityIndex,
  dayEvents,
  goalPosition,
} from '../../../domain/lifeDashboard.js'

// This is the only source for both previews. It must never read storage or a member's ledger.
export function previewData() {
  const date = '2026-12-09'
  const shift = (id, workDate, startTime, endTime, confirmed = true) =>
    flatShift({
      id,
      workDate,
      startTime,
      endTime,
      confirmed,
      timeZone: DEFAULT_ZONE,
      rateCents: 3100,
      breakMinutes: 0,
    })
  const source = {
    workRecords: [
      shift(1, '2026-12-07', '06:00', '13:00'),
      shift(2, '2026-12-08', '06:00', '13:00'),
      shift(3, date, '00:00', '06:00'),
      shift(4, date, '23:45', '06:00', false),
    ],
    expenses: [
      ['2026-12-07', 12500, 'HOUSING', 'RENT'],
      ['2026-12-08', 5350, 'FOOD', 'GROCERIES'],
      [date, 650, 'FOOD', 'COFFEE', '06:30'],
    ].map(([day, amountCents, group, category, time], id) => ({
      id,
      date: day,
      amountCents,
      group,
      category,
      time,
      status: 'PAID',
      frequency: 'NONE',
    })),
    salaryDeposits: [{ id: 'pay', paidAt: '2026-12-08', amountCents: 52500 }],
  }
  const journals = [
    { date, mood: 'GREAT', excerpt: 'Griffith, NSW' },
    { date: '2026-12-02', mood: 'OKAY' },
  ]
  const index = activityIndex(source)
  return {
    profile: { currentCity: 'Griffith, NSW', arrivalDate: '2026-03-01' },
    date,
    today: date,
    now: new Date('2026-12-09T09:00:00+11:00'),
    currency: { code: 'AUD', rate: 1 },
    week: weeklyPosition(source, date, {}),
    currentWeek: true,
    unit: 'week',
    period: periodSummary(source, index, getWeekRange(date)),
    month: periodSummary(source, index, getMonthRange('2026-12')),
    goal: goalPosition(
      { name: 'Tasmania', targetCents: 500000, startDate: '2026-03-01' },
      [{ date, amountCents: 340000 }],
      date,
    ),
    budget: 30000,
    events: dayEvents(source, date, DEFAULT_ZONE, Date.parse('2026-12-09T09:00:00+11:00')),
    journals,
    journal: journals[0],
    media: [],
  }
}
