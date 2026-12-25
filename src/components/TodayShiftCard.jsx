import { component, cx } from '../lib/component.js'
import { computed, ref } from '../lib/state.js'
import { Button, Dialog, Field, Icon } from '../ui/index.js'
import { getEarnedSoFar, getFocusShift } from '../domain/today.js'
import { describeStart, formatDateLabel, formatDuration } from '../i18n/format.js'
import { buildDirectionsUrl } from '../domain/navigation.js'
import { WORKPLACE_MAX_LENGTH } from '../domain/workProfile.js'
import { t } from '../i18n/index.js'
import './TodayShiftCard.scoped.css'

export const TodayShiftCard = component(
  (props, { emit }) => {
    // 首頁「今日工作」：正在上班／今天稍後／今天剛下班／下一班／休息。
    // 金額直接用班表上已算好的稅前薪資（useShiftCalculator），不在這裡重新計薪。

    const focus = computed(() => getFocusShift(props.records, props.now))
    const shift = computed(() => focus.value.shift)

    const title = computed(() => {
      const night = shift.value?.crossesMidnight
      switch (focus.value.kind) {
        case 'current':
          return night ? t('shiftCard.nightInProgress') : t('shiftCard.working')
        case 'later-today':
          return night ? t('dashboard.nightShift') : t('dashboard.todayShift')
        case 'finished':
          return t('shiftCard.finished')
        case 'leave':
          return t('shiftCard.onLeave')
        case 'next':
          return t('shiftCard.offToday')
        default:
          return t('shiftCard.offToday')
      }
    })

    const status = computed(() => {
      const value = shift.value
      if (!value) return ''
      if (focus.value.kind === 'current') {
        const left = Math.max(0, Math.round((value.end.getTime() - props.now.getTime()) / 60000))
        return t('shiftCard.timeLeft', { duration: formatDuration(left) })
      }
      if (focus.value.kind === 'finished') return t('shiftCard.wellDone')
      return describeStart(value, props.now)
    })

    /** 只有今天相關的班才放大顯示；「下一班」縮成一行提示 */
    const showDetail = computed(() =>
      ['current', 'later-today', 'finished'].includes(focus.value.kind),
    )
    const shiftLabel = computed(() =>
      shift.value
        ? `${shift.value.startTime} → ${shift.value.endTime}${shift.value.crossesMidnight ? t('shiftCard.nextDay') : ''}`
        : '',
    )
    // 上班中：依經過時間估算「今天已賺」，跟著首頁時鐘每分鐘更新
    const earned = computed(() =>
      focus.value.kind === 'current' ? getEarnedSoFar(shift.value, props.now) : null,
    )
    const directionsUrl = computed(() => buildDirectionsUrl(props.workplace))
    const workplaceOpen = ref(false)
    const workplaceDraft = ref('')
    function editWorkplace() {
      workplaceDraft.value = props.workplace || ''
      workplaceOpen.value = true
    }
    function saveWorkplace() {
      emit('save-workplace', workplaceDraft.value)
    }

    const restMessage = computed(() =>
      focus.value.kind === 'leave' ? t('shiftCard.leaveMessage') : t('shiftCard.restMessage'),
    )

    return () => (
      <section
        aria-labelledby="today-shift-title"
        className={cx('today-shift app-page__card', {
          'today-shift--active': focus.value.kind === 'current',
        })}
      >
        <div className="today-shift__head">
          <span aria-hidden="true" className="today-shift__icon">
            <Icon name={showDetail.value ? 'clock-o' : 'smile-o'} />
          </span>
          <div className="today-shift__titles">
            <h2 id="today-shift-title">{title.value}</h2>
            {showDetail.value ? (
              <p>
                {formatDateLabel(shift.value.workDate)} · {status.value}
              </p>
            ) : (
              <p>{restMessage.value}</p>
            )}
          </div>
          {focus.value.kind === 'current' && (
            <span className="today-shift__live">{t('dashboard.onShift')}</span>
          )}
        </div>
        {Boolean(showDetail.value) && (
          <>
            <button
              type="button"
              onClick={() => emit('open-payroll')}
              className="today-shift__body"
            >
              <strong className="today-shift__time">{shiftLabel.value}</strong>
              <span className="today-shift__meta">
                {t('shiftCard.paidTime', { duration: formatDuration(shift.value.paidMinutes) })}{' '}
                {shift.value.smokoDeductMinutes > 0 && (
                  <>
                    {t('shiftCard.smokoDeducted', {
                      duration: formatDuration(shift.value.smokoDeductMinutes),
                    })}
                  </>
                )}
              </span>
              {props.payReady && earned.value ? (
                <span className="today-shift__earned">
                  <small>{t('shiftCard.earnedSoFar')}</small>
                  <strong>
                    {props.currency} {props.money(earned.value.earnedCents)}
                  </strong>
                  <span aria-hidden="true" className="today-shift__bar">
                    <i style={{ width: `${Math.round(earned.value.fraction * 100)}%` }} />
                  </span>
                  <small>
                    {t('shiftCard.fullShiftEstimate', {
                      amount: `${props.currency} ${props.money(shift.value.grossCents)}`,
                    })}
                  </small>
                </span>
              ) : props.payReady ? (
                <span className="today-shift__pay">
                  <small>{t('shiftCard.estimatedGross')}</small>
                  <strong>
                    {props.currency} {props.money(shift.value.grossCents)}
                  </strong>
                </span>
              ) : null}
            </button>
            <Button
              size="small"
              plain
              type="primary"
              icon="underway-o"
              block
              onClick={() => emit('adjust-shift', shift.value.workDate)}
              className="today-shift__adjust"
            >
              {t('shiftCard.adjustTimes')}
            </Button>
            {!props.payReady && (
              <div role="note" className="today-shift__setup">
                <p>{t('shiftCard.noRates')}</p>
                <div>
                  <Button size="small" type="primary" onClick={() => emit('import-payslip')}>
                    {t('shiftCard.uploadPayslip')}
                  </Button>
                  <Button size="small" plain type="primary" onClick={() => emit('work-setup')}>
                    {t('shiftCard.manualSetup')}
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
        {Boolean(!showDetail.value && shift.value) && (
          <button type="button" onClick={() => emit('open-payroll')} className="today-shift__next">
            <span>{t('shiftCard.next', { when: describeStart(shift.value, props.now) })}</span>
            <Icon name="arrow" aria-hidden="true" />
          </button>
        )}
        {!showDetail.value && shift.value ? (
          <Button
            size="small"
            plain
            type="primary"
            icon="underway-o"
            block
            onClick={() => emit('adjust-shift', shift.value.workDate)}
            className="today-shift__adjust"
          >
            {t('shiftCard.adjustNext')}
          </Button>
        ) : !showDetail.value ? (
          <button type="button" onClick={() => emit('add-shift')} className="today-shift__next">
            <span>{t('shiftCard.noUpcoming')}</span>
            <Icon name="arrow" aria-hidden="true" />
          </button>
        ) : null}
        {Boolean(shift.value) && (
          <div className="today-shift__nav">
            {Boolean(directionsUrl.value) && (
              <a
                href={directionsUrl.value}
                target="_blank"
                rel="noopener noreferrer"
                className="today-shift__go"
              >
                <Icon name="guide-o" aria-hidden="true" />
                <span>{t('shiftCard.navigate', { place: props.workplace })}</span>
              </a>
            )}
            {directionsUrl.value ? (
              <button
                type="button"
                aria-label={t('shiftCard.editWorkplace')}
                onClick={editWorkplace}
                className="today-shift__place-edit"
              >
                <Icon name="edit" aria-hidden="true" />
              </button>
            ) : (
              <button type="button" onClick={editWorkplace} className="today-shift__place-set">
                <Icon name="location-o" aria-hidden="true" />
                {t('shiftCard.setWorkplace')}
              </button>
            )}
          </div>
        )}
        <Dialog
          show={workplaceOpen.value}
          onUpdateShow={(value) => {
            workplaceOpen.value = value
          }}
          title={t('shiftCard.workplaceTitle')}
          showCancelButton
          confirmButtonText={t('common.save')}
          onConfirm={saveWorkplace}
        >
          <div className="today-shift__place-form">
            <Field
              modelValue={workplaceDraft.value}
              onUpdateModelValue={(value) => {
                workplaceDraft.value = value
              }}
              type="textarea"
              rows={1}
              autosize
              placeholder={t('shiftCard.workplacePlaceholder')}
              maxlength={WORKPLACE_MAX_LENGTH}
              aria-label={t('shiftCard.workplaceTitle')}
              clearable
            />
            <p>{t('shiftCard.workplaceHint')}</p>
          </div>
        </Dialog>
      </section>
    )
  },
  {
    name: 'TodayShiftCard',
    props: {
      records: undefined,
      now: undefined,
      payReady: false,
      money: undefined,
      currency: 'AUD',
      workplace: null,
    },
  },
)
