import { getActualTransactions } from './dashboard.js'
import { getWeekRange, isDateInRange, parseLocalDate, formatLocalDate } from './date.js'
import { getFinanceItems, getFinanceSummary } from './finances.js'
import { confirmedWork, intervalFor, moveDate, withinShiftRange } from './shiftClock.js'
import { getWeeklyPaySummary } from './weeklyPay.js'
import { dollarsToCents, sumCents } from './money.js'

export function calendarDays(range) {
  const date = parseLocalDate(range.start)
  if (!date || !parseLocalDate(range.end)) return []
  const days = []
  while (days.length < 42 && formatLocalDate(date) <= range.end) {
    days.push(formatLocalDate(date))
    date.setDate(date.getDate() + 1)
  }
  return days
}

export function activityIndex(source) {
  const actual = getActualTransactions(source)
  const index = new Map()
  function day(date) {
    if (!index.has(date)) index.set(date, { income: 0, spent: 0, work: 0, count: 0 })
    return index.get(date)
  }
  for (const item of actual.income) {
    day(item.date).income += item.amountCents
    day(item.date).count++
  }
  for (const item of actual.outgoings) {
    day(item.date).spent += item.amountCents
    day(item.date).count++
  }
  for (const row of source.workRecords ?? [])
    if (row.shiftType !== 'leave') day(row.workDate).work++
  return index
}
export function periodSummary(source, index, range) {
  const summary = getFinanceSummary({ ...source, range })
  const all = calendarDays(range).map((date) => ({
    date,
    ...(index.get(date) ?? { income: 0, spent: 0, count: 0, work: 0 }),
  }))
  const items = getFinanceItems({ ...source, range, workRecords: [] })
  return {
    ...summary,
    days: all,
    range,
    items,
    hasCash: all.some((day) => day.count > 0),
    shifts: all.reduce((sum, day) => sum + day.work, 0),
  }
}
export function weeklyPosition(source, day, rates) {
  const range = getWeekRange(day)
  const cash = getFinanceSummary({ ...source, range, workRecords: [] })
  const work = source.workRecords ?? []
  const confirmed = getWeeklyPaySummary(work.filter(confirmedWork), day, rates)
  const planned = withinShiftRange(
    work.filter((row) => row.shiftType !== 'leave' && !confirmedWork(row)),
    range,
  )
  const forecast = sumCents(planned.map((row) => dollarsToCents(row.grossPay) ?? 0))
  return {
    range,
    paidMinutes: confirmed.paidMinutes,
    gross: confirmed.shiftCount ? confirmed.grossCents : null,
    spent: cash.paidExpenseCents,
    net:
      confirmed.shiftCount || cash.paidExpenseCents
        ? confirmed.grossCents - cash.paidExpenseCents
        : null,
    forecast: planned.length ? forecast : null,
    unconverted: cash.unconverted.length,
  }
}

export function goalPosition(goal, savings, today) {
  const latest = savings
    .filter((row) => row.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date))[0]
  const balance = latest?.amountCents ?? (goal?.startDate <= today ? goal.initialCents : null)
  const percent =
    goal?.targetCents > 0 && balance != null
      ? Math.max(0, Math.round((100 * balance) / goal.targetCents))
      : null
  return {
    name: goal?.name ?? '',
    balance,
    target: goal?.targetCents ?? null,
    percent,
    asOf: latest?.date ?? goal?.startDate ?? null,
  }
}

export function dayEvents(source, date, zone, epochMs) {
  const previous = moveDate(date, -1)
  const rows = []
  for (const shift of source.workRecords ?? []) {
    if (shift.shiftType === 'leave' || (shift.workDate !== date && shift.workDate !== previous))
      continue
    const interval = intervalFor(shift, zone)
    if (!interval) continue
    const endDay = shift.startTime > shift.endTime ? moveDate(shift.workDate, 1) : shift.workDate
    const ended = interval.end <= epochMs
    const active = interval.start <= epochMs && !ended
    if (shift.workDate !== date && endDay !== date) continue
    // One actionable row per source per day. A night can end today and another start tonight.
    const finish = endDay === date && (ended || shift.workDate !== date)
    rows.push({
      key: 'shift:' + shift.id,
      shift,
      time: finish ? shift.endTime : shift.startTime,
      label: active ? 'working' : ended ? 'endShift' : 'nextShift',
      done: ended,
      confirmed: confirmedWork(shift),
      icon: 'work',
    })
  }
  const expenses = new Map((source.expenses || []).map((item) => [item.id, item]))
  for (const item of getFinanceItems({
    ...source,
    range: { start: date, end: date },
    workRecords: [],
  })) {
    const detail = item.sourceType === 'EXPENSE' ? expenses.get(item.sourceId) : item.detail?.entry
    const time = detail?.time || detail?.localTime || ''
    rows.push({
      key: item.key,
      item,
      time,
      done: item.basis === 'ACTUAL',
      icon: item.category === 'COFFEE' ? 'coffee' : item.kind === 'INCOME' ? 'income' : 'expense',
    })
  }
  return rows.sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'))
}

export function upcoming(records, zone, epochMs, day) {
  // Filter by date before resolving legacy rows without stored instants.
  const earliest = moveDate(day, -1)
  const candidates = records
    .filter((r) => r.workDate >= earliest && r.shiftType !== 'leave')
    .sort((a, b) => a.workDate.localeCompare(b.workDate) || a.startTime.localeCompare(b.startTime))
  /** @type {{start:number, end:number, limit:string, row:any} | null} */
  let best = null
  for (const row of candidates) {
    if (best && row.workDate > best.limit) break
    const interval = intervalFor(row, zone)
    if (interval && interval.end > epochMs && (!best || interval.start < best.start))
      best = { row, ...interval, limit: moveDate(row.workDate, 1) }
  }
  return best?.row ?? null
}

export function weekCopyCandidates(records, selected, copy, conflicts) {
  const target = getWeekRange(selected)
  if (!target) return []
  const previous = getWeekRange(moveDate(target.start, -1))
  const added = []
  return records
    .filter((row) => row.shiftType !== 'leave' && isDateInRange(row.workDate, previous))
    .sort((a, b) => a.workDate.localeCompare(b.workDate))
    .map((row) => {
      const workDate = moveDate(row.workDate, 7)
      const next = copy(row, workDate)
      const blocked = !next || conflicts(next, [...records, ...added])
      if (!blocked) added.push(next)
      return { workDate, row, next, blocked }
    })
}
