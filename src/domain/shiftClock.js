import { Temporal } from '@js-temporal/polyfill'
import { isValidTime, parseTimeToMinutes } from '../utils/time.js'
import { isNswPublicHoliday } from '../utils/holidays.js'
import { dollarsToCents } from './money.js'

export const AUSTRALIAN_ZONES = Object.freeze([
  'Australia/Sydney',
  'Australia/Melbourne',
  'Australia/Brisbane',
  'Australia/Adelaide',
  'Australia/Perth',
  'Australia/Hobart',
  'Australia/Darwin',
  'Australia/Broken_Hill',
  'Australia/Lord_Howe',
  'Australia/Eucla',
])
export const DEFAULT_ZONE = 'Australia/Sydney'
export const zoneOrDefault = (zone) => (AUSTRALIAN_ZONES.includes(zone) ? zone : DEFAULT_ZONE)
export const localNow = (zone, epochMs = Date.now()) =>
  Temporal.Instant.fromEpochMilliseconds(epochMs).toZonedDateTimeISO(zoneOrDefault(zone))
export const zonedDate = (zone, epochMs = Date.now()) =>
  localNow(zone, epochMs).toPlainDate().toString()
export const moveDate = (date, days) => Temporal.PlainDate.from(date).add({ days }).toString()
export const moveMonth = (date, months) => Temporal.PlainDate.from(date).add({ months }).toString()

// Never silently move a nonexistent hour across a DST gap. At a fold, the UI can select
// either occurrence. Preserve the chosen instants so travelling cannot rewrite a shift.
function inZone(date, time, zone, second) {
  const local = date.toPlainDateTime(Temporal.PlainTime.from(time))
  const early = local.toZonedDateTime(zone, { disambiguation: 'earlier' })
  if (!early.toPlainDateTime().equals(local)) return null
  const late = local.toZonedDateTime(zone, { disambiguation: 'later' })
  return { value: second ? late : early, ambiguous: !early.equals(late) }
}

function breakWindows(duration, count, length) {
  if (
    !Number.isInteger(count) ||
    count < 0 ||
    count > 3 ||
    !Number.isInteger(length) ||
    length < 0 ||
    count * length >= duration
  )
    return null
  const windows = []
  // Smoko ends at elapsed hours 4, 8, 12. If shortened manually, move earlier
  // breaks back as well. Clipping each independently would charge the same time twice.
  let limit = duration
  for (let i = count; i > 0; i--) {
    const end = Math.min(limit, i * 240)
    const start = end - length
    if (start < 0) return null
    if (length) windows.unshift({ start, end })
    limit = start
  }
  return windows
}

/** @param {{workDate:string, startTime:string, endTime:string, timeZone?:string,
 *  secondStart?:boolean,secondEnd?:boolean,smokoCount?:number|null,smokoMinutes?:number}} input */
