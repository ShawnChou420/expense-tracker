import {
  bind,
  component,
  each,
  lazyComponent,
  onBeforeUnmount,
  onMounted,
} from '../../../lib/component.js'
import { computed, nextTick, ref, watch } from '../../../lib/state.js'
import { Icon, Popup, showConfirmDialog, showToast } from '../../../ui/index.js'
import { todayRepository } from '../../../repositories/todayRepository.js'
import { dashboardSettingsRepository } from '../../../repositories/inMemoryDashboardSettingsRepository.js'
import {
  apiRequest,
  authToken,
  emailVerified,
  refreshIdentity,
} from '../../../services/authSession.js'
import { guestVolatile } from '../../../services/guestData.js'
import { guestItems } from '../../../services/guestTransfer.js'
import {
  today,
  now,
  journey,
  timeZone,
  themeId,
  toolState,
  saveProfile,
} from '../../../services/lifePreferences.js'
import { countUse } from '../../../services/usage.js'
import { amountsHidden, toggleAmountsHidden } from '../../../services/amountPrivacy.js'
import {
  activityIndex,
  periodSummary,
  weeklyPosition,
  dayEvents,
  goalPosition,
  upcoming,
} from '../../../domain/lifeDashboard.js'
import { getMonthRange, getWeekRange, parseLocalDate } from '../../../domain/date.js'
import { moveDate, moveMonth, AUSTRALIAN_ZONES, intervalFor } from '../../../domain/shiftClock.js'
import { formatCentsIn } from '../../../domain/displayCurrency.js'
import { w } from './words.js'
import { LifeBoard } from './LifeBoard.jsx'
import { Glyph } from './Glyph.jsx'
import { MySettings } from './MySettings.jsx'
import { DayLifeCard } from '../../DayLifeCard.jsx'
import { JourneyForm } from '../JourneyForm.jsx'
import { TodayTasks } from './TodayTasks.jsx'

const AutoPayInbox = lazyComponent(() =>
  import('../../autopay/AutoPayInbox.jsx').then((module) => module.AutoPayInbox),
)
const AutoPayPage = lazyComponent(() =>
  import('../../autopay/AutoPayPage.jsx').then((module) => module.AutoPayPage),
)
const EmailPanel = lazyComponent(() =>
  import('../../email/EmailPanel.jsx').then((module) => module.EmailPanel),
)
const DiaryMedia = lazyComponent(() =>
  import('../../media/DiaryMedia.jsx').then((module) => module.DiaryMedia),
)
const MediaAlbum = lazyComponent(() =>
  import('../../media/MediaAlbum.jsx').then((module) => module.MediaAlbum),
)
const ThemePicker = lazyComponent(() =>
  import('./ThemePicker.jsx').then((module) => module.ThemePicker),
)
const ShiftForm = lazyComponent(() => import('./ShiftForm.jsx').then((module) => module.ShiftForm))
const BalanceForm = lazyComponent(() =>
  import('./BalanceForm.jsx').then((module) => module.BalanceForm),
)
const MyTools = lazyComponent(() => import('./MyTools.jsx').then((module) => module.MyTools))
const GuestPreview = lazyComponent(() =>
  import('./GuestPreview.jsx').then((module) => module.GuestPreview),
)

