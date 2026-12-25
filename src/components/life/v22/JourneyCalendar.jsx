import { component, cx, each } from '../../../lib/component.js'
import { computed } from '../../../lib/state.js'
import { w } from './words.js'
import { t, currentLocale } from '../../../i18n/index.js'

export const JourneyCalendar = component(
  (props, { emit }) => {
    const labels = computed(() =>
      Array.from({ length: 7 }, (_, i) =>
        new Date(Date.UTC(2026, 0, 5 + i)).toLocaleDateString(currentLocale(), {
          weekday: currentLocale() === 'en-AU' ? 'short' : 'narrow',
          timeZone: 'UTC',
        }),
      ),
    )
    const offset = computed(
      () => (new Date(props.days[0]?.date + 'T12:00:00Z').getUTCDay() + 6) % 7,
    )
    const moods = computed(() => new Map(props.journals.map((row) => [row.date, row.mood])))
    const photoDates = computed(() => new Set(props.media.map((item) => item.date)))
    function description(d) {
      return [
        d.date,
        d.work ? w('work') : null,
        d.count ? w('netCash') + ' ' + props.money(d.income - d.spent) : null,
        moods.value.has(d.date) ? w('entries') : null,
        moods.value.get(d.date) ? t('today.moods.' + moods.value.get(d.date)) : null,
        photoDates.value.has(d.date) ? w('photos') : null,
      ]
        .filter(Boolean)
        .join(' · ')
    }

    return () => (
      <>
        <div className="et-calendar">
          {each(labels.value, (label, i) => (
            <small key={i}>{label}</small>
          ))}
          {each(offset.value, (i) => (
            <span key={'blank' + i} />
          ))}
          {each(props.days, (d) => (
            <button
              key={d.date}
              data-day={d.date}
              aria-label={description(d)}
              aria-pressed={props.selected === d.date}
              aria-current={d.date === props.today ? 'date' : undefined}
              onClick={() => emit('date', d.date)}
            >
              <b>{Number(d.date.slice(-2))}</b>
              <span className="et-marks">
                {Boolean(d.work) && <i />}
                {Boolean(d.count) && <i className={cx(d.income >= d.spent ? 'gain' : 'loss')} />}
                {Boolean(moods.value.has(d.date)) && <i className="memory" />}
                {Boolean(photoDates.value.has(d.date)) && <i className="image" />}
              </span>
            </button>
          ))}
        </div>
        <div className="et-key">
          <span>
            <i />
            {w('work')}
          </span>
          <span>
            <i className="gain" />
            {w('income')}
          </span>
          <span>
            <i className="loss" />
            {w('expense')}
          </span>
          <span>
            <i className="memory" />
            {w('entries')}
          </span>
          <span>
            <i className="image" />
            {w('photos')}
          </span>
        </div>
      </>
    )
  },
  {
    name: 'JourneyCalendar',
    props: {
      days: undefined,
      selected: undefined,
      today: undefined,
      journals: undefined,
      media: undefined,
      hidden: false,
      money: undefined,
    },
  },
)
