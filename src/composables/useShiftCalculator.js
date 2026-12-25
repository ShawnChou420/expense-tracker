import { computed } from '../lib/state.js'
import { roundTo } from '../utils/number.js'
import { DEFAULT_ZONE, shiftClock } from '../domain/shiftClock.js'

export function useShiftCalculator({
  workDate,
  timeZone,
  secondStart,
  secondEnd,
  startTime,
  endTime,
  smokoMinutesPerBreak,
  smokoCountOverride,
  baseRate,
  casualLoadingRate,
  shiftLoadingRate,
  saturdayOrdLoadingRate,
  sundayLoadingRate,
  timeHalfRate,
  doubleRate,
}) {
  const workSummary = computed(() =>
    shiftClock({
      workDate: workDate.value,
      startTime: startTime.value,
      endTime: endTime.value,
      timeZone: timeZone?.value ?? DEFAULT_ZONE,
      secondStart: secondStart?.value,
      secondEnd: secondEnd?.value,
      smokoCount: smokoCountOverride?.value == null ? null : Number(smokoCountOverride.value),
      smokoMinutes: Number(smokoMinutesPerBreak.value),
    }),
  )
  const shiftStartDay = computed(() => workSummary.value?.segments[0]?.weekday ?? null)
  const minutes = (filter, raw = false) =>
    (workSummary.value?.segments ?? []).reduce(
      (sum, item) => sum + (filter(item) ? (raw ? item.rawMinutes : item.paidMinutes) : 0),
      0,
    )
  const weekday = (day) => day.weekday >= 1 && day.weekday <= 5
  const saturday = (day) => day.weekday === 6
  const sunday = (day) => day.weekday === 0
  const holiday = (day) => day.holiday
  const segmentedMinutes = computed(() => ({
    weekdayMinutes: minutes(weekday, true),
    saturdayMinutes: minutes(saturday, true),
    sundayMinutes: minutes(sunday, true),
  }))
  const paidSegmentedMinutes = computed(() => ({
    weekdayPaidMinutes: minutes(weekday),
    saturdayPaidMinutes: minutes(saturday),
    sundayPaidMinutes: minutes(sunday),
    holidayPaidMinutes: minutes(holiday),
  }))
  const holidaySummary = computed(() => ({
    holidayMinutes: minutes(holiday, true),
    holidayPaidMinutes: minutes(holiday),
  }))

  const isNightShift = computed(() => {
    if (!workSummary.value || !startTime.value || !endTime.value) return false
    return workSummary.value.crossesMidnight || startTime.value < '06:00'
  })

  const saturdayRuleBreakdown = computed(() => {
    const satMinutes = paidSegmentedMinutes.value.saturdayPaidMinutes
    if (!satMinutes) return { satOrdMinutes: 0, timeHalfMinutes: 0, doubleMinutes: 0 }

    return {
      satOrdMinutes: 0,
      timeHalfMinutes: Math.min(satMinutes, 180),
      doubleMinutes: Math.max(satMinutes - 180, 0),
    }
  })

  const payBreakdown = computed(() => {
    if (!workSummary.value) return null

    const weekdayHours = roundTo(paidSegmentedMinutes.value.weekdayPaidMinutes / 60, 4)
    const saturdayHours = roundTo(paidSegmentedMinutes.value.saturdayPaidMinutes / 60, 4)
    const sunOrdHours = roundTo(paidSegmentedMinutes.value.sundayPaidMinutes / 60, 4)
    const paidHours = roundTo(workSummary.value.paidMinutes / 60, 4)
    const holidayHours = roundTo(holidaySummary.value.holidayPaidMinutes / 60, 4)

    const satOrdHours = roundTo(saturdayRuleBreakdown.value.satOrdMinutes / 60, 4)
    const timeHalfHours = roundTo(saturdayRuleBreakdown.value.timeHalfMinutes / 60, 4)
    const doubleHours = roundTo(saturdayRuleBreakdown.value.doubleMinutes / 60, 4)

    const ordinaryHours = roundTo(Math.max(paidHours - timeHalfHours - doubleHours, 0), 4)
    const regularNightHours = roundTo(
      Math.max(ordinaryHours - holidayHours - sunOrdHours - satOrdHours, 0),
      4,
    )

    const basePay = roundTo(ordinaryHours * baseRate.value, 2)
    const casualPay = roundTo(ordinaryHours * casualLoadingRate.value, 2)
    const shiftPay = isNightShift.value ? roundTo(regularNightHours * shiftLoadingRate.value, 2) : 0

    const holidayPenaltyRate = roundTo(baseRate.value * 1.5, 3)
    const holidayPenaltyPay = roundTo(holidayHours * holidayPenaltyRate, 2)

    const satOrdPay = roundTo(satOrdHours * saturdayOrdLoadingRate.value, 2)
    const timeHalfPay = roundTo(timeHalfHours * timeHalfRate.value, 2)
    const doublePay = roundTo(doubleHours * doubleRate.value, 2)
    const sunOrdPay = roundTo(sunOrdHours * sundayLoadingRate.value, 2)

    const grossPay = roundTo(
      basePay +
        casualPay +
        shiftPay +
        holidayPenaltyPay +
        satOrdPay +
        timeHalfPay +
        doublePay +
        sunOrdPay,
      2,
    )

    return {
      // 實際有計夜班加給的工時（用來判斷這一班是否用到夜班費率）
      nightHours: isNightShift.value ? regularNightHours : 0,
      weekdayHours,
      saturdayHours,
      sunOrdHours,
      holidayHours,
      ordinaryHours,
      satOrdHours,
      timeHalfHours,
      doubleHours,
      basePay,
      casualPay,
      shiftPay,
      holidayPenaltyRate,
      holidayPenaltyPay,
      satOrdPay,
      timeHalfPay,
      doublePay,
      sunOrdPay,
      grossPay,
    }
  })

  return {
    shiftStartDay,
    workSummary,
    isNightShift,
    holidaySummary,
    segmentedMinutes,
    paidSegmentedMinutes,
    saturdayRuleBreakdown,
    payBreakdown,
  }
}
