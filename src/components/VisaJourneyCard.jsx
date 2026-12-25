import { component, each } from '../lib/component.js'
import { computed, ref } from '../lib/state.js'
import { Button, Icon, Progress } from '../ui/index.js'
import { countRosterWorkDays } from '../domain/visaJourney.js'
import { t } from '../i18n/index.js'
import './VisaJourneyCard.scoped.css'

export const VisaJourneyCard = component(
  (props, { emit }) => {
    // 首頁的集簽卡片。數字全部來自 getVisaJourneyProgress()；只是個人估算，不是官方認定。

    const detailsOpen = ref(false)
    const tracking = computed(
      () => props.settings && props.settings.goal && props.settings.goal !== 'NONE',
    )
    const recordedDays = computed(() => countRosterWorkDays(props.progress?.counts) ?? 0)
    const markedDays = computed(() => props.progress?.counts?.markedDays ?? 0)
    const showHistoryPrompt = computed(
      () =>
        tracking.value &&
        props.progress &&
        !props.progress.hasHistory &&
        !props.settings.historyDismissed,
    )
    const formatDate = (/** @type {string} */ date) => {
      const [y, m, d] = date.split('-').map(Number)
      return `${y}/${m}/${d}`
    }
    const estimateText = computed(() => {
      const estimate = props.progress?.estimate
      if (!estimate?.date) return null
      return estimate.basis === 'REACHED'
        ? t('visa.estimateReached', { date: formatDate(estimate.date) })
        : t('visa.estimateBy', { date: formatDate(estimate.date) })
    })

    return () => (
      <section aria-labelledby="visa-card-title" className="visa-card app-page__card">
        {/* 尚未設定 */}
        {!props.settings ? (
          <>
            <div className="visa-card__head">
              <h2 id="visa-card-title">Visa Journey</h2>
            </div>
            <p className="visa-card__lead">{t('visa.setupLead')}</p>
            <Button
              type="primary"
              size="small"
              onClick={() => emit('setup')}
              className="visa-card__cta"
            >
              {t('visa.setGoal')}
            </Button>
          </>
        ) : tracking.value && props.progress ? (
          <>
            <div className="visa-card__head">
              <div>
                <span className="visa-card__status">{t('visa.tracking')}</span>
                <h2 id="visa-card-title">{t(`visa.goals.${props.settings.goal}`)}</h2>
              </div>
              <button
                type="button"
                aria-label={t('visa.editSettings')}
                onClick={() => emit('setup')}
                className="visa-card__icon"
              >
                <Icon name="setting-o" />
              </button>
            </div>
            <div className="visa-card__stats">
              <div>
                <strong>{recordedDays.value}</strong>
                <span>{t('visa.recordedDays')}</span>
              </div>
              <div>
                <strong>{props.progress.remainingDays}</strong>
                <span>{t('visa.remainingEstimate')}</span>
              </div>
            </div>
            <div className="visa-card__bar-label">
              <span>{t('visa.progressLabel')}</span>
              <strong>{props.progress.percent}%</strong>
            </div>
            <Progress
              percentage={props.progress.percent}
              showPivot={false}
              color="var(--color-primary)"
              trackColor="var(--color-primary-soft)"
              strokeWidth="8"
              aria-label={t('visa.progressAria', { percent: props.progress.percent })}
            />
            <p className="visa-card__meta">
              {t('visa.requirement', {
                workDays: props.progress.requiredWorkDays,
                minDays: props.progress.minDays,
              })}{' '}
              {Boolean(props.progress.counts?.historicalDays) && (
                <>{t('visa.historicalDays', { count: props.progress.counts.historicalDays })}</>
              )}{' '}
              {t('visa.countsDiffer', { marked: markedDays.value })}
            </p>
            {Boolean(props.progress.rule) && (
              <p role="note" className="visa-card__rule">
                <Icon name="info-o" aria-hidden="true" />
                {props.progress.rule.id === 'TRANSITIONAL' ? (
                  <span>{t('visa.ruleTransitional', { date: props.progress.rule.deadline })}</span>
                ) : (
                  <span>{t('visa.ruleNew', { date: props.progress.rule.effectiveFrom })}</span>
                )}
              </p>
            )}
            <p className="visa-card__estimate">
              <Icon name="clock-o" />
              {estimateText.value ? (
                <span>{estimateText.value}</span>
              ) : (
                <span>
                  {t('visa.estimateUnknown', {
                    reason: props.progress.estimate?.reason || t('visa.notEnoughData'),
                  })}
                </span>
              )}
            </p>
            {Boolean(showHistoryPrompt.value) && (
              <div className="visa-card__prompt">
                <p>{t('visa.historyPrompt')}</p>
                <Button type="primary" size="small" onClick={() => emit('import-history')}>
                  {t('visa.addHistory')}
                </Button>
              </div>
            )}
            {props.progress.reviewItems.length ? (
              <button
                type="button"
                aria-expanded={detailsOpen.value}
                onClick={() => {
                  detailsOpen.value = !detailsOpen.value
                }}
                className="visa-card__review"
              >
                <Icon name="warning-o" />{' '}
                {t('visa.reviewCount', { count: props.progress.reviewItems.length })}{' '}
                <Icon name={detailsOpen.value ? 'arrow-up' : 'arrow-down'} />
              </button>
            ) : (
              <button
                type="button"
                aria-expanded={detailsOpen.value}
                onClick={() => {
                  detailsOpen.value = !detailsOpen.value
                }}
                className="visa-card__review is-quiet"
              >
                {t('visa.basis')} <Icon name={detailsOpen.value ? 'arrow-up' : 'arrow-down'} />
              </button>
            )}
            {Boolean(detailsOpen.value) && (
              <div className="visa-card__details">
                {Boolean(props.progress.reviewItems.length) && (
                  <ul>
                    {each(props.progress.reviewItems, (item) => (
                      <li key={item.code}>{item.message}</li>
                    ))}
                  </ul>
                )}
                <h3>{t('visa.basis')}</h3>
                <ul>
                  {each(props.progress.assumptions, (text) => (
                    <li key={text}>{text}</li>
                  ))}
                  {Boolean(props.progress.payslip.checkedPayslips) && (
                    <li>
                      {t('visa.payslipChecked', {
                        payslips: props.progress.payslip.checkedPayslips,
                        days: props.progress.payslip.supportedDays,
                      })}
                    </li>
                  )}
                </ul>
                {!showHistoryPrompt.value && (
                  <Button size="small" plain type="primary" onClick={() => emit('import-history')}>
                    {t('visa.addHistory')}
                  </Button>
                )}
              </div>
            )}
            <p className="visa-card__disclaimer">{t('visa.disclaimer')}</p>
          </>
        ) : null}
      </section>
    )
  },
  { name: 'VisaJourneyCard', props: { settings: null, progress: null } },
)
