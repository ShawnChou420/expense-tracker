import { authToken } from '../../services/authSession.js'
import { Glyph } from '../components/Glyph'
import { BoardHeader, GuestCard } from '../components/BoardHeader'
import { openCurrent } from '../currentVersion'
import { formatDay, useI18n } from '../i18n'
import { themeId, today } from '../preferences'
import { useShared } from '../shared'

/** 財務、旅程：內容還沒搬，先顯示說明與目前版本的入口。 */
export function Board({ view }: { view: 'finances' | 'journey' }) {
  const { w, locale } = useI18n()
  const theme = useShared(themeId)
  const member = Boolean(useShared(authToken))
  const date = useShared(today)
  const dateText = formatDay(
    date,
    locale,
    view === 'journey'
      ? { year: 'numeric', month: 'long' }
      : { month: 'short', day: 'numeric', weekday: 'short' },
  )

  return (
    <div className={`et-board is-${view}`} data-theme={theme}>
      <BoardHeader view={view} date={date} />
      <div className="et-board-columns">
        <section className="et-main-col">
          <section className="et-overview next-overview">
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
            <GuestCard />
          </section>
        )}
      </div>
    </div>
  )
}
