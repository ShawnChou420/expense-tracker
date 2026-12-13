import { describe, expect, it } from 'vitest'
import {
  annualTaxCents,
  estimateWeeklyTaxCents,
  projectSavingGoal,
  summarizePlanner,
} from './guestPlanner.js'
import { getWhmTaxBrackets } from './taxSettings.js'

const brackets = getWhmTaxBrackets(2026)

describe('annualTaxCents', () => {
  it('第一級距 15%', () => {
    expect(annualTaxCents(4_500_000, brackets)).toBe(675_000)
  })
  it('跨級距逐段計算', () => {
    // 45,000 × 15% + 5,000 × 30% = 6,750 + 1,500
    expect(annualTaxCents(5_000_000, brackets)).toBe(825_000)
    // 最高級距
    expect(annualTaxCents(20_000_000, brackets)).toBe(675_000 + 2_700_000 + 2_035_000 + 450_000)
  })
  it('0 或負數不扣稅', () => {
    expect(annualTaxCents(0, brackets)).toBe(0)
    expect(annualTaxCents(-100, brackets)).toBe(0)
  })
})

describe('estimateWeeklyTaxCents', () => {
  it('依所得年度取級距，年化後除回每週', () => {
    // 週薪 A$1,000 × 52 = 52,000 → 6,750 + 7,000 × 30% = 8,850 → 每週 170.19
    expect(estimateWeeklyTaxCents(100_000, '2026-12-06')).toBe(17_019)
  })
  it('沒有收入不扣稅', () => {
    expect(estimateWeeklyTaxCents(0, '2026-12-06')).toBe(0)
  })
  it('未列出的較早年度沿用最早設定', () => {
    expect(estimateWeeklyTaxCents(50_000, '2020-01-01')).toBe(7_500)
  })
})

describe('summarizePlanner', () => {
  it('稅前、稅後、每週／每月／六個月結餘', () => {
    const result = summarizePlanner(
      { rateCents: 2644, hoursHundredths: 3800, rentCents: 22000, livingCents: 30000 },
      '2026-12-06',
    )
    expect(result.grossCents).toBe(100_472)
    expect(result.netCents).toBe(result.grossCents - result.taxCents)
    expect(result.weeklyBalanceCents).toBe(result.netCents - 52_000)
    expect(result.monthlyBalanceCents).toBe(Math.round((result.weeklyBalanceCents * 52) / 12))
    expect(result.halfYearBalanceCents).toBe(result.weeklyBalanceCents * 26)
  })
  it('結餘可以是負數', () => {
    const result = summarizePlanner(
      { rateCents: 2000, hoursHundredths: 1000, rentCents: 50000, livingCents: 30000 },
      '2026-12-06',
    )
    expect(result.weeklyBalanceCents).toBeLessThan(0)
    expect(result.halfYearBalanceCents).toBeLessThan(0)
  })
})

describe('projectSavingGoal', () => {
  const today = '2026-12-06'
  it('預估週數與日期', () => {
    expect(
      projectSavingGoal(
        { targetCents: 500_000, currentCents: 100_000, weeklySavingCents: 40_000 },
        today,
      ),
    ).toEqual({
      status: 'on-track',
      percent: 20,
      remainingCents: 400_000,
      weeks: 10,
      date: '2027-02-14',
    })
  })
  it('無法整除時無條件進位', () => {
    const result = projectSavingGoal(
      { targetCents: 100_000, currentCents: 0, weeklySavingCents: 30_000 },
      today,
    )
    expect(result.status === 'on-track' && result.weeks).toBe(4)
  })
  it('結餘 ≤ 0：不給週數與日期', () => {
    for (const weeklySavingCents of [0, -5_000, Number.NaN]) {
      expect(
        projectSavingGoal({ targetCents: 500_000, currentCents: 0, weeklySavingCents }, today),
      ).toEqual({ status: 'no-surplus', percent: 0, remainingCents: 500_000 })
    }
  })
  it('已達成', () => {
    expect(
      projectSavingGoal(
        { targetCents: 500_000, currentCents: 600_000, weeklySavingCents: 1 },
        today,
      ),
    ).toEqual({ status: 'reached', percent: 100, remainingCents: 0 })
  })
  it('目標無效', () => {
    expect(
      projectSavingGoal({ targetCents: 0, currentCents: 0, weeklySavingCents: 1 }, today).status,
    ).toBe('invalid')
    expect(
      projectSavingGoal({ targetCents: Number.NaN, currentCents: 0, weeklySavingCents: 1 }, today)
        .status,
    ).toBe('invalid')
  })
  it('非常久的目標不列出日期，也不會是無限值', () => {
    const result = projectSavingGoal(
      { targetCents: 100_000_000, currentCents: 0, weeklySavingCents: 1 },
      today,
    )
    expect(result.status).toBe('on-track')
    if (result.status === 'on-track') {
      expect(Number.isFinite(result.weeks)).toBe(true)
      expect(result.date).toBeNull()
    }
  })
  it('負的現有存款視為 0', () => {
    const result = projectSavingGoal(
      { targetCents: 100_000, currentCents: -50_000, weeklySavingCents: 50_000 },
      today,
    )
    expect(result.status === 'on-track' && result.weeks).toBe(2)
  })
})

describe('summarizePlanner：加成時數與 Super（訪客試算 v4）', () => {
  const base = { rateCents: 3000, hoursHundredths: 4000, rentCents: 20_000, livingCents: 30_000 }
  it('沒有加成欄位（舊草稿）時與原本結果相同', () => {
    const result = summarizePlanner(base, '2026-12-06')
    expect(result.baseCents).toBe(120_000)
    expect(result.loadingCents).toBe(0)
    expect(result.grossCents).toBe(120_000)
  })
  it('加成時數 × 時薪 × 加成比例，計入稅前', () => {
    // 10 小時 × A$30 × 25% = A$75
    const result = summarizePlanner(
      { ...base, loadingHundredths: 1000, loadingBp: 2500 },
      '2026-12-06',
    )
    expect(result.loadingCents).toBe(7_500)
    expect(result.grossCents).toBe(127_500)
    expect(result.netCents).toBe(result.grossCents - result.taxCents)
  })
  it('加成時數不超過總工時', () => {
    const result = summarizePlanner(
      { ...base, hoursHundredths: 500, loadingHundredths: 4000, loadingBp: 10000 },
      '2026-12-06',
    )
    // 只有 5 小時可以加成：5 × 30 × 100% = 150
    expect(result.loadingCents).toBe(15_000)
  })
  it('Super 依所得年度比例另計，不影響結餘', () => {
    const withSuper = summarizePlanner(base, '2026-12-06')
    // 2026-27 沿用 12%
    expect(withSuper.superCents).toBe(14_400)
    expect(withSuper.weeklyBalanceCents).toBe(withSuper.netCents - 50_000)
    // 2024-25：11.5%
    expect(summarizePlanner(base, '2025-03-01').superCents).toBe(13_800)
  })
  it('沒有收入時 Super 為 0', () => {
    expect(summarizePlanner({ ...base, hoursHundredths: 0 }, '2026-12-06').superCents).toBe(0)
  })
})
