import { describe, expect, it } from 'vitest'
import { getWeekRange } from './date.js'
import {
  WEEKLY_BUDGET,
  getBudgetLines,
  isBudgetCategory,
  normalizeWeeklyBudget,
  summarizeWeeklyBudget,
} from './weeklyBudget.js'

const week = { start: '2026-11-30', end: '2026-12-06' } // 週一到週日

const paid = (id, amountCents, extra = {}) => ({
  id,
  date: '2026-12-01',
  amountCents,
  group: 'FOOD',
  category: 'GROCERIES',
  frequency: 'NONE',
  status: 'PAID',
  paidDates: [],
  ...extra,
})

function summary(lines, budgetCents = 30000, today = '2026-12-04') {
  return summarizeWeeklyBudget({ budgetCents, lines, today, range: week })
}

describe('週預算狀態', () => {
  it.each([
    [23999, 'normal', 6001],
    [24000, 'warning', 6000],
    [30000, 'reached', 0],
    [32400, 'over', -2400],
  ])('A$300 預算已花 %i cents → %s', (spent, status, remaining) => {
    const result = summary([{ key: 'a', amountCents: spent }])
    expect(result.status).toBe(status)
    expect(result.remainingCents).toBe(remaining)
    expect(result.barPercent).toBeLessThanOrEqual(100)
  })

  it('超支顯示真實金額與百分比，進度條最多 100%', () => {
    const result = summary([{ key: 'a', amountCents: 32400 }])
    expect(result.overCents).toBe(2400)
    expect(result.percent).toBe(108)
    expect(result.barPercent).toBe(100)
  })

  it('A$300 已花 A$186：剩 A$114、62%、含今天剩 3 天，每天 A$38', () => {
    const result = summary([{ key: 'a', amountCents: 18600 }])
    expect(result.remainingCents).toBe(11400)
    expect(result.percent).toBe(62)
    expect(result.daysLeft).toBe(3)
    expect(result.dailyAllowanceCents).toBe(3800)
  })

  it('日均捨去至整分', () => {
    const result = summary([{ key: 'a', amountCents: 0 }], 10000, '2026-12-04')
    expect(result.dailyAllowanceCents).toBe(3333)
  })

  it('週一剩 7 天、週日剩 1 天', () => {
    expect(summary([], 30000, '2026-11-30').daysLeft).toBe(7)
    expect(summary([], 30000, '2026-12-06').daysLeft).toBe(1)
  })

  it('夏令時間開始的那週仍是 7 個日曆天（雪梨 2026-10-04）', () => {
    const range = /** @type {{ start: string, end: string }} */ (getWeekRange('2026-10-01'))
    expect(range).toEqual({ start: '2026-09-28', end: '2026-10-04' })
    const result = summarizeWeeklyBudget({
      budgetCents: 7000,
      lines: [],
      today: range.start,
      range,
    })
    expect(result.daysLeft).toBe(7)
    expect(result.dailyAllowanceCents).toBe(1000)
  })
})

