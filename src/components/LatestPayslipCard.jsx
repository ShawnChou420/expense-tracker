import { component, each } from '../lib/component.js'
import { computed, ref } from '../lib/state.js'
import { Button, Icon } from '../ui/index.js'
import { displayAud } from '../services/amountPrivacy.js'
import { PAY_ITEM_LABELS } from '../domain/payslip/classify.js'
import { getPayslipHighlights } from '../domain/payslip/summary.js'
import { t } from '../i18n/index.js'
import './LatestPayslipCard.scoped.css'

export const LatestPayslipCard = component(
  (props, { emit }) => {
    // 首頁「最近一期薪資」：匯入薪資單後立刻看到這一期實際賺了多少。

    const detailsOpen = ref(false)

    const highlights = computed(() => getPayslipHighlights(props.payslip))
    const shortDate = (date) => (date ? date.slice(5).replace('-', '/') : '')
    const periodLabel = computed(() => {
      const { periodStart, periodEnd } = props.payslip
      if (periodStart && periodEnd) return `${shortDate(periodStart)} – ${shortDate(periodEnd)}`
      return ''
    })
    const withholdingPercent = computed(() => {
      const { grossCents, taxCents } = props.payslip
      if (!grossCents || taxCents === null || taxCents === undefined) return null
      return Math.round((taxCents / grossCents) * 1000) / 10
    })
    const items = computed(() =>
      (props.payslip.items || []).filter(
        (item) => item.amountCents !== null && item.amountCents !== undefined,
      ),
    )

    return () => (
      <section aria-labelledby="latest-pay-title" className="latest-pay app-page__card">
        <header className="latest-pay__head">
          <span aria-hidden="true" className="latest-pay__icon">
            <Icon name="balance-list-o" />
          </span>
          <div>
            <h2 id="latest-pay-title">{t('latestPay.title')}</h2>
            <p>{props.payslip.employerName || t('latestPay.payslip')}</p>
          </div>
          <span className="latest-pay__badge">
            {props.isMember ? t('latestPay.saved') : t('latestPay.thisSession')}
          </span>
        </header>
        <div className="latest-pay__amount">
          <small>{t('latestPay.netPay')}</small>
          <strong>{props.format(props.payslip.netCents)}</strong>
          <span>
            {periodLabel.value ? t('latestPay.workPeriod', { period: periodLabel.value }) : ''}
            {t('latestPay.paidOn', { date: shortDate(props.payslip.payDate) })}
          </span>
        </div>
        <dl className="latest-pay__grid">
          <div>
            <dt>{t('latestPay.gross')}</dt>
            <dd>
              {props.payslip.grossCents === null ? '—' : props.format(props.payslip.grossCents)}
            </dd>
          </div>
          <div>
            <dt>
              {t('latestPay.payg')}
              {withholdingPercent.value !== null ? ` · ${withholdingPercent.value}%` : ''}
            </dt>
            <dd>{props.payslip.taxCents === null ? '—' : props.format(props.payslip.taxCents)}</dd>
          </div>
          <div>
            <dt>{t('latestPay.hours')}</dt>
            <dd>
              {highlights.value.hours === null
                ? '—'
                : t('latestPay.hoursValue', { hours: highlights.value.hours })}
            </dd>
          </div>
          <div>
            <dt>{t('latestPay.avgHourly')}</dt>
            <dd>
              {highlights.value.effectiveHourlyCents === null
                ? '—'
                : props.format(highlights.value.effectiveHourlyCents)}
            </dd>
          </div>
        </dl>
        {Boolean(items.value.length) && (
          <button
            type="button"
            aria-expanded={detailsOpen.value}
            onClick={() => {
              detailsOpen.value = !detailsOpen.value
            }}
            className="latest-pay__toggle"
          >
            {detailsOpen.value
              ? t('latestPay.hideItems')
              : t('latestPay.showItems', { count: items.value.length })}{' '}
            <Icon name={detailsOpen.value ? 'arrow-up' : 'arrow-down'} aria-hidden="true" />
          </button>
        )}
        {Boolean(detailsOpen.value) && (
          <ul className="latest-pay__items">
            {each(items.value, (item) => (
              <li key={item.rawName}>
                <span>
                  <strong>{PAY_ITEM_LABELS[item.type] || item.rawName}</strong>
                  <small>
                    {item.rawName}
                    {item.hours
                      ? t('latestPay.itemHours', { hours: item.hours, rate: `$${item.rate}` })
                      : ''}
                  </small>
                </span>
                <b>{props.format(item.amountCents)}</b>
              </li>
            ))}
          </ul>
        )}
        <div className="latest-pay__actions">
          {!props.scheduleReady ? (
            <Button
              type="primary"
              block
              icon="clock-o"
              onClick={() => emit('setup-schedule')}
              className="latest-pay__cta"
            >
              {t('latestPay.setupSchedule')}
            </Button>
          ) : (
            <Button
              type="primary"
              plain
              block
              icon="calendar-o"
              onClick={() => emit('open-payroll')}
              className="latest-pay__cta"
            >
              {t('latestPay.compareWeek')}
            </Button>
          )}
          <button type="button" onClick={() => emit('import-payslip')} className="latest-pay__link">
            <Icon name="add-o" />
            {t('latestPay.uploadNew')}
          </button>
        </div>
      </section>
    )
  },
  {
    name: 'LatestPayslipCard',
    props: { format: displayAud, payslip: undefined, scheduleReady: false, isMember: false },
  },
)
