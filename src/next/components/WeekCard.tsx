import { useId, useRef, useState, type TouchEvent } from 'react'
import { getDayNumber } from '../../domain/lifeJourney.js'
import { openCurrent } from '../currentVersion'
import { formatDay, useI18n } from '../i18n'
import { useMoney } from '../money'
import { journey, themeId } from '../preferences'
import { useShared } from '../shared'
import { Glyph } from './Glyph'
import { Scene } from './Scene'

export type Week = {
  gross: number | null
  spent: number
  net: number | null
  forecast: number | null
  unconverted: number
}
type Props = {
  date: string
  today: string
  week: Week
  currentWeek: boolean
  onDate: (date: string) => void
  onStep: (days: number) => void
}

/** 本週收支。金額由 domain/lifeDashboard.js 的 weeklyPosition 算好，這裡只顯示。 */
export function WeekCard({ date, today, week, currentWeek, onDate, onStep }: Props) {
  const { w, locale } = useI18n()
  const { money, code } = useMoney()
  const theme = useShared(themeId)
  const profile = useShared(journey)
  const [showNote, setShowNote] = useState(false)
  const note = useId()
  const touch = useRef<{ x: number; y: number } | null>(null)

  function swiped(event: TouchEvent) {
    const from = touch.current
    touch.current = null
    if (!from) return
    const x = event.changedTouches[0].clientX - from.x
    const y = event.changedTouches[0].clientY - from.y
    if (Math.abs(x) > 74 && Math.abs(x) > 2 * Math.abs(y)) onStep(x > 0 ? -1 : 1)
  }

  return (
    <section
      className="et-overview"
      onTouchStart={(event) => {
        touch.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }
      }}
      onTouchEnd={swiped}
    >
      <Scene
        variant={theme}
        day={getDayNumber(profile?.arrivalDate, date)}
        city={profile?.currentCity.split(',')[0]}
      />
      <div className="et-date-line">
        <button
          type="button"
          className="et-square"
          aria-label={w('prev')}
          onClick={() => onStep(-1)}
        >
          <Glyph name="left" size={18} />
        </button>
        <label className="et-date-label">
          <Glyph name="calendar" size={16} />
          {formatDay(date, locale, { weekday: 'short', month: 'short', day: 'numeric' })}
          <input
            type="date"
            value={date}
            min="1900-01-01"
            max="9998-12-31"
            aria-label={w('pickDate')}
            onChange={(event) => onDate(event.target.value)}
          />
        </label>
        <button
          type="button"
          className="et-square"
          aria-label={w('next')}
          onClick={() => onStep(1)}
        >
          <Glyph name="right" size={18} />
        </button>
      </div>
      {date !== today && (
        <button type="button" className="et-return" onClick={() => onDate(today)}>
          {w('goToday')}
        </button>
      )}
      <div className="et-balance">
        <button
          type="button"
          className="et-basis"
          aria-expanded={showNote}
          aria-controls={note}
          onClick={() => setShowNote(!showNote)}
        >
          {w(currentWeek ? 'net' : 'netOther')}{' '}
          <span className="next-info" aria-hidden="true">
            i
          </span>
        </button>
        <strong className="et-amount" data-testid="weekly-balance">
          {money(week.net)} <small>{code}</small>
        </strong>
        <p id={note} className="et-note" hidden={!showNote}>
          {w('balanceNote')}
        </p>
      </div>
      <div className="et-pair">
        <button type="button" onClick={() => openCurrent('payroll')}>
          <span>
            <i aria-hidden="true">↗</i> {w('gross')}
          </span>
          <strong>{money(week.gross)}</strong>
        </button>
        <button type="button" onClick={() => openCurrent('finances')}>
          <span>
            <i aria-hidden="true">↘</i> {w('spent')}
          </span>
          <strong>{money(week.net == null ? null : week.spent)}</strong>
        </button>
      </div>
      {week.forecast != null && (
        <button type="button" className="et-forecast" onClick={() => openCurrent('payroll')}>
          {w('forecast')} · {money(week.forecast)} <Glyph name="right" size={15} />
        </button>
      )}
      {week.unconverted > 0 && <p className="et-note">{w('unknown')}</p>}
    </section>
  )
}
