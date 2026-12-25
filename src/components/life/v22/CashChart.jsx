import { component, cx, each } from '../../../lib/component.js'
import { computed } from '../../../lib/state.js'
import { w } from './words.js'
import { currentLocale } from '../../../i18n/index.js'

export const CashChart = component(
  (props, { emit }) => {
    const maximum = computed(() =>
      Math.max(1, ...props.days.map((day) => Math.max(day.income, day.spent))),
    )
    const label = (date, short) =>
      new Date(date + 'T12:00:00Z').toLocaleDateString(
        currentLocale(),
        short
          ? { weekday: 'narrow', timeZone: 'UTC' }
          : { month: 'short', day: 'numeric', timeZone: 'UTC' },
      )
    const height = (n) => (props.hidden ? '0%' : Math.round((100 * n) / maximum.value) + '%')
    const monthly = computed(() => props.days.length > 7)
    const current = computed(() => props.days.find((day) => day.date === props.selected))

    return () => (
      <>
        <div className={cx('et-chart', { 'is-month': monthly.value })}>
          {each(props.days, (day) => (
            <button
              key={day.date}
              onClick={() => emit('date', day.date)}
              aria-pressed={day.date === props.selected}
              aria-label={
                label(day.date, false) +
                ' ' +
                w('deposits') +
                ' ' +
                props.money(day.income) +
                ' ' +
                w('spent') +
                ' ' +
                props.money(day.spent)
              }
            >
              <span className="et-bars">
                <i style={{ height: height(day.income) }} />
                <i style={{ height: height(day.spent) }} />
              </span>
              <small>
                {!monthly.value
                  ? label(day.date, true)
                  : Number(day.date.slice(-2)) % 5 === 0
                    ? Number(day.date.slice(-2))
                    : ''}
              </small>
            </button>
          ))}
        </div>
        {Boolean(current.value?.count) && (
          <p aria-live="polite" className="et-chart-key">
            {label(props.selected, false)} · ↑ {props.money(current.value.income)} · ↓{' '}
            {props.money(current.value.spent)}
          </p>
        )}
      </>
    )
  },
  {
    name: 'CashChart',
    props: { days: undefined, selected: undefined, hidden: false, money: undefined },
  },
)
