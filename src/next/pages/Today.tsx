import { useMemo, useState } from 'react'
import { getWeekRange, parseLocalDate } from '../../domain/date.js'
import { dayEvents, upcoming, weeklyPosition } from '../../domain/lifeDashboard.js'
import { intervalFor, moveDate } from '../../domain/shiftClock.js'
import { authToken, userSeq } from '../../services/authSession.js'
import { guestVolatile } from '../../services/guestData.js'
import { now as clock } from '../../services/lifePreferences.js'
import { BoardHeader, GuestCard } from '../components/BoardHeader'
import { Tasks } from '../components/Tasks'
import { Timeline, type DayEvent } from '../components/Timeline'
import { WeekCard, type Week } from '../components/WeekCard'
import { openCurrent } from '../currentVersion'
import { useI18n } from '../i18n'
import {
  confirmShift,
  flushRecords,
  ledgerLoaded,
  ledgerSource,
  refreshLedger,
  useLedgerStatus,
  useRates,
  type WorkRecord,
} from '../ledger'
import { useMonthRecords } from '../monthRecords'
import { themeId, timeZone, today as todayRef } from '../preferences'
import { useShared } from '../shared'
import { showToast } from '../toast'
import { useTodayLayout } from '../todayLayout'

export function Today() {
  const { w, t } = useI18n()
  const today = useShared(todayRef)
  const theme = useShared(themeId)
  const loaded = useShared(ledgerLoaded)
  const { failed, pendingSync } = useLedgerStatus()
  const member = Boolean(useShared(authToken))
  const volatile = useShared(guestVolatile)
  // null：跟著今天走，過了午夜會自動換到新的一天
  const [picked, setPicked] = useState<string | null>(null)
  const date = picked ?? today

  function pick(next: string) {
    if (!parseLocalDate(next) || next < '1900-01-01' || next > '9998-12-31') return
    setPicked(next === today ? null : next)
  }
  return (
    <div className="et-board is-dashboard" data-theme={theme}>
      <BoardHeader view="dashboard" date={date} />
      {pendingSync && (
        <div className="et-alert next-notice" role="alert">
          {w('notSynced')}
          <button type="button" className="et-link" onClick={() => void flushRecords()}>
            {w('retry')}
          </button>
        </div>
      )}
      {!member && volatile && (
        <div className="et-alert next-notice" role="alert">
          {w('volatile')}
        </div>
      )}
      {failed ? (
        <div className="et-alert next-notice" role="alert">
          {w('loadFailed')}
          <button type="button" className="et-link" onClick={() => void refreshLedger()}>
            {w('retry')}
          </button>
        </div>
      ) : loaded ? (
        <Content date={date} today={today} onDate={pick} />
      ) : (
        <p className="et-note" role="status">
          {t('common.loading')}
        </p>
      )}
    </div>
  )
}

type ContentProps = { date: string; today: string; onDate: (date: string) => void }

function Content({ date, today, onDate }: ContentProps) {
  const { w, t } = useI18n()
  const source = useShared(ledgerSource)
  const rates = useRates()
  const zone = useShared(timeZone)
  const now = useShared(clock)
  const member = Boolean(useShared(authToken))
  const layout = useTodayLayout(useShared(userSeq))
  const records = useMonthRecords(date.slice(0, 7))
  const week = useMemo(() => weeklyPosition(source, date, rates) as Week, [source, date, rates])
  const events = useMemo(
    () => dayEvents(source, date, zone, now) as DayEvent[],
    [source, date, zone, now],
  )
  const nextShift = useMemo(
    () => upcoming(source.workRecords, zone, now, today) as WorkRecord | null,
    [source, zone, now, today],
  )
  const journal = records.journals.find((row) => row.date === date)

  async function confirm(shift: WorkRecord) {
    // 還沒下班的班不能確認
    const interval = intervalFor(shift, zone)
    if (!interval || interval.end > Date.now()) return
    if (await confirmShift(shift.id)) showToast(w('saved'))
  }

  return (
    <div className="et-board-columns">
      <section className="et-main-col">
        <WeekCard
          date={date}
          today={today}
          week={week}
          currentWeek={getWeekRange(date)?.start === getWeekRange(today)?.start}
          onDate={onDate}
          onStep={(days) => onDate(moveDate(date, days))}
        />
        {records.failed && (
          <div className="et-alert" role="alert">
            {w('loadFailed')}
            <button type="button" className="et-link" onClick={records.refresh}>
              {w('retry')}
            </button>
          </div>
        )}
      </section>
      <section className="et-side-col">
        <Timeline
          key={date}
          date={date}
          today={today}
          events={events}
          upcoming={nextShift}
          journal={journal}
          photo={records.photos.find((row) => row.date === date && row.status === 'ready')}
          expanded={layout.expanded('timeline')}
          onToggle={() => layout.toggle('timeline')}
          onConfirm={confirm}
        />
        {layout.temporary && (
          <p className="et-note" role="status">
            {t('home.temporary')}
          </p>
        )}
        {layout.visible('tasks') && (
          <Tasks
            key={'tasks-' + date}
            date={date}
            today={today}
            mood={journal?.mood}
            expanded={layout.expanded('tasks')}
            onToggle={() => layout.toggle('tasks')}
            onMood={records.refresh}
          />
        )}
        <section className="et-section">
          <p className="et-note">{w('moreToday')}</p>
          <button type="button" className="et-secondary" onClick={() => openCurrent('dashboard')}>
            {w('openCurrent')}
          </button>
        </section>
        {!member && <GuestCard />}
      </section>
    </div>
  )
}
