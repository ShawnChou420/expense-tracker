import { useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { cx, tracked } from '../lib/component.js'
import { currentLocale } from '../i18n/index.js'
import { Button, Icon, Popup } from './core.jsx'
import { showToast } from './feedback.jsx'
import { uiText } from './locale.js'

const dayOf = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate())
const compare = (a, b) => Math.sign(dayOf(a).getTime() - dayOf(b).getTime())
const addMonths = (date, count) => {
  const last = new Date(date.getFullYear(), date.getMonth() + count + 1, 0).getDate()
  return new Date(date.getFullYear(), date.getMonth() + count, Math.min(date.getDate(), last))
}
const monthIndex = (date) => date.getFullYear() * 12 + date.getMonth()
const monthTitle = (date) =>
  /^(zh|ja)/.test(currentLocale())
    ? `${date.getFullYear()}年${date.getMonth() + 1}月`
    : `${date.getFullYear()}/${date.getMonth() + 1}`
const weekdays = () => {
  const format = new Intl.DateTimeFormat(currentLocale(), {
    weekday: currentLocale() === 'en-AU' ? 'short' : 'narrow',
  })
  // 2026-11-01 是週日
  return Array.from({ length: 7 }, (_, i) => format.format(new Date(2026, 10, 1 + i)))
}

/**
 * 月曆。type='single' 選一天、'range' 選起訖；poppable=false 時直接顯示在頁面上。
 * switchMode='none' 把 minDate 到 maxDate 的月份排成一串往下捲（適合跨月選起訖），其他模式一次看一個月。
 * formatter 可以改每一格的 topInfo、bottomInfo、className。
 */
