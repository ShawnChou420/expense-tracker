import { component, cx } from '../../lib/component.js'
import { Icon } from '../../ui/index.js'
import { t } from '../../i18n/index.js'
import './PeriodSwitcher.scoped.css'

export const PeriodSwitcher = component(
  (props, { emit }) => {
    // 本週／本月切換＋上一期／下一期＋返回本期。

    return () => (
      <section aria-label={t('period.filterAria')} className="period-switcher app-page__card">
        <div className="period-switcher__modes">
          <button
            type="button"
            onClick={() => emit('update:period', 'week')}
            className={cx({ selected: props.period === 'week' })}
          >
            {t('common.thisWeek')}
          </button>
          <button
            type="button"
            onClick={() => emit('update:period', 'month')}
            className={cx({ selected: props.period === 'month' })}
          >
            {t('common.thisMonth')}
          </button>
        </div>
        <div className="period-switcher__nav">
          <button type="button" aria-label={t('period.previous')} onClick={() => emit('move', -1)}>
            <Icon name="arrow-left" />
          </button>
          <strong>{props.rangeLabel}</strong>
          <button type="button" aria-label={t('period.next')} onClick={() => emit('move', 1)}>
            <Icon name="arrow" />
          </button>
        </div>
        {!props.isCurrent && (
          <button type="button" onClick={() => emit('reset')} className="period-switcher__reset">
            {t('period.backToCurrent')}
          </button>
        )}
      </section>
    )
  },
  { name: 'PeriodSwitcher', props: { period: undefined, rangeLabel: undefined, isCurrent: false } },
)