describe('getBudgetLines：付款日與分類篩選', () => {
  it('Apple Pay A$42、手動買菜 A$30、已付房租 A$220、信用卡還款轉帳 A$42 → 計入 A$72', () => {
    const expenses = [
      paid('apple-1', 4200, { source: 'APPLE_PAY', merchant: 'Woolworths', needsReview: true }),
      paid('manual-1', 3000),
      paid('rent-1', 22000, { group: 'HOUSING', category: 'RENT' }),
    ]
    const entries = [
      {
        id: 'cc-1',
        type: 'TRANSFER',
        status: 'SETTLED',
        category: 'TRANSFER',
        date: '2026-12-02',
        convertedAudCents: 4200,
      },
    ]
    const { lines } = getBudgetLines({ expenses, entries, range: week })
    const result = summary(lines)
    expect(result.spentCents).toBe(7200)
    expect(result.remainingCents).toBe(22800)
    expect(result.reviewCount).toBe(1)
    expect(lines.find((line) => line.sourceId === 'apple-1')?.title).toBe('Woolworths')
  })

  it('同 ID 重送只算一筆；Apple Pay 改成 A$45 後計入 A$75', () => {
    const apple = paid('apple-1', 4200, { needsReview: true })
    const twice = getBudgetLines({ expenses: [apple, apple, paid('manual-1', 3000)], range: week })
    expect(summary(twice.lines).spentCents).toBe(7200)
    const edited = {
      ...apple,
      amountCents: 4500,
      payments: [{ occurrenceDate: '2026-12-01', paidAt: '2026-12-01', amountCents: 4500 }],
    }
    const after = getBudgetLines({ expenses: [edited, paid('manual-1', 3000)], range: week })
    expect(summary(after.lines).spentCents).toBe(7500)
  })

  it('有 payments 時用付款日與付款金額；空陣列表示沒有已付款', () => {
    const expense = paid('e1', 5000, {
      payments: [{ occurrenceDate: '2026-11-29', paidAt: '2026-11-30', amountCents: 4800 }],
    })
    const { lines } = getBudgetLines({
      expenses: [expense, paid('e2', 900, { payments: [] })],
      range: week,
    })
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ key: 'e1:2026-11-29', date: '2026-11-30', amountCents: 4800 })
  })

  it('週日到期但下週一才付款：算在付款那週', () => {
    const expense = paid('e1', 2000, { date: '2026-12-06', paidAt: '2026-12-07' })
    expect(getBudgetLines({ expenses: [expense], range: week }).lines).toHaveLength(0)
    const nextWeek = getWeekRange('2026-12-07')
    expect(getBudgetLines({ expenses: [expense], range: nextWeek }).lines).toHaveLength(1)
  })

  it('同週固定帳單的已付期數用 paidDates；未付款支出不計', () => {
    const weekly = paid('coffee', 500, {
      frequency: 'WEEKLY',
      status: 'PLANNED',
      category: 'COFFEE',
      date: '2026-11-02',
      paidDates: ['2026-11-23', '2026-11-30'],
    })
    const planned = paid('p1', 9900, { status: 'PLANNED' })
    const { lines } = getBudgetLines({ expenses: [weekly, planned], range: week })
    expect(lines.map((line) => line.key)).toEqual(['coffee:2026-11-30'])
  })

  it('外幣支出用鎖定的 AUD；缺換算不當成 A$0，另外計數', () => {
    const entries = [
      {
        id: 'jp',
        type: 'EXPENSE',
        status: 'SETTLED',
        category: 'DINING',
        date: '2026-12-02',
        currency: 'JPY',
        amountMinor: 1200,
        convertedAudCents: 1250,
      },
      {
        id: 'nz',
        type: 'EXPENSE',
        status: 'SETTLED',
        category: 'DINING',
        date: '2026-12-02',
        currency: 'NZD',
        amountMinor: 900,
        convertedAudCents: null,
      },
      {
        id: 'planned',
        type: 'EXPENSE',
        status: 'PLANNED',
        category: 'DINING',
        date: '2026-12-02',
        convertedAudCents: 800,
      },
    ]
    const result = getBudgetLines({ entries, range: week })
    expect(result.lines.map((line) => line.amountCents)).toEqual([1250])
    expect(result.missingConversionCount).toBe(1)
  })

  it('排除房租、固定帳單、保險、貸款、投資虧損', () => {
    for (const [group, category] of [
      ['HOUSING', 'RENT'],
      ['HOUSING', 'UTILITIES'],
      ['LIFE', 'PHONE'],
      ['LIFE', 'FITNESS'],
      ['INSURANCE', 'HEALTH_INSURANCE'],
      ['INSURANCE', 'CAR_INSURANCE'],
      ['FINANCE', 'LOAN'],
      ['FINANCE', 'INVESTMENT_LOSS'],
    ])
      expect(isBudgetCategory(category, group)).toBe(false)
    for (const category of [
      'GROCERIES',
      'DINING',
      'COFFEE',
      'FUEL',
      'TRANSIT',
      'SHOPPING',
      'OTHER',
    ])
      expect(isBudgetCategory(category)).toBe(true)
  })
})

describe('normalizeWeeklyBudget', () => {
  it('空值＝停用；範圍內整數 cents', () => {
    expect(normalizeWeeklyBudget(null)).toBeNull()
    expect(normalizeWeeklyBudget('')).toBeNull()
    expect(normalizeWeeklyBudget(30000)).toBe(30000)
    expect(normalizeWeeklyBudget(WEEKLY_BUDGET.maxCents)).toBe(100000)
  })
  it.each([0, -100, 100001, 12.5, 'abc'])('拒絕 %s', (value) => {
    expect(() => normalizeWeeklyBudget(value)).toThrow()
  })
})