export function shiftClock(input) {
  const { workDate, startTime, endTime, timeZone = DEFAULT_ZONE, secondStart, secondEnd } = input
  if (
    !AUSTRALIAN_ZONES.includes(timeZone) ||
    !/^\d{4}-\d\d-\d\d$/.test(workDate) ||
    !isValidTime(startTime) ||
    !isValidTime(endTime) ||
    startTime === endTime
  )
    return null
  try {
    const date = Temporal.PlainDate.from(workDate)
    const crossesMidnight = endTime < startTime
    const start = inZone(date, startTime, timeZone, secondStart)
    const end = inZone(crossesMidnight ? date.add({ days: 1 }) : date, endTime, timeZone, secondEnd)
    if (!start || !end) return null
    const begin = start.value.epochMilliseconds
    const finish = end.value.epochMilliseconds
    const totalMinutes = (finish - begin) / 60000
    if (totalMinutes <= 0 || totalMinutes > 1500 || !Number.isInteger(totalMinutes)) return null
    const smokoCount = input.smokoCount ?? (totalMinutes >= 480 ? 2 : totalMinutes >= 240 ? 1 : 0)
    const smokoMinutes = input.smokoMinutes ?? 0
    const windows = breakWindows(totalMinutes, smokoCount, smokoMinutes)
    if (!windows) return null
    const segments = []
    let offset = 0
    let day = date
    while (offset < totalMinutes) {
      const next = day.add({ days: 1 })
      const until = Math.min(
        totalMinutes,
        (next.toZonedDateTime(timeZone).epochMilliseconds - begin) / 60000,
      )
      if (until <= offset) return null
      const rawMinutes = until - offset
      const unpaid = windows.reduce(
        (sum, item) => sum + Math.max(0, Math.min(until, item.end) - Math.max(offset, item.start)),
        0,
      )
      segments.push({
        date: day.toString(),
        weekday: day.dayOfWeek % 7,
        rawMinutes,
        paidMinutes: rawMinutes - unpaid,
        holiday: isNswPublicHoliday(new Date(day.year, day.month - 1, day.day, 12)),
      })
      offset = until
      day = next
    }
    return {
      startMinutes: parseTimeToMinutes(startTime),
      endMinutes: parseTimeToMinutes(endTime),
      startUtc: start.value.toInstant().toString(),
      endUtc: end.value.toInstant().toString(),
      timeZone,
      ambiguousStart: start.ambiguous,
      ambiguousEnd: end.ambiguous,
      secondStart: !!secondStart,
      secondEnd: !!secondEnd,
      totalMinutes,
      smokoCount,
      smokoMinutes,
      smokoDeductMinutes: smokoCount * smokoMinutes,
      paidMinutes: totalMinutes - smokoCount * smokoMinutes,
      segments,
      crossesMidnight,
    }
  } catch {
    return null
  }
}

// Apportion already-rounded cents by cumulative weight. Totals reconcile exactly, including
// a Sunday night split across pay periods and Saturday overtime paid only on Saturday.
function allocate(segments, cents, weight) {
  const weights = segments.map((segment) => Math.max(0, weight(segment)))
  const total = weights.reduce((a, b) => a + b, 0)
  if (!total || !cents) return 0
  let paid = 0,
    accumulated = 0
  for (const [index, row] of segments.entries()) {
    accumulated += weights[index]
    const next = Math.round((cents * accumulated) / total)
    row.grossCents += next - paid
    paid = next
  }
  return paid
}
export function allocateShiftPay(clock, pay) {
  const rows = clock.segments.map((item) => ({ ...item, grossCents: 0 }))
  let remaining = dollarsToCents(pay.grossPay) ?? 0
  const add = (keys, predicate) => {
    const total = keys.reduce((sum, key) => sum + (dollarsToCents(pay[key]) ?? 0), 0)
    remaining -= allocate(rows, Math.min(remaining, total), (row) =>
      predicate(row) ? row.paidMinutes : 0,
    )
  }
  add(['timeHalfPay', 'doublePay', 'satOrdPay'], (row) => row.weekday === 6)
  add(['sunOrdPay'], (row) => row.weekday === 0)
  add(['holidayPenaltyPay'], (row) => row.holiday)
  add(['shiftPay'], (row) => row.weekday > 0 && row.weekday < 6 && !row.holiday)
  add(['basePay', 'casualPay'], (row) => row.weekday !== 6)
  allocate(rows, remaining, (row) => row.paidMinutes)
  return rows.map(({ date, paidMinutes, grossCents }) => ({ date, paidMinutes, grossCents }))
}

export function stampShift(clock, pay) {
  return {
    timeZone: clock.timeZone,
    startUtc: clock.startUtc,
    endUtc: clock.endUtc,
    secondStart: clock.secondStart,
    secondEnd: clock.secondEnd,
    segments: allocateShiftPay(clock, pay),
  }
}

/** Legacy rows remain byte-for-byte unchanged. Only split a legacy night if the paid
 * minutes can be reconciled exactly. A difference never changes its previously saved pay. */
