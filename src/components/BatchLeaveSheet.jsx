import { component, cx, each } from '../lib/component.js'
import { computed, ref, watch } from '../lib/state.js'
import { Button, Calendar, Icon, Popup, Radio, RadioGroup, showToast } from '../ui/index.js'
import { formatDateLabel } from '../i18n/format.js'
import { leaveTypeLabel } from '../i18n/labels.js'
import { LEAVE_TYPES, planBatchLeave } from '../domain/leaveTypes.js'
import { addDays, daysBetweenInclusive } from '../domain/visaJourney.js'
import { formatLocalDate, parseLocalDate } from '../domain/date.js'
import { t, currentLocale } from '../i18n/index.js'
import './BatchLeaveSheet.scoped.css'

export const BatchLeaveSheet = component(
  (props, { emit }) => {
    // 請假（單日或一段期間）：選日期區間與請假類型。已有實際工作的日期列為衝突，由使用者決定略過或改成請假。

    const MAX_DAYS = 62
    const start = ref('')
    const end = ref('')
    const leaveType = ref('HOLIDAY')
    const conflictMode = ref('SKIP')
    // 日曆重新開啟時重設選取狀態
    const calendarKey = ref(0)
    const calendarOpen = ref(false)

    watch(
      () => props.show,
      (show) => {
        if (!show) return
        start.value = props.defaultDate
        end.value = props.defaultDate
        leaveType.value = 'HOLIDAY'
        conflictMode.value = 'SKIP'
        calendarOpen.value = false
      },
      { immediate: true },
    )

    // 日曆：點開始日、再點結束日（同一天點兩次＝單日）
    const calendarDefault = computed(() => {
      const date = parseLocalDate(props.defaultDate) ?? new Date()
      return [date, date]
    })
    const calendarMin = computed(() => {
      const date = parseLocalDate(props.defaultDate) ?? new Date()
      return new Date(date.getFullYear() - 1, date.getMonth(), 1)
    })
    const calendarMax = computed(() => {
      const date = parseLocalDate(props.defaultDate) ?? new Date()
      return new Date(date.getFullYear() + 1, date.getMonth() + 1, 0)
    })
    function onCalendarConfirm(value) {
      const [first, second] = Array.isArray(value) ? value : [value]
      start.value = first ? formatLocalDate(first) : ''
      end.value = second ? formatLocalDate(second) : start.value
      calendarOpen.value = false
    }
    const rangeLabel = computed(() => {
      void currentLocale()
      const label = (/** @type {string} */ text) =>
        parseLocalDate(text) ? formatDateLabel(text) : ''
      if (!start.value) return ''
      const days = daysBetweenInclusive(start.value, end.value)
      return start.value === end.value
        ? t('leaveSheet.oneDay', { date: label(start.value) })
        : t('leaveSheet.manyDays', { start: label(start.value), end: label(end.value), days })
    })

    const rangeError = computed(() => {
      if (!start.value || !end.value) return t('leaveSheet.chooseDates')
      if (end.value < start.value) return t('leaveSheet.endBeforeStart')
      if (daysBetweenInclusive(start.value, end.value) > MAX_DAYS)
        return t('leaveSheet.maxDays', { max: MAX_DAYS })
      return ''
    })
    const dates = computed(() => {
      if (rangeError.value) return []
      const list = []
      for (let date = start.value; date <= end.value; date = addDays(date, 1)) list.push(date)
      return list
    })
    const plan = computed(() => planBatchLeave(props.records, dates.value))

    function apply() {
      if (rangeError.value) return showToast(rangeError.value)
      const changed =
        plan.value.create.length +
        plan.value.updateLeave.length +
        (conflictMode.value === 'REPLACE' ? plan.value.conflicts.length : 0)
      if (!changed) return showToast(t('leaveSheet.noChange'))
      emit('apply', {
        dates: dates.value,
        leaveType: leaveType.value,
        conflictMode: conflictMode.value,
      })
    }

    return () => (
      <Popup
        show={props.show}
        position="bottom"
        round
        closeable
        safeAreaInsetBottom
        onUpdateShow={(event) => emit('update:show', event)}
        className="leave-sheet"
      >
        <div className="leave-sheet__body">
          <h2>{t('leaveSheet.title')}</h2>
          <button
            type="button"
            onClick={() => {
              calendarOpen.value = true
            }}
            className="leave-range"
          >
            <Icon name="calendar-o" />
            <span className="leave-range__text">{rangeLabel.value || t('trips.chooseDate')}</span>
            <span className="leave-range__action">{t('leaveSheet.pickRange')}</span>
          </button>
          <Calendar
            show={calendarOpen.value}
            onUpdateShow={(value) => {
              calendarOpen.value = value
            }}
            key={calendarKey.value}
            type="range"
            teleport="body"
            title={t('leaveSheet.calendarTitle')}
            subtitle={undefined}
            allowSameDay
            defaultDate={calendarDefault.value}
            minDate={calendarMin.value}
            maxDate={calendarMax.value}
            maxRange={MAX_DAYS}
            rangePrompt={t('leaveSheet.maxDays', { max: MAX_DAYS })}
            confirmText={t('leaveSheet.confirm')}
            confirmDisabledText={t('leaveSheet.tapEnd')}
            onConfirm={onCalendarConfirm}
          />
          <p className="leave-sheet__hint">{t('leaveSheet.hint')}</p>
          {Boolean(rangeError.value) && <p className="leave-sheet__error">{rangeError.value}</p>}
          <h3>{t('leaveSheet.type')}</h3>
          <div role="radiogroup" aria-label={t('leaveSheet.type')} className="leave-types">
            {each(LEAVE_TYPES, (type) => (
              <button
                key={type.id}
                type="button"
                role="radio"
                aria-checked={leaveType.value === type.id}
                onClick={() => {
                  leaveType.value = type.id
                }}
                className={cx('leave-type', { 'is-selected': leaveType.value === type.id })}
              >
                {leaveTypeLabel(type.id, type.label)}
              </button>
            ))}
          </div>
          <p className="leave-sheet__note">{t('leaveSheet.note')}</p>
          {Boolean(dates.value.length) && (
            <div className="leave-plan">
              <span>{t('leaveSheet.createCount', { count: plan.value.create.length })}</span>
              {Boolean(plan.value.updateLeave.length) && (
                <span>{t('leaveSheet.updateCount', { count: plan.value.updateLeave.length })}</span>
              )}
              {Boolean(plan.value.conflicts.length) && (
                <span className="leave-plan__conflict">
                  {t('leaveSheet.conflictCount', { count: plan.value.conflicts.length })}
                </span>
              )}
            </div>
          )}
          {Boolean(plan.value.conflicts.length) && (
            <div role="alert" className="leave-conflict">
              <strong>{t('leaveSheet.conflictTitle')}</strong>
              <p>
                {plan.value.conflicts
                  .map(
                    (record) => `${record.workDate.slice(5)} ${record.startTime}–${record.endTime}`,
                  )
                  .join('、')}
              </p>
              <RadioGroup
                modelValue={conflictMode.value}
                onUpdateModelValue={(value) => {
                  conflictMode.value = value
                }}
                className="leave-conflict__options"
              >
                {(group) => (
                  <>
                    <Radio group={group} name="SKIP">
                      {t('leaveSheet.skip')}
                    </Radio>
                    <Radio group={group} name="REPLACE">
                      {t('leaveSheet.replace')}
                    </Radio>
                  </>
                )}
              </RadioGroup>
            </div>
          )}
          <Button block type="primary" onClick={apply} className="leave-sheet__primary">
            {t('leaveSheet.apply')}
          </Button>
        </div>
      </Popup>
    )
  },
  { name: 'BatchLeaveSheet', props: { show: false, records: undefined, defaultDate: undefined } },
)
