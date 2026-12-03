import { formatLocalDate } from './date.js'
import { getEarnedSoFar, toShift } from './today.js'

/**
 * iPhone 主畫面小工具的資料快照。
 *
 * 小工具（Swift）只負責顯示，不重新計薪：這裡用首頁同一套 toShift／getEarnedSoFar，
 * 先算好每一班「每 15 分鐘已賺多少」，小工具依時間挑對應的點顯示。
 * 時間一律是裝置本地時間 YYYY-MM-DDTHH:mm（不帶時區、不轉 UTC），金額是整數 cents。
 * 帶未來幾天的班，App 沒打開的幾天內小工具也能自己切到下一班。
 */

export const WIDGET_SNAPSHOT_VERSION = 1
export const WIDGET_DAYS_AHEAD = 7
export const WIDGET_POINT_MINUTES = 15

const pad = (/** @type {number} */ value) => String(value).padStart(2, '0')

/** 本地時間 → 2026-12-04T07:00 */
export function formatLocalDateTime(/** @type {Date} */ date) {
  return `${formatLocalDate(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * @param {NonNullable<ReturnType<typeof toShift>>} shift
 * @param {number} stepMinutes
 */
function earnedPoints(shift, stepMinutes) {
  const points = []
  const step = stepMinutes * 60000
  for (let time = shift.start.getTime(); time < shift.end.getTime(); time += step) {
    const at = new Date(time)
    points.push({ at: formatLocalDateTime(at), earnedCents: getEarnedSoFar(shift, at).earnedCents })
  }
  points.push({ at: formatLocalDateTime(shift.end), earnedCents: shift.grossCents })
  return points
}

/**
 * @param {any[]} records 班表紀錄（與首頁相同的 workRecords）
 * @param {Date} now
 * @param {{ daysAhead?: number, stepMinutes?: number }} [options]
 */
export function buildWidgetSnapshot(
  records,
  now,
  { daysAhead = WIDGET_DAYS_AHEAD, stepMinutes = WIDGET_POINT_MINUTES } = {},
) {
  const today = formatLocalDate(now)
  const horizon = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysAhead + 1)
  const lastDay = formatLocalDate(new Date(horizon.getTime() - 1))
  const list = Array.isArray(records) ? records : []

  const shifts = list
    .map(toShift)
    .filter((shift) => shift !== null)
    // 還沒結束的班，加上今天已經結束的班（小工具顯示「今天賺了多少」）
    .filter(
      (shift) => shift.start < horizon && (shift.end > now || formatLocalDate(shift.end) === today),
    )
    .sort((a, b) => a.start.getTime() - b.start.getTime())
    .map((shift) => ({
      workDate: shift.workDate,
      start: formatLocalDateTime(shift.start),
      end: formatLocalDateTime(shift.end),
      grossCents: shift.grossCents,
      points: earnedPoints(shift, stepMinutes),
    }))

  const leaveDates = [
    ...new Set(
      list
        .filter(
          (record) =>
            record?.shiftType === 'leave' && record.workDate >= today && record.workDate <= lastDay,
        )
        .map((record) => record.workDate),
    ),
  ].sort()

  return {
    version: WIDGET_SNAPSHOT_VERSION,
    generatedAt: formatLocalDateTime(now),
    shifts,
    leaveDates,
  }
}
