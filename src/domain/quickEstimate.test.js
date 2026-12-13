import { describe, expect, it } from 'vitest'
import { getMinimumWage, NATIONAL_MINIMUM_WAGES } from './minimumWage.js'
import {
  QUICK_HOURS,
  QUICK_LIVING,
  QUICK_RENT,
  formatQuickHours,
  getGuestNextStep,
  parseQuickMoney,
  parseQuickHours,
  parseQuickRate,
  quickGrossCents,
  quickLoadingCents,
  quickRemainingCents,
} from './quickEstimate.js'

describe('quickGrossCents', () => {
  it('預設 A$26.44 × 38 小時 = A$1,004.72', () => {
    const wage = getMinimumWage('2026-11-20')
    expect(wage.hourlyCents).toBe(2644)
    expect(quickGrossCents(wage.hourlyCents, QUICK_HOURS.defaultHundredths)).toBe(100472)
  })

  it('簡易試算與官方週薪有進位差異，不當成法定週薪', () => {
    expect(quickGrossCents(2644, 3800)).not.toBe(NATIONAL_MINIMUM_WAGES[0].weeklyCents)
  })

  it('小數工時與時薪', () => {
    expect(quickGrossCents(3167, 3750)).toBe(118763) // 31.67 × 37.5 = 1187.625 → 1187.63
    expect(quickGrossCents(2644, 0)).toBe(0)
  })
})

describe('parseQuickRate', () => {
  it.each([
    ['31.67', 3167],
    ['A$31.67', 3167],
    ['$1,0', 2000],
    ['26.444', 2644],
    [' 45 ', 4500],
    ['１０', 2000],
    ['99', 6000],
    [26.44, 2644],
  ])('%s → %s', (input, cents) => {
    expect(parseQuickRate(input)).toBe(cents)
  })

  it.each(['', 'abc', '-5', '1.2.3', Number.NaN])('%s 無效', (input) => {
    expect(parseQuickRate(input)).toBeNull()
  })
})

describe('parseQuickHours', () => {
  it.each([
    ['37.5', 3750],
    ['38', 3800],
    ['37.3', 3725],
    ['37.4', 3750],
    ['80', 7000],
    [0, 0],
  ])('%s → %s', (input, hundredths) => {
    expect(parseQuickHours(input)).toBe(hundredths)
  })

  it('無效回傳 null', () => {
    expect(parseQuickHours('x')).toBeNull()
  })

  it('formatQuickHours 去掉多餘的 0', () => {
    expect(formatQuickHours(3750)).toBe('37.5')
    expect(formatQuickHours(3800)).toBe('38')
    expect(formatQuickHours(3725)).toBe('37.25')
  })
})

describe('getMinimumWage', () => {
  it('早於第一筆時用最早那筆；之後用最新生效的', () => {
    expect(getMinimumWage('2020-01-01')).toBe(NATIONAL_MINIMUM_WAGES[0])
    expect(getMinimumWage('2030-01-01')).toBe(NATIONAL_MINIMUM_WAGES.at(-1))
  })
})

describe('房租與生活費試算', () => {
  it('A$30 × 38 小時扣掉房租 A$220、生活費 A$300 剩 A$620（未扣稅）', () => {
    const gross = quickGrossCents(3000, 3800)
    expect(gross).toBe(114000)
    expect(quickRemainingCents(gross, QUICK_RENT.defaultCents, QUICK_LIVING.defaultCents)).toBe(
      62000,
    )
  })

  it('成本大於薪資時回傳負值（每週預估不足）', () => {
    expect(quickRemainingCents(50000, 40000, 30000)).toBe(-20000)
  })

  it('房租可為零', () => {
    expect(parseQuickMoney('0', QUICK_RENT)).toBe(0)
    expect(quickRemainingCents(100000, 0, 30000)).toBe(70000)
  })

  it.each([
    ['220', 22000],
    ['A$312.45', 31245],
    ['1,150', 115000],
    ['３００', 30000],
    ['5000', 120000],
    ['', null],
    ['abc', null],
    ['-5', null],
  ])('房租輸入 %s → %s', (input, expected) => {
    expect(parseQuickMoney(input, QUICK_RENT)).toBe(expected)
  })

  it('生活費上限 A$1,000，輸入精確到分', () => {
    expect(parseQuickMoney('1200', QUICK_LIVING)).toBe(100000)
    expect(parseQuickMoney('299.99', QUICK_LIVING)).toBe(29999)
  })
})

describe('getGuestNextStep', () => {
  it('會員沒有訪客下一步', () => {
    expect(getGuestNextStep({ isGuest: false, payReady: false, recordCount: 0 })).toBeNull()
  })
  it('還沒確認費率：快速試算', () => {
    expect(getGuestNextStep({ isGuest: true, payReady: false, recordCount: 0 })).toBe('estimate')
  })
  it('費率已確認、尚未設定固定排班：算這一班能賺多少', () => {
    expect(getGuestNextStep({ isGuest: true, payReady: true, recordCount: 0 })).toBe('first-shift')
  })
  it('費率與固定排班都設定好、但還沒有班表：預覽並套用本週班表', () => {
    expect(
      getGuestNextStep({ isGuest: true, payReady: true, recordCount: 0, scheduleReady: true }),
    ).toBe('apply-week')
  })
  it('已經有班表：回到一般首頁', () => {
    expect(getGuestNextStep({ isGuest: true, payReady: true, recordCount: 1 })).toBeNull()
    expect(getGuestNextStep({ isGuest: true, payReady: false, recordCount: 2 })).toBeNull()
  })
})

describe('quickLoadingCents', () => {
  it('時薪 × 加成時數 × 比例', () => {
    expect(quickLoadingCents(3000, 3800, 800, 5000)).toBe(12_000)
  })
  it('沒有加成時數或比例為 0', () => {
    expect(quickLoadingCents(3000, 3800, 0, 2500)).toBe(0)
    expect(quickLoadingCents(3000, 3800, 800, 0)).toBe(0)
  })
  it('加成時數超過總工時時以總工時為上限', () => {
    expect(quickLoadingCents(2000, 100, 5000, 10000)).toBe(2_000)
  })
})
