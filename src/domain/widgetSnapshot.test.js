import { describe, expect, it } from 'vitest'
import { buildWidgetSnapshot, formatLocalDateTime } from './widgetSnapshot.js'

const shift = (workDate, startTime, endTime, grossPay, extra = {}) => ({
  workDate,
  startTime,
  endTime,
  paidMinutes: 480,
  grossPay,
  shiftType: 'normal',
  ...extra,
})
// 2026-12-03（週四）下午 4 點
const now = new Date(2026, 11, 3, 16, 0)

describe('formatLocalDateTime', () => {
  it('用本地時間，不轉 UTC', () => {
    expect(formatLocalDateTime(new Date(2026, 0, 5, 7, 5))).toBe('2026-01-05T07:05')
  })
})

describe('buildWidgetSnapshot', () => {
  it('沒有班表：空的快照', () => {
    expect(buildWidgetSnapshot([], now)).toEqual({
      version: 1,
      generatedAt: '2026-12-03T16:00',
      shifts: [],
      leaveDates: [],
    })
  })

  it('每 15 分鐘一個已賺金額，與首頁 getEarnedSoFar 相同（時間比例），最後一點是整班金額', () => {
    const snapshot = buildWidgetSnapshot([shift('2026-12-04', '07:00', '08:00', 40)], now)
    expect(snapshot.shifts).toEqual([
      {
        workDate: '2026-12-04',
        start: '2026-12-04T07:00',
        end: '2026-12-04T08:00',
        grossCents: 4000,
        points: [
          { at: '2026-12-04T07:00', earnedCents: 0 },
          { at: '2026-12-04T07:15', earnedCents: 1000 },
          { at: '2026-12-04T07:30', earnedCents: 2000 },
          { at: '2026-12-04T07:45', earnedCents: 3000 },
          { at: '2026-12-04T08:00', earnedCents: 4000 },
        ],
      },
    ])
  })

  it('跨午夜的班：結束時間在隔天', () => {
    const snapshot = buildWidgetSnapshot([shift('2026-12-03', '22:00', '06:00', 200)], now)
    expect(snapshot.shifts[0].end).toBe('2026-12-04T06:00')
  })

  it('保留今天已結束的班，排除更早的班與超出天數的班，依開始時間排序', () => {
    const snapshot = buildWidgetSnapshot(
      [
        shift('2026-12-06', '07:00', '15:00', 200),
        shift('2026-12-03', '07:00', '15:00', 200), // 今天已下班：保留
        shift('2026-12-02', '07:00', '15:00', 200), // 昨天：排除
        shift('2026-12-11', '07:00', '15:00', 200), // 第 8 天：排除
        shift('2026-12-10', '07:00', '15:00', 200), // 第 7 天：保留
      ],
      now,
    )
    expect(snapshot.shifts.map((item) => item.workDate)).toEqual([
      '2026-12-03',
      '2026-12-06',
      '2026-12-10',
    ])
  })

  it('請假與沒有計薪工時的紀錄不算班；請假日期另外列出', () => {
    const snapshot = buildWidgetSnapshot(
      [
        shift('2026-12-05', '', '', 0, { shiftType: 'leave', paidMinutes: 0 }),
        shift('2026-12-05', '', '', 0, { shiftType: 'leave', paidMinutes: 0 }),
        shift('2026-12-01', '', '', 0, { shiftType: 'leave', paidMinutes: 0 }),
        shift('2026-12-07', '07:00', '15:00', 0, { paidMinutes: 0 }),
      ],
      now,
    )
    expect(snapshot.shifts).toEqual([])
    expect(snapshot.leaveDates).toEqual(['2026-12-05'])
  })
})
