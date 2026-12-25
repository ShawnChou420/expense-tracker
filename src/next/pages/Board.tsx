import { getDayNumber } from '../../domain/lifeJourney.js'
import { amountsHidden, toggleAmountsHidden } from '../../services/amountPrivacy.js'
import { authToken } from '../../services/authSession.js'
import { Glyph } from '../components/Glyph'
import { Scene } from '../components/Scene'
import { openCurrent } from '../currentVersion'
import { useI18n } from '../i18n'
import { openSheet, type View } from '../router'
import { journey, themeId, today } from '../preferences'
import { useShared } from '../shared'

/** 今日、財務、旅程三個分頁共用的外框。內容在 R2、R3 逐頁搬入。 */
export function Board({ view }: { view: Exclude<View, 'more'> }) {
  const { w, locale } = useI18n()
  const theme = useShared(themeId)
  const hidden = useShared(amountsHidden)
  const member = Boolean(useShared(authToken))
  const date = useShared(today)
  const profile = useShared(journey)
  const city = profile?.currentCity || ''
  const day = getDayNumber(profile?.arrivalDate, date)
  // date 是使用者時區的 YYYY-MM-DD；固定用 UTC 中午格式化，不受裝置時區影響
  const dateText = new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    ...(view === 'journey'
      ? { year: 'numeric', month: 'long' }
      : { month: 'short', day: 'numeric', weekday: 'short' }),
  }).format(new Date(`${date}T12:00:00Z`))

  return (
    <div className={`et-board is-${view}`} data-theme={theme}>
      <header className="et-top">
        <div className="et-heading">
          <h1>{w(view)}</h1>
          {city && (
            <span className="et-pin next-pin">
              <Glyph name="pin" size={16} />
              {city}
            </span>
          )}
        </div>
        <div className="et-head-tools">
          {day && (
            <span className="et-day">
              DAY <b>{day}</b>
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
      <div className="et-board-columns">
        <section className="et-main-col">
          <section className="et-overview next-overview">
            {view === 'dashboard' && <Scene variant={theme} city={city.split(',')[0]} day={day} />}
            <p className="next-date">
              <Glyph name="calendar" size={16} />
              {dateText}
            </p>
            <h2>{w('moving')}</h2>
            <p>{w('movingNote')}</p>
            <button type="button" className="et-secondary" onClick={() => openCurrent(view)}>
              {w('openCurrent')}
            </button>
          </section>
        </section>
        {!member && (
          <section className="et-side-col">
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
          </section>
        )}
      </div>
    </div>
  )
}
