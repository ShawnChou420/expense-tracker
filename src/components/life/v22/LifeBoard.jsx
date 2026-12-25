import { component, cx, each, shown, useId } from '../../../lib/component.js'
import { computed, ref, unref, watch } from '../../../lib/state.js'
import { Icon } from '../../../ui/index.js'
import { getDayNumber } from '../../../domain/lifeJourney.js'
import { formatCentsIn } from '../../../domain/displayCurrency.js'
import { expenseCategoryLabel, incomeCategoryLabel } from '../../../i18n/labels.js'
import { w } from './words.js'
import { Scene } from './Scene.jsx'
import { Glyph } from './Glyph.jsx'
import { CashChart } from './CashChart.jsx'
import { JourneyCalendar } from './JourneyCalendar.jsx'
import { GoalLine } from './GoalLine.jsx'
import { HomeDisclosure } from './HomeDisclosure.jsx'
import { TodayCards } from './TodayCards.jsx'
import { useTodayLayout } from '../../../composables/useTodayLayout.js'
import { userSeq } from '../../../services/authSession.js'
import { timelinePreview } from '../../../domain/todayLayout.js'
import { t, currentLocale } from '../../../i18n/index.js'
import './LifeBoard.scoped.css'

export const LifeBoard = component(
  (props, { emit, slots }) => {
    const m = computed(() => props.model)
    const layout = useTodayLayout(userSeq.value, undefined, props.preview)
    const allEvents = ref(false)
    const rowsId = useId()
    const basisId = useId()
    watch([() => props.view, () => props.model.date], () => {
      allEvents.value = false
    })
    const rows = computed(() =>
      props.view !== 'dashboard' || allEvents.value
        ? m.value.events
        : timelinePreview(m.value.events, m.value.upcoming),
    )
    const nextShift = computed(() => m.value.events.find((row) => row.shift && !row.done))
    const day = computed(() => getDayNumber(m.value.profile?.arrivalDate, m.value.date))
    const city = computed(() => m.value.profile?.currentCity || '')
    const cityName = computed(() => city.value.split(',')[0])
    const showBasis = ref(false)
    const LOCATION_PROMPT_KEY = 'et.dismissed.locationPrompt'
    const locationPromptDismissed = ref(false)
    try {
      if (!props.preview)
        locationPromptDismissed.value = localStorage.getItem(LOCATION_PROMPT_KEY) === '1'
    } catch {
      /* 讀不到時這次仍顯示提示，不影響記帳 */
    }
    function dismissLocationPrompt() {
      if (props.preview) return
      locationPromptDismissed.value = true
      try {
        localStorage.setItem(LOCATION_PROMPT_KEY, '1')
      } catch {
        /* 關閉只在這次開啟期間有效 */
      }
    }
    const showLocationPrompt = computed(
      () => props.view === 'dashboard' && !city.value && !locationPromptDismissed.value,
    )
    const dateText = (date, options = { month: 'short', day: 'numeric' }) =>
      new Intl.DateTimeFormat(currentLocale(), { ...options, timeZone: 'UTC' }).format(
        new Date(date + 'T12:00:00Z'),
      )
    const money = (cents) =>
      m.value.hidden ? '••••' : cents == null ? '—' : formatCentsIn(cents, m.value.currency)
    function title(item) {
      if (item.title) return item.title
      if (item.sourceType === 'SALARY_DEPOSIT') return w('deposits')
      if (item.kind === 'FARE') return w('trips')
      return item.kind === 'INCOME'
        ? incomeCategoryLabel(item.category, w('income'))
        : expenseCategoryLabel(item.category, w('expense'))
    }
    function formatItem(item) {
      if (m.value.hidden) return '••••'
      if (item.audCents == null) return '—'
      return (
        (item.kind === 'EXPENSE' || item.detail?.investmentLoss
          ? '−'
          : item.kind === 'TRANSFER'
            ? ''
            : '+') + money(item.audCents)
      )
    }
    function act(key, payload) {
      if (!props.preview) emit('action', key, payload)
    }
    function swiped(evt) {
      if (!touch || props.preview) return
      const to = evt.changedTouches[0]
      const x = to.clientX - touch.clientX
      const y = to.clientY - touch.clientY
      if (Math.abs(x) > 74 && Math.abs(x) > 2 * Math.abs(y)) act('step', x > 0 ? -1 : 1)
      touch = null
    }
    let touch
    const span = computed(() =>
      props.view === 'journey'
        ? dateText(m.value.date, { month: 'long', year: 'numeric' })
        : props.view === 'finances'
          ? dateText(m.value.period.range.start) + ' – ' + dateText(m.value.period.range.end)
          : dateText(m.value.date, { weekday: 'short', month: 'short', day: 'numeric' }),
    )

    return () => (
      <div
        data-theme={props.variant}
        className={cx(['et-board', 'is-' + props.view, { 'is-preview': props.preview }])}
      >
        <header className="et-top">
          <div className="et-heading">
            <h1>{w(props.view)}</h1>
            {showLocationPrompt.value ? (
              <div className="et-location-prompt">
                <button type="button" onClick={() => act('profile')} className="et-pin">
                  <Glyph name="pin" size={16} />
                  {w('noLocation')}
                </button>
                <button
                  type="button"
                  aria-label={w('later')}
                  onClick={dismissLocationPrompt}
                  className="et-square"
                >
                  <Glyph name="close" size={16} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                aria-label={city.value || w('noLocation')}
                onClick={() => act('profile')}
                className="et-pin"
              >
                <Glyph name="pin" size={16} />
                {Boolean(city.value) && <>{city.value}</>}
              </button>
            )}
          </div>
          <div className="et-head-tools">
            {Boolean(day.value) && (
              <button onClick={() => act('profile')} className="et-day">
                DAY <b>{day.value}</b>
              </button>
            )}
            <button
              aria-label={w('privacyToggle')}
              aria-pressed={m.value.hidden}
              onClick={() => act('hide')}
              className="et-square"
            >
              <Glyph name={m.value.hidden ? 'hidden' : 'eye'} size={21} />
            </button>
            <button
              aria-label={w('appearance')}
              onClick={() => act('appearance')}
              className="et-square"
            >
              <Icon name="brush-o" size="22" />
            </button>
          </div>
        </header>
        <div className="et-board-columns">
          <section className="et-main-col">
            <section
              onTouchStart={(event) => {
                touch = event.touches[0]
              }}
              onTouchEnd={swiped}
              className="et-overview"
            >
              {props.view === 'dashboard' && (
                <Scene
                  variant={props.variant}
                  day={day.value}
                  city={cityName.value}
                  forceDay={props.preview}
                />
              )}
              <div className="et-date-line">
                <button
                  type="button"
                  aria-label={
                    props.view === 'journey'
                      ? w('prevMonth')
                      : props.view === 'finances'
                        ? t('common.previousWeek')
                        : w('prev')
                  }
                  onClick={() => act('step', -1)}
                  className="et-square"
                >
                  <Glyph name="left" size={18} />
                </button>
                <label className="et-date-label">
                  <Glyph name="calendar" size={16} />
                  {span.value}{' '}
                  <input
                    type="date"
                    value={m.value.date}
                    min="1900-01-01"
                    max="9998-12-31"
                    aria-label={w('pickDate')}
                    onChange={(event) => event.target.value && act('date', event.target.value)}
                  />
                </label>
                <button
                  type="button"
                  aria-label={
                    props.view === 'journey'
                      ? w('nextMonth')
                      : props.view === 'finances'
                        ? t('common.nextWeek')
                        : w('next')
                  }
                  onClick={() => act('step', 1)}
                  className="et-square"
                >
                  <Glyph name="right" size={18} />
                </button>
              </div>
              {m.value.date !== m.value.today && (
                <button onClick={() => act('date', m.value.today)} className="et-return">
                  {w('goToday')}
                </button>
              )}
              {props.view === 'dashboard' && (
                <>
                  <div className="et-balance">
                    <button
                      onClick={() => {
                        showBasis.value = !showBasis.value
                      }}
                      aria-expanded={showBasis.value}
                      aria-controls={unref(basisId)}
                      className="et-basis"
                    >
                      {w(m.value.currentWeek ? 'net' : 'netOther')} <Icon name="info-o" />
                    </button>
                    <strong data-testid="weekly-balance" className="et-amount">
                      {money(m.value.week.net)} <small>{m.value.currency?.code || 'AUD'}</small>
                    </strong>
                    <p id={unref(basisId)} className="et-note" style={shown(showBasis.value)}>
                      {w('balanceNote')}
                    </p>
                  </div>
                  <div className="et-pair">
                    <button onClick={() => act('payroll')}>
                      <span>
                        <i>↗</i> {w('gross')}
                      </span>
                      <strong>{money(m.value.week.gross)}</strong>
                    </button>
                    <button onClick={() => act('finances')}>
                      <span>
                        <i>↘</i> {w('spent')}
                      </span>
                      <strong>{money(m.value.week.net == null ? null : m.value.week.spent)}</strong>
                    </button>
                  </div>
                  {m.value.week.forecast != null && (
                    <button onClick={() => act('payroll')} className="et-forecast">
                      {w('forecast')} · {money(m.value.week.forecast)}{' '}
                      <Glyph name="right" size={15} />
                    </button>
                  )}
                  {Boolean(m.value.week.unconverted) && <p className="et-note">{w('unknown')}</p>}
                </>
              )}
              {props.view === 'finances' && (
                <>
                  <div className="et-cash-title">
                    <div>
                      <small>{w('netCash')}</small>
                      <strong className="et-amount">
                        {money(m.value.period.hasCash ? m.value.period.netCents : null)}
                      </strong>
                    </div>
                    <div className="et-toggle">
                      {each(['week', 'month'], (unit) => (
                        <button
                          key={unit}
                          aria-pressed={unit === m.value.unit}
                          onClick={() => act('period', unit)}
                        >
                          {w(unit)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <CashChart
                    days={m.value.period.days}
                    selected={m.value.date}
                    hidden={m.value.hidden}
                    money={money}
                    onDate={(event) => act('date', event)}
                  />
                  <div className="et-pair">
                    <button onClick={() => act('ledger')}>
                      <span>
                        <i>↗</i> {w('deposits')}
                      </span>
                      <strong>
                        {money(m.value.period.hasCash ? m.value.period.confirmedIncomeCents : null)}
                      </strong>
                    </button>
                    <button onClick={() => act('expenses')}>
                      <span>
                        <i>↘</i> {w('spent')}
                      </span>
                      <strong>
                        {money(m.value.period.hasCash ? m.value.period.paidExpenseCents : null)}
                      </strong>
                    </button>
                  </div>
                  {Boolean(m.value.period.unconverted.length) && (
                    <p className="et-note">{w('unknown')}</p>
                  )}
                </>
              )}
              {props.view === 'journey' && (
                <JourneyCalendar
                  days={m.value.month.days}
                  selected={m.value.date}
                  today={m.value.today}
                  hidden={m.value.hidden}
                  journals={m.value.journals}
                  media={m.value.media}
                  money={money}
                  onDate={(event) => act('date', event)}
                />
              )}
            </section>
            {slots.priority?.()}
            {props.view === 'finances' && (
              <>
                <GoalLine
                  goal={m.value.goal}
                  money={money}
                  hidden={m.value.hidden}
                  onOpen={() => act('goals')}
                />
                <div className="et-section et-budget">
                  <button onClick={() => act('budget')} className="et-row">
                    <b>{w('budget')}</b>
                    <span>
                      {m.value.budget == null ? w('add') : money(m.value.budget)}{' '}
                      <Glyph name="right" size={17} />
                    </span>
                  </button>
                  {m.value.budget != null && (
                    <p className="et-note">
                      {w('remaining')} · {money(m.value.budget - m.value.week.spent)}
                    </p>
                  )}
                  {Boolean(
                    m.value.period.plannedExpenseCents || m.value.period.receivable.totalCents,
                  ) && (
                    <button onClick={() => act('ledger')} className="et-row">
                      <span>
                        {w('due')} {money(m.value.period.plannedExpenseCents)}
                      </span>
                      <span>
                        {w('pending')} {money(m.value.period.receivable.totalCents)}
                      </span>
                    </button>
                  )}
                </div>
              </>
            )}
            {slots.primary?.()}
          </section>
          <section className="et-side-col">
            {props.view !== 'finances' ? (
              <HomeDisclosure
                data-today={props.view === 'dashboard' ? 'timeline' : undefined}
                fixed={props.view !== 'dashboard'}
                expanded={unref(layout).expanded('timeline')}
                onToggle={() => unref(layout).toggle('timeline')}
                title={
                  props.view === 'dashboard'
                    ? w('timeline')
                    : dateText(m.value.date, { month: 'long', day: 'numeric', weekday: 'short' })
                }
                className="et-timeline"
                slots={{
                  action: () => (
                    <button type="button" onClick={() => act('diary')} className="et-link">
                      <Glyph name="diary" size={18} />
                      {w('diary')}
                    </button>
                  ),
                  summary: () =>
                    nextShift.value ? (
                      <>
                        {w(nextShift.value.label)} · {nextShift.value.shift.startTime} –{' '}
                        {nextShift.value.shift.endTime}
                      </>
                    ) : (
                      <>{t('home.records', { count: m.value.events.length })}</>
                    ),
                }}
              >
                {Boolean(!m.value.events.length && !m.value.journal && !m.value.featured) && (
                  <div className="et-empty">
                    <Glyph
                      name={
                        {
                          classic: 'calendar',
                          passport: 'pin',
                          minimal: 'income',
                          adventure: 'journey',
                          rpg: 'goal',
                        }[props.variant]
                      }
                      size={30}
                    />
                    <b>
                      {props.view === 'dashboard' && m.value.date === m.value.today
                        ? t('home.empty')
                        : w('emptyDay')}
                    </b>
                    <span>{w('first')}</span>
                    <div className="et-actions">
                      <button onClick={() => act('shift')} className="et-primary">
                        {w('shift')}
                      </button>
                      <button onClick={() => act('expense')} className="et-secondary">
                        {w('expense')}
                      </button>
                    </div>
                  </div>
                )}
                <div id={unref(rowsId)}>
                  {each(rows.value, (row) => (
                    <div key={row.key} className={cx('et-event', { 'is-done': row.done })}>
                      <time>{row.time || '—'}</time>
                      <i className="et-dot" />
                      {row.shift ? (
                        <button onClick={() => act('shift', row.shift)} className="et-event-action">
                          <span className="et-token">
                            <Glyph name={row.icon} size={20} />
                          </span>
                          <span className="et-event-body">
                            <b>
                              {w(row.label)}
                              {Boolean(row.shift.jobName) && <>· {row.shift.jobName}</>}
                            </b>
                            <small>
                              {row.shift.startTime} – {row.shift.endTime} ·{' '}
                              {row.confirmed ? w('verifiedShift') : w('awaitHours')}
                            </small>
                          </span>
                          <Glyph name={row.confirmed ? 'check' : 'right'} size={18} />
                        </button>
                      ) : (
                        <button onClick={() => act('item', row.item)} className="et-event-action">
                          <span className="et-token">
                            <Glyph name={row.icon} size={20} />
                          </span>
                          <span className="et-event-body">
                            <b>{title(row.item)}</b>
                            {!row.done && (
                              <small>{w(row.item.kind === 'EXPENSE' ? 'due' : 'pending')}</small>
                            )}
                          </span>
                          <strong className={cx({ 'et-out': row.item.kind === 'EXPENSE' })}>
                            {formatItem(row.item)}
                          </strong>
                        </button>
                      )}
                      {Boolean(row.shift && row.done && !row.confirmed) && (
                        <button
                          onClick={() => act('confirm', row.shift)}
                          className="et-confirm et-secondary"
                        >
                          {w('confirmHours')} <Glyph name="check" size={17} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {Boolean(m.value.journal || m.value.featured) && (
                  <button onClick={() => act('diary')} className="et-memory">
                    {m.value.featured && !m.value.hidden ? (
                      <span className="et-photo">
                        <img src={m.value.featured.thumbnailUrl} alt="" />
                      </span>
                    ) : (
                      <Glyph name="journey" size={26} />
                    )}
                    <span>
                      {Boolean(m.value.journal?.mood) && (
                        <small>{t('today.moods.' + m.value.journal.mood)}</small>
                      )}
                      <b>{(!m.value.hidden && m.value.journal?.excerpt) || w('memory')}</b>
                    </span>
                    <Glyph name="right" size={17} />
                  </button>
                )}
                {Boolean(
                  props.view === 'dashboard' &&
                  m.value.upcoming &&
                  !m.value.events.some((row) => row.shift?.id === m.value.upcoming.id),
                ) && (
                  <button onClick={() => act('shift', m.value.upcoming)} className="et-row">
                    <span>
                      <Glyph name="clock" />
                      {w('nextShift')}
                    </span>
                    <b>
                      {dateText(m.value.upcoming.workDate)} · {m.value.upcoming.startTime}
                    </b>
                  </button>
                )}
              </HomeDisclosure>
            ) : (
              <>
                <section className="et-section">
                  <div className="et-section-head">
                    <h2>{w('recent')}</h2>
                    <button onClick={() => act('ledger')}>
                      {w('details')} <Glyph name="right" size={16} />
                    </button>
                  </div>
                  {!m.value.period.items.length && <p className="et-note">{w('noMoney')}</p>}
                  {each(m.value.period.items.slice(0, 6), (item) => (
                    <button
                      key={item.key}
                      onClick={() => act('item', item)}
                      className="et-row et-transaction"
                    >
                      <span className="et-token">
                        <Glyph
                          name={
                            item.category === 'COFFEE'
                              ? 'coffee'
                              : item.kind === 'INCOME'
                                ? 'income'
                                : 'expense'
                          }
                          size={20}
                        />
                      </span>
                      <span className="et-event-body">
                        <b>{title(item)}</b>
                        <small>
                          {dateText(item.date)}{' '}
                          {item.basis === 'PLANNED'
                            ? w(item.kind === 'EXPENSE' ? 'due' : 'pending')
                            : ''}
                        </small>
                      </span>
                      <strong className={cx({ 'et-out': item.kind === 'EXPENSE' })}>
                        {formatItem(item)}
                      </strong>
                    </button>
                  ))}
                  <div className="et-actions">
                    <button onClick={() => act('expenses')} className="et-secondary">
                      {w('expense')}
                    </button>
                    <button onClick={() => act('trips')} className="et-secondary">
                      {w('trips')}
                    </button>
                    <button onClick={() => act('income')} className="et-secondary">
                      {w('income')}
                    </button>
                  </div>
                </section>
              </>
            )}
            {props.view === 'dashboard' && (
              <TodayCards
                layout={unref(layout)}
                model={m.value}
                money={money}
                preview={props.preview}
                onAction={act}
              >
                {Boolean(unref(layout).expanded('timeline') && m.value.events.length > 3) && (
                  <button
                    type="button"
                    aria-expanded={allEvents.value}
                    aria-controls={unref(rowsId)}
                    onClick={() => {
                      allEvents.value = !allEvents.value
                    }}
                    className="et-link expand-events"
                  >
                    {allEvents.value
                      ? t('home.less')
                      : t('home.all', { count: m.value.events.length })}{' '}
                    <Glyph
                      name="right"
                      size={16}
                      style={{ transform: allEvents.value ? 'rotate(-90deg)' : 'rotate(90deg)' }}
                    />
                  </button>
                )}
              </TodayCards>
            )}
            {slots.default?.()}
          </section>
        </div>
      </div>
    )
  },
  {
    name: 'LifeBoard',
    props: { model: undefined, view: undefined, variant: undefined, preview: false },
  },
)