export const LifeHub = component(
  (props, { emit, expose }) => {
    const date = ref(today.value)
    const month = computed(() => date.value.slice(0, 7))
    const unit = ref('week')
    const settings = ref(props.settings || {})
    const activity = computed(() => activityIndex(props.source))
    const goal = computed(() =>
      goalPosition(settings.value.savingGoal, toolState.value.savings, today.value),
    )
    const week = computed(() => weeklyPosition(props.source, date.value, props.rates))
    const remaining = computed(() =>
      settings.value.weeklyBudgetCents == null
        ? null
        : settings.value.weeklyBudgetCents - week.value.spent,
    )
    const monthly = computed(() =>
      periodSummary(props.source, activity.value, getMonthRange(month.value)),
    )
    const period = computed(() =>
      unit.value === 'week'
        ? periodSummary(props.source, activity.value, getWeekRange(date.value))
        : monthly.value,
    )
    const journals = ref([]),
      media = ref([]),
      loadError = ref(false),
      settingsError = ref(false)
    const guestCount = computed(() => (authToken.value ? guestItems().length : 0))
    const board = computed(() => ['dashboard', 'journey', 'finances'].includes(props.view))
    const model = computed(() => ({
      profile: journey.value,
      now: new Date(now.value),
      hasVisa: props.hasVisa,
      hasPayslip: props.hasPayslip,
      refreshTasks: refreshTasks.value,
      date: date.value,
      today: today.value,
      hidden: amountsHidden.value,
      currency: props.currency,
      week: week.value,
      currentWeek: week.value.range.start === getWeekRange(today.value).start,
      unit: unit.value,
      period: period.value,
      month: monthly.value,
      goal: goal.value,
      budget: settings.value.weeklyBudgetCents,
      events: dayEvents(props.source, date.value, timeZone.value, now.value),
      upcoming: upcoming(props.source.workRecords, timeZone.value, now.value, today.value),
      journals: journals.value,
      journal: journals.value.find((j) => j.date === date.value),
      media: media.value,
      featured: media.value.find((i) => i.date === date.value && i.status === 'ready'),
    }))
    const money = (value) => (amountsHidden.value ? '••••' : formatCentsIn(value, props.currency))
    let request = 0
    async function loadMonth() {
      const seq = ++request
      loadError.value = false
      const [j, m] = await Promise.allSettled([
        todayRepository.month(month.value),
        authToken.value
          ? apiRequest('/media?month=' + month.value)
          : Promise.resolve({ items: [] }),
      ])
      if (seq !== request) return
      if (j.status === 'fulfilled') journals.value = j.value
      else loadError.value = true
      if (m.status === 'fulfilled') media.value = m.value.items || []
      else if (![404, 503].includes(m.reason?.status)) loadError.value = true
    }
    async function loadSettings() {
      try {
        settings.value = await dashboardSettingsRepository.getSettings()
        settingsError.value = false
      } catch {
        settingsError.value = true
      }
    }
    if (!props.settings) void loadSettings()
    watch(
      () => props.view,
      (_, old) => {
        if (old === 'stats' || old === 'expenses') void loadSettings()
      },
    )
    watch(
      month,
      () => {
        journals.value = []
        media.value = []
        void loadMonth()
      },
      { immediate: true },
    )
    watch(today, (value, old) => {
      if (date.value === old && !sheet.value) date.value = value
    })
    const identity = authToken.value
    function resume() {
      if (document.hidden || !authToken.value || authToken.value !== identity) return
      if (!emailVerified.value) void refreshIdentity().catch(() => {})
      if (board.value && !sheet.value) void loadMonth()
    }
    onMounted(() => document.addEventListener('visibilitychange', resume))
    onBeforeUnmount(() => {
      request++
      document.removeEventListener('visibilitychange', resume)
    })
    const sheet = ref(''),
      busy = ref(false),
      card = ref(null),
      uploads = ref(null),
      zone = ref(timeZone.value),
      editing = ref(null),
      failure = ref(''),
      refreshTasks = ref(0)
    const hiddenIntro = ref(false),
      hiddenEmail = ref(false),
      hiddenTransfer = ref(false)
    const undoRows = ref([])
    const showIntro = computed(
      () =>
        !hiddenIntro.value &&
        !props.source.workRecords.length &&
        !toolState.value.jobs.length &&
        !props.setup.ready,
    )
    const title = computed(() =>
      sheet.value === 'shift' && editing.value ? 'adjust' : sheet.value,
    )
    const popup = ref(null)
    let lastFocus
    const actions = [
      ['expense', 'expense'],
      ['income', 'income'],
      ['shift', 'work'],
      ['diary', 'diary'],
      ['trip', 'pin'],
      ['report', 'goal'],
    ]
    async function confirm(message) {
      try {
        await showConfirmDialog({
          message: w(message),
          confirmButtonText: w('delete'),
          cancelButtonText: w('cancel'),
        })
        return true
      } catch {
        return false
      }
    }
    async function canClose() {
      if (busy.value) return false
      if (sheet.value === 'diary') {
        if (card.value?.dirty && !(await confirm('discard'))) return false
        if (uploads.value && !(await uploads.value.confirmLeave())) return false
      }
      return true
    }
    function hide() {
      const diary = sheet.value === 'diary'
      sheet.value = ''
      busy.value = false
      failure.value = ''
      editing.value = null
      if (diary) {
        refreshTasks.value++
        void loadMonth()
      }
    }
    async function close() {
      if (await canClose()) hide()
    }
    function saved() {
      hide()
      showToast(w('saved'))
    }
    function open(key, payload) {
      if (!sheet.value) lastFocus = document.activeElement
      sheet.value = key
      editing.value = payload || null
      zone.value = timeZone.value
      failure.value = ''
      nextTick(() => {
        if (popup.value?.$el?.scrollTo) popup.value.$el.scrollTo(0, 0)
      })
    }
    function afterClose() {
      if (!sheet.value && lastFocus?.isConnected) lastFocus.focus({ preventScroll: true })
    }
    async function profile(next) {
      busy.value = true
      failure.value = ''
      try {
        await saveProfile(next, zone.value)
        saved()
      } catch {
        failure.value = 'fail'
      } finally {
        busy.value = false
      }
    }
    async function deleteDiary() {
      if (!(await confirm('removeDiary')) || busy.value) return
      busy.value = true
      try {
        await todayRepository.deleteJournal(date.value)
        saved()
      } catch {
        failure.value = 'fail'
      } finally {
        busy.value = false
      }
    }
    async function complete(result) {
      hide()
      showToast(
        w('transferDone') + ' · ' + result.imported + ' / ' + (result.imported + result.skipped),
      )
      hiddenTransfer.value = true
      emit('navigate', 'imported', result)
    }
    async function replace(rows) {
      if (busy.value || identity !== authToken.value) return false
      busy.value = true
      try {
        const ok = await props.replaceRecords(rows)
        if (ok) showToast(w('saved'))
        return ok
      } finally {
        busy.value = false
      }
    }
    async function updateShifts(rows, copied = []) {
      const ok = await replace(rows)
      undoRows.value = copied.map((row) => JSON.stringify(row))
      if (!ok) failure.value = 'notSynced'
      hide()
    }
    async function undo() {
      const matches = new Set(undoRows.value)
      const rows = props.source.workRecords.filter((row) => !matches.has(JSON.stringify(row)))
      if (rows.length !== props.source.workRecords.length) await replace(rows)
      undoRows.value = []
    }
    async function action(key, payload) {
      if (!key || busy.value) return
      countUse('tool', key)
      if (key === 'refresh-month') return loadMonth()
      if (key === 'hide') {
        toggleAmountsHidden()
        return
      }
      if (key === 'period') {
        unit.value = payload
        return
      }
      if (key === 'step') {
        const byMonth =
          props.view === 'journey' || (props.view === 'finances' && unit.value === 'month')
        const next = byMonth
          ? moveMonth(date.value, payload)
          : moveDate(date.value, (props.view === 'finances' ? 7 : 1) * payload)
        return action('date', next)
      }
      if (key === 'date') {
        if (parseLocalDate(payload) && payload >= '1900-01-01' && payload <= '9998-12-31')
          date.value = payload
        return
      }
      if (key === 'confirm') {
        const row = props.source.workRecords.find((r) => r.id === payload?.id)
        if (!row || !(intervalFor(row, timeZone.value)?.end <= now.value)) return
        await replace(
          props.source.workRecords.map((r) => (r === row ? { ...row, confirmed: true } : r)),
        )
        return
      }
      if (key === 'clear' && !(await confirm('clearAsk'))) return
      if (sheet.value === 'diary' && key !== 'diary' && !(await canClose())) return
      if (key === 'email' && !authToken.value) key = 'register'
      if (
        [
          'appearance',
          'add',
          'diary',
          'shift',
          'copy',
          'profile',
          'goals',
          'budget',
          'report',
          'jobs',
          'categories',
          'email',
          'transfer',
        ].includes(key)
      ) {
        open(key, payload)
        return
      }
      if (sheet.value) hide()
      if (key === 'welcome') {
        window.location.assign('/')
        return
      }
      emit('navigate', key, payload, date.value)
    }
    function jumpDiary(day) {
      action('date', day)
      action('diary')
    }
    function settingsSaved(next) {
      settings.value = { ...settings.value, ...next }
      emit('changed')
      saved()
    }
    expose({ action })

    return () => (
      <>
        {Boolean(board.value || props.view === 'more') && (
          <main className="et-page">
            {Boolean(props.pendingSync) && (
              <div role="alert" className="et-inline et-alert">
                {w('notSynced')}
                <button onClick={() => action('retry-sync')} className="et-link">
                  {w('retry')}
                </button>
              </div>
            )}
            {Boolean(!authToken.value && guestVolatile.value) && (
              <div role="alert" className="et-inline et-alert">
                {w('volatile')}
              </div>
            )}
            {props.view === 'more' ? (
              <MySettings
                nickname={props.nickname}
                guestCount={guestCount.value}
                currency={props.currency}
                onAction={action}
              />
            ) : (
              <>
                {props.ledgerFailed ? (
                  <div role="alert" className="et-inline et-alert">
                    {w('loadFailed')}
                    <button onClick={() => action('refresh-ledger')} className="et-link">
                      {w('retry')}
                    </button>
                  </div>
                ) : !props.ready ? (
                  <div role="status" className="et-inline et-alert">
                    {w('loading')}
                  </div>
                ) : (
                  <LifeBoard
                    model={model.value}
                    variant={themeId.value}
                    view={props.view}
                    onAction={action}
                    slots={{
                      priority: () => (
                        <>
                          {Boolean(loadError.value || settingsError.value) && (
                            <div role="alert" className="et-alert">
                              {w('loadFailed')}
                              <button
                                onClick={() => {
                                  loadMonth()
                                  loadSettings()
                                }}
                                className="et-link"
                              >
                                {w('retry')}
                              </button>
                            </div>
                          )}
                          {Boolean(undoRows.value.length) && (
                            <div role="status" className="et-alert">
                              {w('undoCopy')}
                              <button disabled={busy.value} onClick={undo} className="et-link">
                                {w('undo')}
                              </button>
                            </div>
                          )}
                          {props.view === 'dashboard' && (
                            <>
                              {Boolean(
                                authToken.value && !emailVerified.value && !hiddenEmail.value,
                              ) && (
                                <div className="et-alert">
                                  <button onClick={() => action('email')} className="et-link">
                                    <Icon name="envelop-o" /> {w('email')}
                                  </button>
                                  <button onClick={() => action('account')} className="et-link">
                                    {w('account')}
                                  </button>
                                  <button
                                    aria-label={w('later')}
                                    onClick={() => {
                                      hiddenEmail.value = true
                                    }}
                                    className="et-square"
                                  >
                                    <Glyph name="close" size={18} />
                                  </button>
                                </div>
                              )}
                              {Boolean(authToken.value && emailVerified.value) && (
                                <AutoPayInbox
                                  compact
                                  weeklyBudgetRemainingCents={remaining.value}
                                  onOpen={() => action('autopay')}
                                  onChanged={() => emit('changed')}
                                />
                              )}
                              {Boolean(guestCount.value && !hiddenTransfer.value) && (
                                <div className="et-alert">
                                  <button onClick={() => action('transfer')} className="et-link">
                                    {w('transfer')} ({guestCount.value})
                                  </button>
                                  <button
                                    aria-label={w('later')}
                                    onClick={() => {
                                      hiddenTransfer.value = true
                                    }}
                                    className="et-square"
                                  >
                                    <Glyph name="close" size={17} />
                                  </button>
                                </div>
                              )}
                              {Boolean(showIntro.value) && (
                                <section className="et-section">
                                  <div className="et-section-head">
                                    <h2>{w('firstSetup')}</h2>
                                    <button
                                      onClick={() => {
                                        hiddenIntro.value = true
                                      }}
                                    >
                                      {w('later')}
                                    </button>
                                  </div>
                                  <p className="et-note">{w('setupNote')}</p>
                                  {each(['rates', 'work-setup', 'budget', 'autopay'], (step, i) => (
                                    <button
                                      key={step}
                                      onClick={() => action(step)}
                                      className="et-row"
                                    >
                                      <span>
                                        {i + 1}. {w(step)}
                                      </span>
                                      <Glyph
                                        name={
                                          [
                                            props.setup.payReady,
                                            props.setup.scheduleReady,
                                            settings.value.weeklyBudgetCents,
                                            false,
                                          ][i]
                                            ? 'check'
                                            : 'right'
                                        }
                                        size={18}
                                      />
                                    </button>
                                  ))}
                                </section>
                              )}
                            </>
                          )}
                        </>
                      ),
                      primary: () => (
                        <>
                          {props.view === 'journey' && (
                            <section className="et-section">
                              <div className="et-section-head">
                                <h2>{w('review')}</h2>
                                <button onClick={() => action('stats')}>
                                  {w('stats')}
                                  <Glyph name="right" size={17} />
                                </button>
                              </div>
                              <div className="et-summary-strip">
                                <span>
                                  {w('work')}
                                  <b>{monthly.value.shifts}</b>
                                </span>
                                <span>
                                  {w('entries')}
                                  <b>{journals.value.length}</b>
                                </span>
                                <span>
                                  {w('deposits')}
                                  <b>{money(monthly.value.confirmedIncomeCents)}</b>
                                </span>
                                <span>
                                  {w('spent')}
                                  <b>{money(monthly.value.paidExpenseCents)}</b>
                                </span>
                              </div>
                              <button onClick={() => action('payroll')} className="et-row">
                                <span>
                                  <Glyph name="work" />
                                  {w('payroll')}
                                </span>
                                <Glyph name="right" size={18} />
                              </button>
                            </section>
                          )}
                          {props.view === 'finances' && (
                            <section className="et-section">
                              {each(['categories', 'autopay', 'stats'], (link) => (
                                <button key={link} onClick={() => action(link)} className="et-row">
                                  <span>{w(link)}</span>
                                  <Glyph name="right" size={18} />
                                </button>
                              ))}
                            </section>
                          )}
                        </>
                      ),
                    }}
                  >
                    {props.view !== 'finances' && (
                      <>
                        {props.view === 'journey' && (
                          <TodayTasks
                            key={date.value + '-' + refreshTasks.value}
                            date={date.value}
                            today={today.value}
                            mood={model.value.journal?.mood}
                            onOpen={() => action('diary')}
                            onChanged={loadMonth}
                          />
                        )}
                        {props.view === 'journey' && (
                          <section className="et-section">
                            <div className="et-section-head">
                              <h2>{w('photos')}</h2>
                              <button onClick={() => action('diary')}>
                                <Glyph name="picture" size={18} />
                                {w('add')}
                              </button>
                            </div>
                            {authToken.value ? (
                              <MediaAlbum
                                month={month.value}
                                items={media.value}
                                privateMode={amountsHidden.value}
                                onOpenDate={jumpDiary}
                              />
                            ) : (
                              <button onClick={() => action('register')} className="et-row">
                                <span>{w('register')}</span>
                                <Glyph name="right" size={18} />
                              </button>
                            )}
                          </section>
                        )}
                        {!authToken.value && (
                          <section className="et-section">
                            <div className="et-section-head">
                              <h2>{w('guest')}</h2>
                              <button onClick={() => action('login')}>{w('login')}</button>
                            </div>
                            <p className="et-note">{w('guestHint')}</p>
                            <button onClick={() => action('register')} className="et-secondary">
                              {w('register')}
                            </button>
                          </section>
                        )}
                      </>
                    )}
                  </LifeBoard>
                )}
              </>
            )}
          </main>
        )}
        {Boolean(props.view === 'autopay' && authToken.value) && (
          <AutoPayPage
            verified={emailVerified.value}
            weeklyBudgetRemainingCents={remaining.value}
            onNeedsVerification={() => action('email')}
            onChanged={() => emit('changed')}
            onManual={() => action('expense')}
            onBack={() => action('more')}
          />
        )}
        <Popup
          ref={bind(popup)}
          position="bottom"
          teleport="body"
          aria-label={w(title.value)}
          show={!!sheet.value}
          beforeClose={canClose}
          onUpdateShow={(event) => !event && hide()}
          onClosed={afterClose}
          className="et-popup"
        >
          {Boolean(sheet.value) && (
            <div key={sheet.value} data-sheet={sheet.value} className="et-sheet">
              <header className="et-sheet-title">
                <h2>{w(title.value)}</h2>
                <button
                  aria-label={w('close')}
                  disabled={busy.value}
                  onClick={close}
                  className="et-square"
                >
                  <Glyph name="close" size={20} />
                </button>
              </header>
              {Boolean(failure.value) && (
                <p role="alert" className="et-error">
                  {w(failure.value)}
                </p>
              )}
              {sheet.value === 'add' ? (
                <div className="et-stack">
                  <label>
                    {w('pickDate')}
                    <input
                      type="date"
                      value={date.value}
                      onChange={(event) => action('date', event.target.value)}
                    />
                  </label>
                  <div className="et-pop-grid">
                    {each(actions, ([key, icon]) => (
                      <button key={key} data-add={key} onClick={() => action(key)}>
                        <Glyph name={icon} />
                        {w(key)}
                      </button>
                    ))}
                  </div>
                  <button onClick={() => action('copy')} className="et-row">
                    <span>
                      <Glyph name="copy" />
                      {w('copy')}
                    </span>
                    <Glyph name="right" size={17} />
                  </button>
                  <button onClick={() => action('fill-week')} className="et-row">
                    <span>
                      <Glyph name="calendar" />
                      {w('fill-week')}
                    </span>
                    <Glyph name="right" size={17} />
                  </button>
                </div>
              ) : sheet.value === 'appearance' ? (
                <ThemePicker
                  onSaved={saved}
                  onBusy={(event) => {
                    busy.value = event
                  }}
                  onCancel={close}
                />
              ) : sheet.value === 'profile' ? (
                <div className="et-stack">
                  <label>
                    {w('zone')}
                    <select
                      value={zone.value ?? ''}
                      onChange={(event) => {
                        zone.value = event.target.value
                      }}
                    >
                      {each(AUSTRALIAN_ZONES, (item) => (
                        <option key={item}>{item}</option>
                      ))}
                    </select>
                  </label>
                  <JourneyForm
                    initial={journey.value}
                    saving={busy.value}
                    onCancel={close}
                    onSave={profile}
                  />
                </div>
              ) : sheet.value === 'diary' ? (
                <div className="et-stack">
                  <strong>{date.value}</strong>
                  <DayLifeCard
                    ref={bind(card)}
                    date={date.value}
                    today={today.value}
                    onChanged={loadMonth}
                  />
                  {!authToken.value ? (
                    <button onClick={() => action('register')} className="et-link">
                      {w('guestMedia')}
                    </button>
                  ) : (
                    <DiaryMedia
                      ref={bind(uploads)}
                      date={date.value}
                      privateMode={amountsHidden.value}
                      verified={emailVerified.value}
                      beforeUpload={() => card.value?.save()}
                      onChanged={loadMonth}
                      onNeedsVerification={() => action('email')}
                    />
                  )}
                  {Boolean(
                    model.value.journal || media.value.some((row) => row.date === date.value),
                  ) && (
                    <button onClick={deleteDiary} className="et-link et-error">
                      {w('delete')} · {w('entries')}
                    </button>
                  )}
                </div>
              ) : sheet.value === 'email' ? (
                <EmailPanel onVerified={refreshIdentity} onChanged={refreshIdentity} />
              ) : sheet.value === 'transfer' ? (
                <GuestPreview
                  onDone={complete}
                  onVerify={() => action('email')}
                  onCancel={close}
                  onBusy={(event) => {
                    busy.value = event
                  }}
                />
              ) : ['goals', 'budget', 'report'].includes(sheet.value) ? (
                <BalanceForm
                  kind={sheet.value}
                  settings={settings.value}
                  goal={goal.value}
                  onBusy={(event) => {
                    busy.value = event
                  }}
                  onSaved={settingsSaved}
                  onCancel={close}
                />
              ) : ['jobs', 'categories'].includes(sheet.value) ? (
                <MyTools
                  kind={sheet.value}
                  onBusy={(event) => {
                    busy.value = event
                  }}
                  onCancel={close}
                />
              ) : sheet.value === 'shift' || sheet.value === 'copy' ? (
                <ShiftForm
                  copying={sheet.value === 'copy'}
                  date={date.value}
                  row={editing.value}
                  rows={props.source.workRecords}
                  build={props.buildShift}
                  baseRate={props.baseRate}
                  busy={busy.value}
                  planned={props.plannedShift(date.value)}
                  onSave={updateShifts}
                  onCancel={close}
                  onAction={action}
                />
              ) : null}
            </div>
          )}
        </Popup>
      </>
    )
  },
  {
    name: 'LifeHub',
    props: {
      view: undefined,
      source: undefined,
      rates: undefined,
      currency: undefined,
      baseRate: undefined,
      setup: undefined,
      settings: undefined,
      nickname: undefined,
      buildShift: undefined,
      replaceRecords: undefined,
      plannedShift: undefined,
      ready: false,
      ledgerFailed: false,
      hasVisa: false,
      hasPayslip: false,
      pendingSync: false,
    },
  },
)
