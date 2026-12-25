import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { cx, tracked } from '../lib/component.js'
import { uiText } from './locale.js'

const ROW = 44
const VISIBLE = 6

/** 滾輪的一欄：可滑動、點選，或用上下鍵 */
function Column({ options, value, onChange, label }) {
  const list = useRef(null)
  const settle = useRef(0)
  const index = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  )
  // 外部改了值，捲到該列；使用者正在滑動時不打斷
  useLayoutEffect(() => {
    if (list.current && Math.round(list.current.scrollTop / ROW) !== index)
      list.current.scrollTop = index * ROW
  }, [index, options.length])
  useEffect(() => () => clearTimeout(settle.current), [])
  const pick = (next) => {
    const row = options[Math.max(0, Math.min(options.length - 1, next))]
    if (row && row.value !== value) onChange(row.value)
  }
  return (
    <div
      ref={list}
      className="van-picker-column ui-picker-column"
      role="listbox"
      tabIndex={0}
      aria-label={label}
      onScroll={(event) => {
        const { scrollTop } = event.currentTarget
        clearTimeout(settle.current)
        settle.current = setTimeout(() => pick(Math.round(scrollTop / ROW)), 60)
      }}
      onKeyDown={(event) => {
        const change = { ArrowDown: 1, ArrowUp: -1 }[event.key]
        if (!change) return
        event.preventDefault()
        pick(index + change)
      }}
    >
      <ul className="van-picker-column__wrapper">
        {options.map((option, row) => (
          <li
            key={option.value}
            role="option"
            aria-selected={option.value === value}
            className={cx(
              'van-picker-column__item',
              option.value === value && 'van-picker-column__item--selected',
            )}
            style={{ height: ROW }}
            onClick={() => pick(row)}
          >
            <div className="van-ellipsis">{option.text}</div>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** @param {{ modelValue: string[], columns: any[], title?: string, className?: string, onConfirm?: (result: any) => void, onCancel?: () => void, onUpdateModelValue?: (value: string[]) => void }} props */
export const Picker = tracked(function Picker({
  modelValue = [],
  columns,
  title,
  className,
  onConfirm,
  onCancel,
  onUpdateModelValue,
  ...rest
}) {
  const lists = Array.isArray(columns[0]) ? columns : [columns]
  const [draft, setDraft] = useState(modelValue)
  const key = modelValue.join(' ')
  const [seen, setSeen] = useState(key)
  if (seen !== key) {
    setSeen(key)
    setDraft(modelValue)
  }
  const body = useRef(null)
  const values = lists.map((options, i) =>
    options.some((option) => option.value === draft[i]) ? draft[i] : options[0]?.value,
  )
  /** 還在滑動就按確認：以目前停留的列為準 */
  function current() {
    const nodes = [...body.current.querySelectorAll('.ui-picker-column')]
    return lists.map(
      (options, i) =>
        options[Math.min(options.length - 1, Math.round(nodes[i].scrollTop / ROW))]?.value ??
        values[i],
    )
  }
  return (
    <div {...rest} className={cx('van-picker', className)}>
      <div className="van-picker__toolbar">
        <button
          type="button"
          className="van-picker__cancel van-haptics-feedback"
          onClick={() => onCancel?.()}
        >
          {uiText('cancel')}
        </button>
        {title && <div className="van-picker__title van-ellipsis">{title}</div>}
        <button
          type="button"
          className="van-picker__confirm van-haptics-feedback"
          onClick={() => {
            const selectedValues = current()
            onConfirm?.({
              selectedValues,
              selectedOptions: lists.map((options, i) =>
                options.find((option) => option.value === selectedValues[i]),
              ),
            })
          }}
        >
          {uiText('confirm')}
        </button>
      </div>
      <div ref={body} className="van-picker__columns" style={{ height: ROW * VISIBLE }}>
        {lists.map((options, i) => (
          <Column
            key={i}
            options={options}
            value={values[i]}
            label={title}
            onChange={(value) => {
              const next = values.map((item, at) => (at === i ? value : item))
              setDraft(next)
              onUpdateModelValue?.(next)
            }}
          />
        ))}
        <div
          className="van-picker__mask"
          style={{ backgroundSize: `100% ${(ROW * (VISIBLE - 1)) / 2}px` }}
        />
        <div className="van-hairline-unset--top-bottom van-picker__frame" style={{ height: ROW }} />
      </div>
    </div>
  )
})

const range = (count) =>
  Array.from({ length: count }, (_, i) => String(i).padStart(2, '0')).map((value) => ({
    text: value,
    value,
  }))
/** 時、分滾輪；filter(type, options) 可以減少選項 */
export const TimePicker = tracked(function TimePicker({
  filter = (_, options) => options,
  ref,
  ...props
}) {
  useImperativeHandle(ref, () => ({}))
  return <Picker {...props} columns={[filter('hour', range(24)), filter('minute', range(60))]} />
})
