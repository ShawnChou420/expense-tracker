import { useId, useState } from 'react'
import { timelinePreview } from '../../domain/todayLayout.js'
import { expenseCategoryLabel, incomeCategoryLabel } from '../../i18n/labels.js'
import { openCurrent } from '../currentVersion'
import { formatDay, useI18n } from '../i18n'
import type { WorkRecord } from '../ledger'
import { useMoney } from '../money'
import { themeId } from '../preferences'
import { useShared } from '../shared'
import { Disclosure } from './Disclosure'
import { Glyph } from './Glyph'
import type { GlyphName } from './glyphShapes'

type MoneyItem = {
  sourceType: string
  kind: 'INCOME' | 'EXPENSE' | 'FARE' | 'TRANSFER'
  category: string
  title?: string
  audCents: number | null
  detail?: { investmentLoss?: unknown }
}
export type DayEvent = {
  key: string
  time: string
  done: boolean
  icon: GlyphName
} & (
  | { shift: WorkRecord; label: string; confirmed: boolean; item?: undefined }
  | { item: MoneyItem; shift?: undefined }
)
export type Journal = { date: string; mood: string | null; excerpt: string }
export type Photo = { date: string; status: string; thumbnailUrl: string }

type Props = {
  date: string
  today: string
  events: DayEvent[]
  upcoming: WorkRecord | null
  journal?: Journal
  photo?: Photo
  expanded: boolean
  onToggle: () => void
  onConfirm: (shift: WorkRecord) => Promise<void>
}

const EMPTY_ICON: Record<string, GlyphName> = {
  classic: 'calendar',
  passport: 'pin',
  minimal: 'income',
  adventure: 'journey',
  rpg: 'goal',
}
/** 各種收支目前在哪一頁修改 */
const pageOf = (item: MoneyItem) =>
  item.kind === 'FARE' ? 'trips' : item.sourceType === 'EXPENSE' ? 'expenses' : 'finances'

/** 今天的班、收支與回憶。 */
export function Timeline(props: Props) {
  const { date, today, events, upcoming, journal, photo, expanded, onToggle, onConfirm } = props
  const { t, w, locale } = useI18n()
  const { money, hidden } = useMoney()
  const theme = useShared(themeId)
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const list = useId()
  const rows = (all ? events : timelinePreview(events, upcoming)) as DayEvent[]
  const next = events.find((row) => row.shift && !row.done)

  function title(item: MoneyItem) {
    if (item.title) return item.title
    if (item.sourceType === 'SALARY_DEPOSIT') return w('deposits')
    if (item.kind === 'FARE') return w('trips')
    return item.kind === 'INCOME'
      ? incomeCategoryLabel(item.category, w('income'))
      : expenseCategoryLabel(item.category, w('expense'))
  }
  function signed(item: MoneyItem) {
    if (hidden || item.audCents == null) return money(item.audCents)
    const out = item.kind === 'EXPENSE' || item.detail?.investmentLoss
    return (out ? '−' : item.kind === 'TRANSFER' ? '' : '+') + money(item.audCents)
  }
  async function confirm(shift: WorkRecord) {
    if (busy) return
    setBusy(true)
    try {
      await onConfirm(shift)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Disclosure
        name="timeline"
        className="et-timeline"
        title={w('timeline')}
        expanded={expanded}
        onToggle={onToggle}
        summary={
          next?.shift
            ? `${w(next.label)} · ${next.shift.startTime} – ${next.shift.endTime}`
            : t('home.records', { count: events.length })
        }
        action={
          <button type="button" className="et-link" onClick={() => openCurrent('diary')}>
            <Glyph name="diary" size={18} />
            {w('diary')}
          </button>
        }
      >
        {!events.length && !journal && !photo && (
          <div className="et-empty">
            <Glyph name={EMPTY_ICON[theme]} size={30} />
            <b>{date === today ? t('home.empty') : w('emptyDay')}</b>
            <span>{w('first')}</span>
            <div className="et-actions">
              <button type="button" className="et-primary" onClick={() => openCurrent('payroll')}>
                {w('shift')}
              </button>
              <button
                type="button"
                className="et-secondary"
                onClick={() => openCurrent('expenses')}
              >
                {w('expense')}
              </button>
            </div>
          </div>
        )}
        <div id={list}>
          {rows.map((row) => (
            <div key={row.key} className={row.done ? 'et-event is-done' : 'et-event'}>
              <time>{row.time || '—'}</time>
              <i className="et-dot" />
              {row.shift ? (
                <button
                  type="button"
                  className="et-event-action"
                  onClick={() => openCurrent('payroll')}
                >
                  <span className="et-token">
                    <Glyph name={row.icon} size={20} />
                  </span>
                  <span className="et-event-body">
                    <b>
                      {w(row.label)}
                      {row.shift.jobName && ` · ${row.shift.jobName}`}
                    </b>
                    <small>
                      {row.shift.startTime} – {row.shift.endTime} ·{' '}
                      {w(row.confirmed ? 'verifiedShift' : 'awaitHours')}
                    </small>
                  </span>
                  <Glyph name={row.confirmed ? 'check' : 'right'} size={18} />
                </button>
              ) : (
                <button
                  type="button"
                  className="et-event-action"
                  onClick={() => openCurrent(pageOf(row.item))}
                >
                  <span className="et-token">
                    <Glyph name={row.icon} size={20} />
                  </span>
                  <span className="et-event-body">
                    <b>{title(row.item)}</b>
                    {!row.done && (
                      <small>{w(row.item.kind === 'EXPENSE' ? 'due' : 'pending')}</small>
                    )}
                  </span>
                  <strong className={row.item.kind === 'EXPENSE' ? 'et-out' : undefined}>
                    {signed(row.item)}
                  </strong>
                </button>
              )}
              {row.shift && row.done && !row.confirmed && (
                <button
                  type="button"
                  className="et-confirm et-secondary"
                  disabled={busy}
                  onClick={() => void confirm(row.shift)}
                >
                  {w('confirmHours')} <Glyph name="check" size={17} />
                </button>
              )}
            </div>
          ))}
        </div>
        {(journal || photo) && (
          <button type="button" className="et-memory" onClick={() => openCurrent('diary')}>
            {photo && !hidden ? (
              <span className="et-photo">
                <img src={photo.thumbnailUrl} alt="" />
              </span>
            ) : (
              <Glyph name="journey" size={26} />
            )}
            <span>
              {journal?.mood && <small>{t('today.moods.' + journal.mood)}</small>}
              <b>{(!hidden && journal?.excerpt) || w('memory')}</b>
            </span>
            <Glyph name="right" size={17} />
          </button>
        )}
        {upcoming && !events.some((row) => row.shift?.id === upcoming.id) && (
          <button type="button" className="et-row" onClick={() => openCurrent('payroll')}>
            <span>
              <Glyph name="clock" />
              {w('nextShift')}
            </span>
            <b>
              {formatDay(upcoming.workDate, locale, { month: 'short', day: 'numeric' })} ·{' '}
              {upcoming.startTime}
            </b>
          </button>
        )}
      </Disclosure>
      {expanded && events.length > 3 && (
        <button
          type="button"
          className="et-link next-more"
          aria-expanded={all}
          aria-controls={list}
          onClick={() => setAll(!all)}
        >
          {all ? t('home.less') : t('home.all', { count: events.length })}
        </button>
      )}
    </>
  )
}
