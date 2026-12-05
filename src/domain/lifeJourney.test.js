import { describe, expect, it } from 'vitest'
import {
  buildTimelinePreview,
  getDayNumber,
  getHomeState,
  getJourneyDay,
  normalizeJourney,
} from './lifeJourney.js'

describe('normalizeJourney', () => {
  it('全部空白回傳 null', () => {
    expect(normalizeJourney({ arrivalDate: '', currentCity: '  ', goals: [] })).toBeNull()
    expect(normalizeJourney(null)).toBeNull()
  })
  it('整理日期、城市與目標', () => {
    expect(
      normalizeJourney({
        arrivalDate: '2026-10-01',
        departureDate: '2026-09-01',
        currentCity: '  Sydney   NSW ',
        goals: ['travel', 'hack', 'save', 'travel'],
      }),
    ).toEqual({
      arrivalDate: '2026-10-01',
      departureDate: null,
      currentCity: 'Sydney NSW',
      goals: ['save', 'travel'],
    })
  })
  it('無效日期改成 null', () => {
    expect(
      normalizeJourney({ arrivalDate: '2026-02-30', currentCity: 'Perth' })?.arrivalDate,
    ).toBeNull()
  })
})

describe('getJourneyDay', () => {
  it('抵澳日是 Day 1', () => {
    expect(getJourneyDay('2026-12-06', '2026-12-06')).toEqual({ status: 'in', day: 1 })
    expect(getJourneyDay('2026-10-01', '2026-12-06')).toEqual({ status: 'in', day: 67 })
  })
  it('尚未抵澳顯示倒數', () => {
    expect(getJourneyDay('2026-12-10', '2026-12-06')).toEqual({ status: 'before', daysUntil: 4 })
  })
  it('跨夏令時間仍是整天', () => {
    // 2026-10-04 雪梨進入夏令時間
    expect(getJourneyDay('2026-10-03', '2026-10-05')).toEqual({ status: 'in', day: 3 })
  })
  it('未設定或無效', () => {
    expect(getJourneyDay(null, '2026-12-06')).toEqual({ status: 'unset' })
    expect(getJourneyDay('bad', '2026-12-06')).toEqual({ status: 'unset' })
  })
  it('getDayNumber 只在抵澳後有值', () => {
    expect(getDayNumber('2026-12-01', '2026-12-03')).toBe(3)
    expect(getDayNumber('2026-12-05', '2026-12-03')).toBeNull()
  })
})

describe('getHomeState', () => {
  const base = {
    isMember: false,
    personalized: false,
    payReady: false,
    recordCount: 0,
    hasLedger: false,
    hasLifeRecords: false,
  }
  it('訪客 A／B／舊版訪客', () => {
    expect(getHomeState(base)).toBe('A')
    expect(getHomeState({ ...base, personalized: true })).toBe('B')
    expect(getHomeState({ ...base, payReady: true })).toBe('B')
    expect(getHomeState({ ...base, recordCount: 2 })).toBe('legacy-guest')
  })
  it('會員 C／D', () => {
    expect(getHomeState({ ...base, isMember: true })).toBe('C')
    expect(getHomeState({ ...base, isMember: true, hasLedger: true })).toBe('D')
    expect(getHomeState({ ...base, isMember: true, hasLifeRecords: true })).toBe('D')
    expect(getHomeState({ ...base, isMember: true, recordCount: 1 })).toBe('D')
  })
})

describe('buildTimelinePreview', () => {
  const today = '2026-12-06'
  it('最近三個有紀錄的日期，新到舊；不含未來', () => {
    const days = buildTimelinePreview({
      today,
      arrivalDate: '2026-12-01',
      journals: [
        { date: '2026-12-05', mood: 'GREAT', excerpt: '第一次去海邊' },
        { date: '2026-12-01', mood: null, excerpt: '' },
      ],
      income: [{ date: '2026-12-04', amountCents: 50_000 }],
      outgoings: [
        { date: '2026-12-04', amountCents: 2_000 },
        { date: '2026-12-02', amountCents: 1_500 },
      ],
      workRecords: [
        { workDate: '2026-12-06', grossPay: 300, paidMinutes: 480 },
        { workDate: '2026-12-07', grossPay: 300, paidMinutes: 480 },
        { workDate: '2026-12-03', grossPay: 0, paidMinutes: 0, shiftType: 'leave' },
      ],
    })
    expect(days.map((day) => day.date)).toEqual(['2026-12-06', '2026-12-05', '2026-12-04'])
    expect(days[0]).toMatchObject({
      kind: 'finance',
      shiftCount: 1,
      estimatedGrossCents: 30_000,
      hasMoney: false,
      dayNumber: 6,
    })
    expect(days[1]).toMatchObject({
      kind: 'journal',
      mood: 'GREAT',
      excerpt: '第一次去海邊',
      dayNumber: 5,
    })
    expect(days[2]).toMatchObject({
      incomeCents: 50_000,
      expenseCents: 2_000,
      balanceCents: 48_000,
      hasMoney: true,
    })
  })
  it('沒有任何紀錄回傳空陣列', () => {
    expect(buildTimelinePreview({ today })).toEqual([])
  })
  it('空白日記（沒有內容也沒有心情）不算紀錄', () => {
    expect(
      buildTimelinePreview({ today, journals: [{ date: today, mood: null, excerpt: '  ' }] }),
    ).toEqual([])
  })
  it('沒設定抵澳日時沒有 Day N', () => {
    const [day] = buildTimelinePreview({ today, journals: [{ date: today, mood: 'OKAY' }] })
    expect(day.dayNumber).toBeNull()
  })
})
