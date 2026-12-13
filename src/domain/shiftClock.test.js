import { describe, it, expect } from 'vitest'
import {
  shiftClock,
  flatShift,
  overlaps,
  paySegments,
  allocateShiftPay,
  confirmedWork,
  localNow,
} from './shiftClock.js'
import { getWeeklyPaySummary } from './weeklyPay.js'
const night = {
  workDate: '2026-12-06',
  startTime: '20:45',
  endTime: '06:00',
  rateCents: 3000,
  breakMinutes: 0,
  confirmed: true,
}
const clock = (workDate, startTime, endTime, timeZone = 'Australia/Sydney', options = {}) =>
  shiftClock({ workDate, startTime, endTime, timeZone, smokoCount: 0, ...options })
describe('shift instants and reconciled pay', () => {
  it('places one shift in two weekly totals without duplicating an allowance', () => {
    const record = flatShift(night)
    if (!record) throw Error('missing shift')
    expect(record.segments).toEqual([
      { date: '2026-12-06', paidMinutes: 195, grossCents: 9750 },
      { date: '2026-12-07', paidMinutes: 360, grossCents: 18000 },
    ])
    expect(getWeeklyPaySummary([record], '2026-12-06', { ppeAllowance: 5 })).toMatchObject({
      grossCents: 10250,
      paidMinutes: 195,
    })
    expect(getWeeklyPaySummary([record], '2026-12-07', { ppeAllowance: 5 })).toMatchObject({
      grossCents: 18000,
      paidMinutes: 360,
    })
    expect(confirmedWork(record)).toBe(true)
    expect(confirmedWork({ ...record, confirmed: false })).toBe(false)
    expect(record.startUtc).toBe('2026-12-06T09:45:00Z')
  })
  it('allocates exactly one cent and keeps Sunday loading on the right side', () => {
    const c = clock(night.workDate, night.startTime, night.endTime)
    expect(allocateShiftPay(c, { grossPay: 0.01 }).map((s) => s.grossCents)).toEqual([0, 1])
    expect(
      allocateShiftPay(c, { grossPay: 287.5, basePay: 277.5, sunOrdPay: 10 }).map(
        (s) => s.grossCents,
      ),
    ).toEqual([10750, 18000])
    expect(paySegments({ ...night, paidMinutes: 555, grossPay: 277.5 }).length).toBe(2)
    expect(paySegments({ ...night, paidMinutes: 551, grossPay: 277.5 }).length).toBe(1)
  })
  it('uses real elapsed time through DST in Sydney and remains independent of browser location', () => {
    expect(clock('2026-04-05', '00:00', '06:00')?.totalMinutes).toBe(420)
    expect(clock('2026-10-04', '00:00', '06:00')?.totalMinutes).toBe(300)
    expect(clock('2026-10-04', '00:00', '06:00', 'Australia/Brisbane')?.totalMinutes).toBe(360)
    expect(clock('2026-10-04', '00:00', '06:00', 'Australia/Lord_Howe')?.totalMinutes).toBe(330)
    expect(clock('2026-10-04', '02:30', '03:30')).toBeNull()
    expect(clock('2026-04-05', '02:15', '03:15')?.ambiguousStart).toBe(true)
    expect(clock('2026-04-05', '02:15', '03:15')?.totalMinutes).toBe(120)
    expect(
      clock('2026-04-05', '02:15', '03:15', 'Australia/Sydney', { secondStart: true })
        ?.totalMinutes,
    ).toBe(60)
    expect(localNow('Australia/Perth', Date.parse('2026-11-22T14:30Z')).day).toBe(22)
    expect(localNow('Australia/Sydney', Date.parse('2026-11-22T14:30Z')).day).toBe(23)
  })
  it('never charges the same break twice, detects overlap across dates and permits adjacent jobs', () => {
    const s = shiftClock({ ...night, smokoCount: 3, smokoMinutes: 30 })
    if (!s) throw Error('missing shift')
    expect(s.paidMinutes).toBe(465)
    expect(s.segments.reduce((a, p) => a + p.paidMinutes, 0)).toBe(465)
    expect(shiftClock({ ...night, startTime: '05:15', smokoCount: 2, smokoMinutes: 30 })).toBeNull()
    expect(shiftClock({ ...night, startTime: '06:00' })).toBeNull()
    expect(
      overlaps({ ...night, workDate: '2026-12-07', startTime: '05:59', endTime: '08:00' }, [night]),
    ).toBe(true)
    expect(
      overlaps({ ...night, workDate: '2026-12-07', startTime: '06:00', endTime: '08:00' }, [night]),
    ).toBe(false)
  })
})