export const Calendar = tracked(function Calendar(props) {
  const {
    type = 'single',
    poppable = true,
    show,
    title,
    subtitle,
    minDate,
    maxDate,
    defaultDate,
    formatter,
    ref,
  } = props
  const {
    showConfirm = true,
    confirmText,
    confirmDisabledText,
    allowSameDay,
    maxRange,
    rangePrompt,
  } = props
  const { switchMode = 'none', onSelect, onConfirm, onPanelChange, onUpdateShow } = props
  const marks = Object.fromEntries(Object.entries(props).filter(([key]) => key.startsWith('data-')))
  const start = defaultDate ?? (type === 'range' ? [] : new Date())
  const [picked, setPicked] = useState(start)
  const [panel, setPanel] = useState(() => (Array.isArray(start) ? start[0] : start) ?? new Date())
  const [seen, setSeen] = useState(show)
  if (seen !== show) {
    setSeen(show)
    if (show) {
      setPicked(start)
      setPanel((Array.isArray(start) ? start[0] : start) ?? new Date())
    }
  }
  useImperativeHandle(ref, () => ({
    reset(date = start) {
      setPicked(date)
      setPanel((Array.isArray(date) ? date[0] : date) ?? new Date())
    },
  }))
  const names = weekdays()
  const scrolls = switchMode === 'none'
  const first = scrolls ? monthIndex(minDate ?? new Date()) : monthIndex(panel)
  const last = scrolls ? monthIndex(maxDate ?? addMonths(new Date(), 6)) : first
  const months = Array.from(
    { length: Math.max(1, last - first + 1) },
    (_, i) => new Date(Math.floor((first + i) / 12), (first + i) % 12, 1),
  )
  const body = useRef(null)
  const visible = !poppable || show
  // 打開時捲到已選日期（或今天）的月份；之後由使用者自己捲
  useLayoutEffect(() => {
    if (!scrolls || !visible) return
    const node = body.current
    const target = node?.children[monthIndex(panel) - first]
    if (target) node.scrollTop = target.offsetTop - node.offsetTop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrolls, visible])
  function onScroll(event) {
    const node = event.currentTarget
    const top = node.scrollTop + node.offsetTop + 1
    const index = [...node.children].findLastIndex((item) => item.offsetTop <= top)
    const next = months[Math.max(0, index)]
    if (monthIndex(next) !== monthIndex(panel)) setPanel(next)
  }

  const [from, to] = Array.isArray(picked) ? picked : []

  function kind(date) {
    if ((minDate && compare(date, minDate) < 0) || (maxDate && compare(date, maxDate) > 0))
      return 'disabled'
    if (type !== 'range') return picked && compare(date, picked) === 0 ? 'selected' : ''
    if (!from) return ''
    if (compare(date, from) === 0) return to && compare(from, to) === 0 ? 'start-end' : 'start'
    if (to && compare(date, to) === 0) return 'end'
    return to && compare(date, from) > 0 && compare(date, to) < 0 ? 'middle' : ''
  }
  const note = (state) =>
    type === 'range'
      ? {
          start: uiText('start'),
          end: uiText('end'),
          'start-end': `${uiText('start')}/${uiText('end')}`,
        }[state]
      : undefined

  function choose(date) {
    if (type !== 'range') {
      setPicked(date)
      onSelect?.(date)
      if (!showConfirm) onConfirm?.(date)
      return
    }
    let next = [date]
    if (from && !to) {
      const order = compare(date, from)
      if (order > 0 || (order === 0 && allowSameDay)) next = [from, date]
      else if (order === 0) return
      if (
        next[1] &&
        maxRange &&
        Math.round((dayOf(date) - dayOf(from)) / 86400000) + 1 > Number(maxRange)
      ) {
        showToast(rangePrompt)
        next = [
          from,
          new Date(from.getFullYear(), from.getMonth(), from.getDate() + Number(maxRange) - 1),
        ]
      }
    }
    setPicked(next)
    onSelect?.(next)
  }
  function turn(count) {
    const next = addMonths(panel, count)
    setPanel(next)
    onPanelChange?.({ date: next })
  }
  const arrow = (count, icon, label) => {
    const target = monthIndex(panel) + count
    const disabled = Boolean(
      (count < 0 && minDate && target < monthIndex(minDate)) ||
      (count > 0 && maxDate && target > monthIndex(maxDate)),
    )
    return (
      <button
        type="button"
        className={cx(
          'van-calendar__header-action ui-calendar-action',
          disabled && 'van-calendar__header-action--disabled',
        )}
        aria-label={uiText(label)}
        disabled={disabled}
        onClick={() => turn(count)}
      >
        <Icon name={icon} className="van-haptics-feedback" />
      </button>
    )
  }
  const ready = type === 'range' ? Boolean(from && to) : Boolean(picked)
  const monthBlock = (/** @type {Date} */ month, /** @type {number} */ index) => {
    const offset = month.getDay()
    const total = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
    const cells = Array.from({ length: total }, (_, i) => {
      const date = new Date(month.getFullYear(), month.getMonth(), i + 1)
      const state = kind(date)
      const plain = { date, type: state, text: i + 1, bottomInfo: note(state) }
      return formatter ? formatter(plain) : plain
    })
    return (
      <div key={monthIndex(month)} className="van-calendar__month">
        {scrolls && index > 0 && (
          <div className="van-calendar__month-title">{monthTitle(month)}</div>
        )}
        <div role="group" aria-label={monthTitle(month)} className="van-calendar__days">
          <div className="van-calendar__month-mark" aria-hidden="true">
            {month.getMonth() + 1}
          </div>
          {cells.map((cell, i) => {
            const inner = (
              <>
                {cell.topInfo && <div className="van-calendar__top-info">{cell.topInfo}</div>}
                {cell.text}
                {cell.bottomInfo && (
                  <div className="van-calendar__bottom-info">{cell.bottomInfo}</div>
                )}
              </>
            )
            const disabled = cell.type === 'disabled'
            const pick = () => !disabled && choose(cell.date)
            return (
              <div
                key={i}
                role="button"
                tabIndex={disabled ? undefined : 0}
                aria-pressed={['selected', 'start', 'end', 'start-end', 'middle'].includes(
                  cell.type,
                )}
                aria-disabled={disabled || undefined}
                className={cx(
                  'van-calendar__day',
                  cell.type && `van-calendar__day--${cell.type}`,
                  cell.className,
                )}
                style={{
                  height: 64,
                  marginBottom: offset + i + 1 > 28 ? 0 : undefined,
                  marginLeft: i === 0 ? `${(100 * offset) / 7}%` : undefined,
                }}
                onClick={pick}
                onKeyDown={(event) => {
                  if (!['Enter', ' '].includes(event.key)) return
                  event.preventDefault()
                  pick()
                }}
              >
                {cell.type === 'selected' ? (
                  <div className="van-calendar__selected-day" style={{ width: 64, height: 64 }}>
                    {inner}
                  </div>
                ) : (
                  inner
                )}
              </div>
            )
          })}
        </div>
      </div>
    )
  }
  const calendar = (
    <div {...(poppable ? {} : marks)} className="van-calendar">
      <div className="van-calendar__header">
        {(title !== undefined || poppable) && (
          <div className="van-calendar__header-title">{title || uiText('calendar')}</div>
        )}
        {!poppable && title === undefined && (
          <div className="van-calendar__header-title">{uiText('calendar')}</div>
        )}
        {scrolls ? (
          <div className="van-calendar__header-subtitle">{monthTitle(panel)}</div>
        ) : (
          <div className="van-calendar__header-subtitle van-calendar__header-subtitle--with-switch">
            {switchMode !== 'month' && arrow(-12, 'arrow-double-left', 'prevYear')}
            {arrow(-1, 'arrow-left', 'prevMonth')}
            <div className="van-calendar__header-subtitle-text" aria-live="polite">
              {monthTitle(panel)}
            </div>
            {arrow(1, 'arrow', 'nextMonth')}
            {switchMode !== 'month' && arrow(12, 'arrow-double-right', 'nextYear')}
          </div>
        )}
        {typeof subtitle === 'string' && <div className="ui-calendar-note">{subtitle}</div>}
        <div className="van-calendar__weekdays" aria-hidden="true">
          {names.map((name, i) => (
            <span key={i} className="van-calendar__weekday">
              {name}
            </span>
          ))}
        </div>
      </div>
      <div ref={body} className="van-calendar__body" onScroll={scrolls ? onScroll : undefined}>
        {months.map(monthBlock)}
      </div>
      <div className="van-calendar__footer van-safe-area-bottom">
        {showConfirm && (
          <Button
            round
            block
            type="primary"
            className="van-calendar__confirm"
            disabled={!ready}
            onClick={() => onConfirm?.(picked)}
          >
            {(ready ? confirmText : confirmDisabledText) || uiText('confirm')}
          </Button>
        )}
      </div>
    </div>
  )
  if (!poppable) return calendar
  return (
    <Popup
      {...marks}
      teleport={props.teleport}
      show={show}
      position="bottom"
      round
      closeable
      className="van-calendar__popup ui-calendar-popup"
      onUpdateShow={onUpdateShow}
    >
      {calendar}
    </Popup>
  )
})
