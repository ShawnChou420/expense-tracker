import { getDayNumber } from '../../domain/lifeJourney.js'
import { amountsHidden, toggleAmountsHidden } from '../../services/amountPrivacy.js'
import { useI18n } from '../i18n'
import { journey } from '../preferences'
import { openSheet, type View } from '../router'
import { useShared } from '../shared'
import { Glyph } from './Glyph'

/** 今日、財務、旅程共用的頁首。date：目前查看的日期，用來算抵達第幾天。 */
export function BoardHeader({ view, date }: { view: View; date: string }) {
  const { w } = useI18n()
  const hidden = useShared(amountsHidden)
  const profile = useShared(journey)
  const day = getDayNumber(profile?.arrivalDate, date)
  return (
    <header className="et-top">
      <div className="et-heading">
        <h1>{w(view)}</h1>
        {profile?.currentCity && (
          <span className="et-pin next-pin">
            <Glyph name="pin" size={16} />
            {profile.currentCity}
          </span>
        )}
      </div>
      <div className="et-head-tools">
        {day && (
          <span className="et-day next-day">
            <span>
              DAY <b>{day}</b>
            </span>
          </span>
        )}
        <button
          type="button"
          className="et-square"
          aria-label={w('privacyToggle')}
          aria-pressed={hidden}
          onClick={toggleAmountsHidden}
        >
          <Glyph name={hidden ? 'hidden' : 'eye'} size={21} />
        </button>
        <button
          type="button"
          className="et-square"
          aria-label={w('appearance')}
          onClick={() => openSheet('appearance')}
        >
          <Glyph name="brush" size={21} />
        </button>
      </div>
    </header>
  )
}

export function GuestCard() {
  const { w } = useI18n()
  return (
    <section className="et-section">
      <div className="et-section-head">
        <h2>{w('guest')}</h2>
        <button type="button" onClick={() => openSheet('login')}>
          {w('login')}
        </button>
      </div>
      <p className="et-note">{w('guestHint')}</p>
      <button type="button" className="et-secondary" onClick={() => openSheet('register')}>
        {w('register')}
      </button>
    </section>
  )
}