export function paySegments(row, zone = DEFAULT_ZONE) {
  const grossCents = dollarsToCents(row.grossPay) ?? 0
  const paidMinutes = Math.max(0, Number(row.paidMinutes) || 0)
  const parts = row.segments
  if (
    Array.isArray(parts) &&
    parts.length &&
    parts.length <= 3 &&
    parts.every(
      (part) =>
        part &&
        /^\d{4}-\d\d-\d\d$/.test(part.date) &&
        Number.isSafeInteger(part.grossCents) &&
        part.grossCents >= 0 &&
        Number.isInteger(part.paidMinutes) &&
        part.paidMinutes >= 0,
    ) &&
    parts.reduce((sum, part) => sum + part.grossCents, 0) === grossCents &&
    parts.reduce((sum, part) => sum + part.paidMinutes, 0) === paidMinutes
  )
    return parts
  if (row.startTime > row.endTime && row.shiftType !== 'leave' && paidMinutes) {
    const count = Number(row.smokoCount) || 0
    const clock = shiftClock({
      ...row,
      timeZone: row.timeZone || zone,
      smokoCount: count,
      smokoMinutes: count ? Number(row.smokoDeductMinutes) / count : 0,
    })
    if (clock?.paidMinutes === paidMinutes) return allocateShiftPay(clock, row)
  }
  return [{ date: row.workDate, paidMinutes, grossCents }]
}

export function confirmedWork(row) {
  return (
    row.shiftType !== 'leave' &&
    (row.confirmed === true ||
      (row.confirmed == null && row.source === 'HISTORICAL_USER_CONFIRMED'))
  )
}
export function withinShiftRange(records, range, zone = DEFAULT_ZONE) {
  if (!range) return []
  const inside = (day) => day >= range.start && day <= range.end
  return records.flatMap((row) => {
    if (row.shiftType === 'leave') return inside(row.workDate) ? [row] : []
    const parts = paySegments(row, zone).filter((part) => inside(part.date))
    if (!parts.length) return []
    return [
      {
        ...row,
        grossPay: parts.reduce((sum, part) => sum + part.grossCents, 0) / 100,
        paidMinutes: parts.reduce((sum, part) => sum + part.paidMinutes, 0),
      },
    ]
  })
}

export function flatShift(input) {
  const clock = shiftClock({
    ...input,
    smokoCount: input.breakMinutes ? 1 : 0,
    smokoMinutes: input.breakMinutes,
  })
  if (
    !clock ||
    !Number.isSafeInteger(input.rateCents) ||
    input.rateCents < 1 ||
    input.rateCents > 100000
  )
    return null
  const grossPay = Math.round((clock.paidMinutes * input.rateCents) / 60) / 100
  const dayMinutes = (predicate) =>
    clock.segments.filter(predicate).reduce((sum, row) => sum + row.paidMinutes, 0)
  return {
    id: input.id,
    workDate: input.workDate,
    startTime: input.startTime,
    endTime: input.endTime,
    shiftType: 'normal',
    jobName: input.jobName,
    jobId: input.jobId,
    flatRateCents: input.rateCents,
    totalMinutes: clock.totalMinutes,
    paidMinutes: clock.paidMinutes,
    smokoCount: clock.smokoCount,
    smokoDeductMinutes: clock.smokoDeductMinutes,
    weekdayPaidMinutes: dayMinutes((row) => row.weekday > 0 && row.weekday < 6),
    saturdayPaidMinutes: dayMinutes((row) => row.weekday === 6),
    sundayPaidMinutes: dayMinutes((row) => row.weekday === 0),
    basePay: grossPay,
    grossPay,
    confirmed: input.confirmed === true,
    remark: input.remark || '',
    ...stampShift(clock, { grossPay }),
  }
}

export function intervalFor(row, zone = DEFAULT_ZONE) {
  if (row.shiftType === 'leave') return null
  const clock =
    row.startUtc && row.endUtc
      ? row
      : shiftClock({ ...row, timeZone: row.timeZone || zone, smokoCount: 0 })
  if (!clock) return null
  const start = Date.parse(clock.startUtc)
  const end = Date.parse(clock.endUtc)
  return Number.isFinite(start) && end > start ? { start, end } : null
}

export function overlaps(row, existing, zone = DEFAULT_ZONE) {
  const a = intervalFor(row, zone)
  if (!a) return false
  return existing.some((other) => {
    if (row.id != null && String(other.id) === String(row.id)) return false
    if (other.shiftType === 'leave') return row.workDate === other.workDate
    const b = intervalFor(other, zone)
    return b && a.start < b.end && b.start < a.end
  })
}
