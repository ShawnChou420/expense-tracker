import {
  Children,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { cx, tracked } from '../lib/component.js'
import { trackOverlay } from '../services/backNavigation.js'
import { uiText } from './locale.js'

/** 'button', { round: true } → van-button van-button--round */
export function bem(name, ...mods) {
  const base = 'van-' + name
  return cx(
    base,
    ...mods.flatMap((mod) => cx(mod)?.split(' ') ?? []).map((mod) => `${base}--${mod}`),
  )
}
export const unit = (value) =>
  value === undefined || value === null || value === ''
    ? undefined
    : /^\d+(\.\d+)?$/.test(String(value))
      ? value + 'px'
      : value
const isset = (value) => value !== undefined && value !== null
/** 元件可以傳 slots={{ title: () => … }}，或直接傳同名屬性 */
const slot = (props, name) => props.slots?.[name]?.()

/** 自訂的按鈕、勾選也能用鍵盤的 Enter 與空白鍵 */
const pressKeys = (run) => (event) => {
  if (event.target !== event.currentTarget || !['Enter', ' '].includes(event.key)) return
  event.preventDefault()
  run(event)
}
const passAttributes = (props) =>
  Object.fromEntries(
    Object.entries(props).filter(([key]) => /^(data-|aria-|id$|title$|role$)/.test(key)),
  )

/** data-* 放在元件最外層；樣式的範圍標記（scripts/scopedCss.mjs）也靠它傳進來 */
const dataAttributes = (props) =>
  Object.fromEntries(Object.entries(props).filter(([key]) => key.startsWith('data-')))
const reducedMotion = () =>
  Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
const scopeMarks = (props) =>
  Object.fromEntries(Object.entries(props).filter(([key]) => key.startsWith('data-s-')))

export function Icon({ name, size, color, className, style, ...rest }) {
  return (
    <i
      {...rest}
      className={cx('van-badge__wrapper van-icon', name && `van-icon-${name}`, className)}
      style={{ color, fontSize: unit(size), ...style }}
    />
  )
}

export function Loading({
  size,
  color,
  vertical,
  type = 'circular',
  className,
  children,
  ...rest
}) {
  return (
    <div
      {...passAttributes(rest)}
      className={cx(bem('loading', type, { vertical }), className)}
      aria-live="polite"
      aria-busy="true"
    >
      <span
        className={`van-loading__spinner van-loading__spinner--${type}`}
        style={{ color, width: unit(size), height: unit(size) }}
      >
        <svg className="van-loading__circular" viewBox="25 25 50 50">
          <circle cx="50" cy="50" r="20" fill="none" />
        </svg>
      </span>
      {children && <span className="van-loading__text">{children}</span>}
    </div>
  )
}

export function Button(props) {
  const {
    type = 'default',
    size = 'normal',
    plain,
    round,
    block,
    square,
    hairline,
    disabled,
    loading,
    loadingText,
  } = props
  const { icon, nativeType = 'button', className, style, onClick, children, text, ref } = props
  const content = children ?? text
  return (
    <button
      {...passAttributes(props)}
      ref={ref}
      type={nativeType}
      disabled={disabled}
      className={cx(
        bem('button', type, size, { plain, round, block, square, hairline, disabled, loading }),
        className,
      )}
      style={style}
      onClick={(event) => {
        if (loading) event.preventDefault()
        else onClick?.(event)
      }}
    >
      <div className="van-button__content">
        {loading ? (
          <Loading size="20px" className="van-button__loading" />
        ) : (
          icon && <Icon name={icon} className="van-button__icon" />
        )}
        {(loading ? loadingText : isset(content) && content !== '') && (
          <span className="van-button__text">{loading ? loadingText : content}</span>
        )}
      </div>
    </button>
  )
}

export function Tag({ type = 'default', plain, round, size, className, children, ...rest }) {
  return (
    <span
      {...passAttributes(rest)}
      className={cx(bem('tag', type, size, { plain, round }), className)}
    >
      {children}
    </span>
  )
}

export function CellGroup({ inset, border = true, title, className, style, children, ...rest }) {
  const group = (
    <div
      {...passAttributes(rest)}
      className={cx(
        bem('cell-group', { inset }),
        border && !inset && 'van-hairline--top-bottom',
        className,
      )}
      style={style}
    >
      {children}
    </div>
  )
  if (!title) return group
  return (
    <>
      <div className={cx('van-cell-group__title', inset && 'van-cell-group__title--inset')}>
        {title}
      </div>
      {group}
    </>
  )
}

export const Cell = tracked(function Cell(props) {
  const {
    title,
    value,
    label,
    icon,
    isLink,
    center,
    border = true,
    required,
    size,
    clickable = isLink,
  } = props
  const {
    className,
    style,
    titleClass,
    titleStyle,
    valueClass,
    labelClass,
    onClick,
    children,
    role,
  } = props
  const titleNode = slot(props, 'title') ?? (isset(title) ? <span>{title}</span> : null)
  const labelNode = slot(props, 'label') ?? label
  const valueNode = slot(props, 'value') ?? children ?? (isset(value) ? <span>{value}</span> : null)
  return (
    <div
      {...passAttributes(props)}
      className={cx(
        bem('cell', size, { center, required, clickable, borderless: !border }),
        className,
      )}
      style={style}
      role={role ?? (clickable ? 'button' : undefined)}
      tabIndex={clickable ? 0 : undefined}
      onClick={onClick}
      onKeyDown={clickable && onClick ? pressKeys(onClick) : undefined}
    >
      {slot(props, 'icon') ?? (icon && <Icon name={icon} className="van-cell__left-icon" />)}
      {titleNode && (
        <div className={cx('van-cell__title', titleClass)} style={titleStyle}>
          {titleNode}
          {isset(labelNode) && labelNode !== '' && (
            <div className={cx('van-cell__label', labelClass)}>{labelNode}</div>
          )}
        </div>
      )}
      {valueNode && <div className={cx('van-cell__value', valueClass)}>{valueNode}</div>}
      {slot(props, 'right-icon') ??
        (isLink && <Icon name="arrow" className="van-cell__right-icon" />)}
      {slot(props, 'extra')}
    </div>
  )
})

const INPUT_TYPES = { digit: ['tel', 'numeric'], number: ['text', 'decimal'], search: ['search'] }
/** number：只留數字與一個小數點；digit：只留數字 */
function cleanNumber(text, type) {
  if (type === 'digit') return text.replace(/^[^\d-]|(?!^)[^\d]/g, '')
  if (type !== 'number') return text
  const [first, ...rest] = text.replace(/(?!^)-|[^\d.-]/g, '').split('.')
  return rest.length ? `${first}.${rest.join('')}` : first
}

export const Field = tracked(function Field(props) {
  const {
    modelValue = '',
    onUpdateModelValue,
    type = 'text',
    label,
    placeholder,
    inputAlign,
    labelAlign,
    labelWidth,
  } = props
  const {
    required,
    clearable,
    disabled,
    readonly,
    maxlength,
    rows,
    autosize,
    error,
    errorMessage,
    showWordLimit,
  } = props
  const {
    rightIcon,
    leftIcon,
    inputmode,
    enterkeyhint,
    autocomplete,
    autoFocus,
    border,
    center,
    isLink,
    className,
    style,
    ref,
  } = props
  const id = useId()
  const input = useRef(null)
  const [focused, setFocused] = useState(false)
  const value = String(modelValue ?? '')
  useImperativeHandle(ref, () => ({
    focus: () => input.current?.focus(),
    blur: () => input.current?.blur(),
    get $el() {
      return input.current?.closest('.van-field')
    },
  }))
  useLayoutEffect(() => {
    const node = input.current
    if (type !== 'textarea' || !autosize || !node) return
    node.style.height = 'auto'
    let height = node.scrollHeight
    if (typeof autosize === 'object') {
      if (autosize.maxHeight) height = Math.min(height, autosize.maxHeight)
      if (autosize.minHeight) height = Math.max(height, autosize.minHeight)
    }
    if (height) node.style.height = height + 'px'
  }, [value, type, autosize])

  const custom = props.slots?.input
  const failed = error || Boolean(errorMessage)
  const labelNode =
    slot(props, 'label') ??
    (label && (
      <label id={`${id}-label`} htmlFor={custom ? undefined : (props.id ?? `${id}-input`)}>
        {label}
      </label>
    ))
  const [htmlType, mode] = INPUT_TYPES[type] ?? [type]
  const Control = type === 'textarea' ? 'textarea' : 'input'
  const extra = Object.fromEntries(
    Object.entries(props).filter(([key]) =>
      /^(aria-|min$|max$|step$|name$|autocapitalize$|spellcheck$)/.test(key),
    ),
  )
  const controlClass = cx(
    'van-field__control',
    [
      inputAlign,
      failed && 'error',
      custom && 'custom',
      type === 'textarea' && !autosize && 'min-height',
    ]
      .filter(Boolean)
      .map((mod) => `van-field__control--${mod}`),
  )
  const leftNode = slot(props, 'left-icon') ?? (leftIcon && <Icon name={leftIcon} />)
  const rightNode = slot(props, 'right-icon') ?? (rightIcon && <Icon name={rightIcon} />)
  const button = slot(props, 'button')
  return (
    <Cell
      {...dataAttributes(props)}
      className={cx(
        bem('field', { error: failed, disabled }),
        labelAlign && `van-field--label-${labelAlign}`,
        className,
      )}
      style={style}
      center={center}
      border={border}
      isLink={isLink}
      onClick={props.onClick}
      valueClass="van-field__value"
      titleClass={cx(
        'van-field__label',
        labelAlign && `van-field__label--${labelAlign}`,
        required && 'van-field__label--required',
      )}
      titleStyle={labelWidth ? { width: unit(labelWidth) } : undefined}
      slots={{
        extra: props.slots?.extra,
        icon: leftNode ? () => <div className="van-field__left-icon">{leftNode}</div> : undefined,
        title: labelNode ? () => labelNode : undefined,
        value: () => (
          <>
            <div className="van-field__body">
              {custom ? (
                <div className={controlClass}>{custom()}</div>
              ) : (
                <Control
                  {...extra}
                  ref={input}
                  id={props.id ?? `${id}-input`}
                  className={controlClass}
                  {...(type === 'textarea' ? { rows } : { type: htmlType })}
                  inputMode={inputmode ?? mode}
                  value={value}
                  placeholder={placeholder}
                  disabled={disabled}
                  readOnly={readonly}
                  maxLength={maxlength === undefined ? undefined : Number(maxlength)}
                  autoComplete={autocomplete}
                  autoFocus={autoFocus}
                  enterKeyHint={enterkeyhint}
                  aria-labelledby={label && !extra['aria-label'] ? `${id}-label` : undefined}
                  aria-invalid={failed || undefined}
                  aria-describedby={errorMessage ? `${id}-error` : undefined}
                  onChange={(event) => {
                    let next = cleanNumber(event.target.value, type)
                    // 瀏覽器的 maxLength 擋不住貼上或輸入法以外的寫入；已滿時維持原內容
                    if (maxlength && [...next].length > Number(maxlength))
                      next =
                        [...value].length === Number(maxlength)
                          ? value
                          : [...next].slice(0, Number(maxlength)).join('')
                    if (next !== value) onUpdateModelValue?.(next)
                  }}
                  onFocus={(event) => {
                    setFocused(true)
                    props.onFocus?.(event)
                  }}
                  onBlur={(event) => {
                    setFocused(false)
                    props.onBlur?.(event)
                  }}
                  onKeyPress={(event) => props.onKeypress?.(event)}
                  onKeyDown={props.onKeydown}
                />
              )}
              {clearable && focused && value && !readonly && !disabled && (
                <Icon
                  name="clear"
                  className="van-field__clear"
                  // 在輸入框失去焦點之前先清除
                  onPointerDown={(event) => {
                    event.preventDefault()
                    onUpdateModelValue?.('')
                    props.onClear?.(event)
                  }}
                />
              )}
              {rightNode && (
                <div className="van-field__right-icon" onClick={props.onClickRightIcon}>
                  {rightNode}
                </div>
              )}
              {button && <div className="van-field__button">{button}</div>}
            </div>
            {showWordLimit && maxlength && (
              <div className="van-field__word-limit">
                <span className="van-field__word-num">{[...value].length}</span>/{maxlength}
              </div>
            )}
            {errorMessage && (
              <div id={`${id}-error`} className="van-field__error-message">
                {errorMessage}
              </div>
            )}
          </>
        ),
      }}
    />
  )
})

export function Search({ shape = 'square', className, onSearch, modelValue, ...rest }) {
  return (
    <div {...scopeMarks(rest)} className={cx('van-search', className)}>
      <div className={`van-search__content van-search__content--${shape}`}>
        <Field
          leftIcon="search"
          clearable
          labelAlign="left"
          {...Object.fromEntries(Object.entries(rest).filter(([key]) => !key.startsWith('data-')))}
          type="search"
          modelValue={modelValue}
          border={false}
          className={cx('van-search__field', className)}
          onKeypress={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            onSearch?.(modelValue)
          }}
        />
      </div>
    </div>
  )
}

/** 核取方塊與單選共用 */
function Checker({
  kind,
  checked,
  shape = 'round',
  iconSize,
  disabled,
  direction,
  className,
  children,
  onToggle,
  attrs,
}) {
  const toggle = () => !disabled && onToggle()
  return (
    <div
      {...attrs}
      className={cx(bem(kind, direction, { disabled }), className)}
      role={kind}
      tabIndex={disabled ? undefined : 0}
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      onClick={toggle}
      onKeyDown={pressKeys(toggle)}
    >
      <div
        className={cx(
          `van-${kind}__icon van-${kind}__icon--${shape}`,
          disabled && `van-${kind}__icon--disabled`,
          checked && `van-${kind}__icon--checked`,
        )}
        style={{ fontSize: unit(iconSize) }}
      >
        <Icon name="success" />
      </div>
      {isset(children) && children !== false && (
        <span className={cx(`van-${kind}__label`, disabled && `van-${kind}__label--disabled`)}>
          {children}
        </span>
      )}
    </div>
  )
}

export function Checkbox(props) {
  const group = props.group
  const checked = group ? group.value.includes(props.name) : Boolean(props.modelValue)
  return (
    <Checker
      kind="checkbox"
      checked={checked}
      shape={props.shape}
      iconSize={props.iconSize}
      disabled={props.disabled}
      direction={group?.direction}
      className={props.className}
      attrs={passAttributes(props)}
      onToggle={() => {
        if (group)
          group.change(
            checked
              ? group.value.filter((item) => item !== props.name)
              : [...group.value, props.name],
          )
        else props.onUpdateModelValue?.(!checked)
      }}
    >
      {props.children}
    </Checker>
  )
}
export function Radio(props) {
  const { group } = props
  return (
    <Checker
      kind="radio"
      checked={Object.is(group.value, props.name)}
      shape={props.shape}
      iconSize={props.iconSize}
      disabled={props.disabled}
      direction={group.direction}
      className={props.className}
      attrs={passAttributes(props)}
      onToggle={() => group.change(props.name)}
    >
      {props.children}
    </Checker>
  )
}
/** 群組的選項用函式接收 group：<RadioGroup …>{(group) => <Radio group={group} name="a" />}</RadioGroup> */
function group(kind, role) {
  return tracked(function Group({
    modelValue,
    onUpdateModelValue,
    direction,
    className,
    children,
    ...rest
  }) {
    return (
      <div {...passAttributes(rest)} className={cx(bem(kind, direction), className)} role={role}>
        {children({ value: modelValue, change: onUpdateModelValue, direction })}
      </div>
    )
  })
}
export const RadioGroup = group('radio-group', 'radiogroup')
export const CheckboxGroup = group('checkbox-group', undefined)

export function Switch(props) {
  const { modelValue, onUpdateModelValue, size, disabled, className } = props
  const toggle = (event) => {
    event.stopPropagation()
    if (!disabled) onUpdateModelValue?.(!modelValue)
  }
  return (
    <div
      {...passAttributes(props)}
      className={cx(bem('switch', { on: modelValue, disabled }), className)}
      style={{ fontSize: unit(size) }}
      role="switch"
      tabIndex={disabled ? undefined : 0}
      aria-checked={Boolean(modelValue)}
      onClick={toggle}
      onKeyDown={pressKeys(toggle)}
    >
      <div className="van-switch__node" />
    </div>
  )
}

export function Stepper(props) {
  const {
    modelValue,
    min = 1,
    max = Infinity,
    step = 1,
    theme,
    buttonSize,
    disableInput,
    integer,
    onUpdateModelValue,
    onChange,
  } = props
  const [draft, setDraft] = useState(null)
  const value = Number(modelValue)
  const size = buttonSize ? { width: unit(buttonSize), height: unit(buttonSize) } : undefined
  const clamp = (next) => {
    const limited = Math.min(Number(max), Math.max(Number(min), next))
    return integer ? Math.trunc(limited) : Number(limited.toFixed(10))
  }
  function set(next) {
    setDraft(null)
    if (Number.isNaN(next)) return
    const result = clamp(next)
    if (result === value) return
    onUpdateModelValue?.(result)
    onChange?.(result)
  }
  const button = (name, change, disabled) => (
    <button
      type="button"
      className={cx(
        `van-stepper__${name}`,
        disabled ? `van-stepper__${name}--disabled` : 'van-haptics-feedback',
      )}
      style={size}
      aria-disabled={disabled || undefined}
      aria-label={uiText(name === 'minus' ? 'decrease' : 'increase')}
      onClick={() => !disabled && set(value + change)}
    />
  )
  return (
    <div
      {...passAttributes(props)}
      role="group"
      className={cx(bem('stepper', theme), props.className)}
    >
      {button('minus', -Number(step), value <= Number(min))}
      <input
        type={integer ? 'tel' : 'text'}
        role="spinbutton"
        className="van-stepper__input"
        style={buttonSize ? { height: unit(buttonSize) } : undefined}
        inputMode={integer ? 'numeric' : 'decimal'}
        autoComplete="off"
        value={draft ?? String(modelValue ?? '')}
        readOnly={disableInput}
        aria-label={props['aria-label']}
        aria-valuemin={Number(min)}
        aria-valuemax={Number.isFinite(Number(max)) ? Number(max) : undefined}
        aria-valuenow={value}
        onChange={(event) =>
          setDraft(cleanNumber(event.target.value, integer ? 'digit' : 'number'))
        }
        onBlur={() => draft !== null && set(draft === '' ? Number(min) : Number(draft))}
      />
      {button('plus', Number(step), value >= Number(max))}
    </div>
  )
}

export function Slider({
  modelValue,
  onUpdateModelValue,
  min = 0,
  max = 100,
  step = 1,
  barHeight,
  buttonSize,
  ref,
  ...rest
}) {
  const root = useRef(null)
  const drag = useRef(null)
  useImperativeHandle(ref, () => ({
    get $el() {
      return root.current
    },
  }))
  const low = Number(min)
  const range = Number(max) - low
  const set = (raw) => {
    const limited = Math.max(low, Math.min(Number(max), raw))
    const next = Number(
      (low + Math.round((limited - low) / Number(step)) * Number(step)).toFixed(10),
    )
    if (next !== modelValue) onUpdateModelValue?.(next)
  }
  const at = (event) => {
    const box = root.current.getBoundingClientRect()
    return low + ((event.clientX - box.left) / box.width) * range
  }
  return (
    <div
      {...passAttributes(rest)}
      ref={root}
      className="van-slider"
      style={{ height: unit(barHeight), touchAction: 'pan-y' }}
      onPointerDown={(event) => {
        if (event.button) return
        // 點軌道直接跳到該處；從圓鈕開始則跟著手指移動
        const onHandle = event.target.closest('[role=slider]')
        drag.current = onHandle ? modelValue - at(event) : 0
        if (!onHandle) set(at(event))
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => drag.current !== null && set(at(event) + drag.current)}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      <div
        className="van-slider__bar"
        style={{ width: `${((modelValue - low) * 100) / range}%`, left: 0 }}
      >
        <div
          role="slider"
          className="van-slider__button-wrapper van-slider__button-wrapper--right"
          tabIndex={0}
          aria-valuemin={low}
          aria-valuemax={Number(max)}
          aria-valuenow={modelValue}
          aria-orientation="horizontal"
          onKeyDown={(event) => {
            const change = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key]
            if (!change || event.defaultPrevented) return
            event.preventDefault()
            set(modelValue + change * Number(step))
          }}
        >
          <div
            className="van-slider__button"
            style={{ width: unit(buttonSize), height: unit(buttonSize) }}
          />
        </div>
      </div>
    </div>
  )
}

export function Progress({
  percentage,
  color,
  trackColor,
  strokeWidth,
  showPivot = true,
  ...rest
}) {
  const safe = Math.min(100, Math.max(0, Number(percentage) || 0))
  return (
    <div
      {...passAttributes(rest)}
      className="van-progress"
      style={{ background: trackColor, height: unit(strokeWidth) }}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={safe}
    >
      <span className="van-progress__portion" style={{ width: `${safe}%`, background: color }} />
      {showPivot && (
        <span
          className="van-progress__pivot"
          style={{ left: `${safe}%`, transform: `translate(-${safe}%,-50%)`, background: color }}
        >
          {percentage}%
        </span>
      )}
    </div>
  )
}

export function Circle({ rate = 0, text, size, color, layerColor, strokeWidth = 40, ...rest }) {
  const box = strokeWidth + 1000
  const path = `M ${box / 2} ${box / 2} m 0, -500 a 500, 500 0 1, 1 0, 1000 a 500, 500 0 1, 1 0, -1000`
  const length = (3140 * Math.min(100, Math.max(0, Number(rate)))) / 100
  return (
    <div
      {...passAttributes(rest)}
      className="van-circle"
      style={{ width: unit(size), height: unit(size) }}
    >
      <svg viewBox={`0 0 ${box} ${box}`}>
        <path
          className="van-circle__layer"
          style={{ fill: 'none', stroke: layerColor, strokeWidth }}
          d={path}
        />
        <path
          className="van-circle__hover"
          style={{
            stroke: color,
            strokeWidth: strokeWidth + 1,
            strokeDasharray: `${length}px 3140px`,
            transition: 'stroke-dasharray .3s',
          }}
          stroke={color}
          d={path}
        />
      </svg>
      {text && <div className="van-circle__text">{text}</div>}
    </div>
  )
}

export function Skeleton({ row = 0, title, className, ...rest }) {
  return (
    <div {...passAttributes(rest)} className={cx('van-skeleton van-skeleton--animate', className)}>
      <div className="van-skeleton__content">
        {title !== undefined && title !== false && <h3 className="van-skeleton-title" />}
        {Array.from({ length: Number(row) }, (_, i) => (
          <div
            key={i}
            className="van-skeleton-paragraph"
            style={{ width: i === Number(row) - 1 ? '60%' : '100%' }}
          />
        ))}
      </div>
    </div>
  )
}

/** 一頁的標題與內容，由外層的 <Tabs> 顯示 @type {(props: { name: string, title: string, children?: any }) => null} */
export const Tab = () => null

/** 分頁標籤 */
export function Tabs({ active, onUpdateActive, className, shrink, children, ...rest }) {
  const tabs = Children.toArray(children)
    .filter(isValidElement)
    .map((child) => ({
      name: child.props.name,
      title: child.props.title,
      content: child.props.children,
    }))
  return (
    <div {...passAttributes(rest)} className={cx('van-tabs van-tabs--line', className)}>
      <div className="van-tabs__wrap">
        <div
          role="tablist"
          className={cx('van-tabs__nav van-tabs__nav--line', shrink && 'van-tabs__nav--shrink')}
          aria-orientation="horizontal"
        >
          {tabs.map((tab) => (
            <div
              key={tab.name}
              role="tab"
              className={cx(
                'van-tab van-tab--line',
                shrink && 'van-tab--shrink',
                active === tab.name && 'van-tab--active',
              )}
              tabIndex={active === tab.name ? 0 : -1}
              aria-selected={active === tab.name}
              onClick={() => onUpdateActive(tab.name)}
              onKeyDown={(event) => {
                const change = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
                if (!change) return pressKeys(() => onUpdateActive(tab.name))(event)
                const next = (tabs.indexOf(tab) + change + tabs.length) % tabs.length
                onUpdateActive(tabs[next].name)
                event.currentTarget.parentElement.children[next].focus()
              }}
            >
              <span className="van-tab__text van-tab__text--ellipsis">{tab.title}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="van-tabs__content">
        {tabs.map((tab) => (
          <div
            key={tab.name}
            role="tabpanel"
            className="van-tab__panel"
            hidden={active !== tab.name}
          >
            {tab.content}
          </div>
        ))}
      </div>
    </div>
  )
}

/** 可收合區塊。手風琴模式同時只展開一個。 */
export const Collapse = tracked(function Collapse({
  modelValue,
  onUpdateModelValue,
  accordion,
  className,
  children,
  ...rest
}) {
  const isOpen = (name) => (accordion ? modelValue === name : modelValue.includes(name))
  const toggle = (name) => {
    const open = isOpen(name)
    if (accordion) onUpdateModelValue(open ? '' : name)
    else
      onUpdateModelValue(open ? modelValue.filter((item) => item !== name) : [...modelValue, name])
  }
  return (
    <div
      {...passAttributes(rest)}
      className={cx('van-collapse van-hairline--top-bottom', className)}
    >
      {children({ isOpen, toggle })}
    </div>
  )
})
export const CollapseItem = tracked(function CollapseItem({
  group,
  name,
  title,
  value,
  slots,
  className,
  children,
  ...rest
}) {
  const open = group.isOpen(name)
  const content = useRef(null)
  const [drawn, setDrawn] = useState(open)
  const [height, setHeight] = useState(open ? 'auto' : 0)
  const first = useRef(true)
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    if (open) setDrawn(true)
    const full = content.current?.offsetHeight ?? 0
    setHeight(open ? 0 : full)
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() =>
        setHeight(open ? (content.current?.offsetHeight ?? 0) : 0),
      )
    })
    // 動畫被關閉（減少動態效果）時也要到達最後狀態
    const timer = setTimeout(() => setHeight(open ? 'auto' : 0), 350)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [open])
  return (
    <div {...passAttributes(rest)} className={cx('van-collapse-item', className)}>
      <Cell
        title={title}
        value={value}
        slots={slots}
        isLink
        role="button"
        aria-expanded={open}
        className={cx('van-collapse-item__title', open && 'van-collapse-item__title--expanded')}
        onClick={() => group.toggle(name)}
      />
      {(drawn || open) && (
        <div
          className="van-collapse-item__wrapper"
          style={{ height, visibility: height === 0 && !open ? 'hidden' : undefined }}
        >
          <div ref={content} className="van-collapse-item__content">
            {children}
          </div>
        </div>
      )}
    </div>
  )
})

/** 下拉更新 */
export function PullRefresh({ modelValue, onUpdateModelValue, onRefresh, children, ...rest }) {
  const [distance, setDistance] = useState(0)
  const from = useRef(null)
  const root = useRef(null)
  const latest = useRef(null)
  latest.current = { modelValue, onUpdateModelValue, onRefresh, distance }
  useEffect(() => {
    const node = root.current
    // 需要能取消捲動，所以不能用 React 的被動監聽
    const move = (event) => {
      if (from.current === null) return
      const pulled = event.touches[0].clientY - from.current
      if (pulled <= 0 || window.scrollY > 0) return
      if (event.cancelable) event.preventDefault()
      setDistance(
        pulled < 50 ? pulled : pulled < 100 ? 50 + (pulled - 50) / 2 : 75 + (pulled - 100) / 4,
      )
    }
    node.addEventListener('touchmove', move, { passive: false })
    return () => node.removeEventListener('touchmove', move)
  }, [])
  function release() {
    from.current = null
    if (distance >= 50 && !modelValue) {
      onUpdateModelValue(true)
      onRefresh?.()
    }
    setDistance(0)
  }
  const shift = modelValue ? 50 : distance
  return (
    <div {...passAttributes(rest)} ref={root} className="van-pull-refresh">
      <div
        className="van-pull-refresh__track"
        style={{
          transform: shift ? `translate3d(0,${shift}px,0)` : '',
          transitionDuration: from.current === null ? '300ms' : '0ms',
        }}
        onTouchStart={(event) =>
          (from.current = window.scrollY > 0 || modelValue ? null : event.touches[0].clientY)
        }
        onTouchEnd={release}
        onTouchCancel={release}
      >
        <div className="van-pull-refresh__head">
          {modelValue ? (
            <Loading size="16">{uiText('loading')}</Loading>
          ) : (
            distance > 0 && (
              <div className="van-pull-refresh__text">
                {uiText(distance >= 50 ? 'loosing' : 'pulling')}
              </div>
            )
          )}
        </div>
        {children}
      </div>
    </div>
  )
}

// --- 彈窗 ---
let layer = 2000
let locks = 0
function lockScroll() {
  if (++locks === 1) document.body.classList.add('van-overflow-hidden')
  return () => {
    if (--locks === 0) document.body.classList.remove('van-overflow-hidden')
  }
}
/** React 的事件會穿過 portal 傳到外層元件；彈窗內的操作不應觸發外層的按鈕或表單 */
const contained = Object.fromEntries(
  [
    'onClick',
    'onSubmit',
    'onKeyDown',
    'onChange',
    'onInput',
    'onTouchStart',
    'onTouchEnd',
    'onPointerDown',
  ].map((name) => [name, (event) => event.stopPropagation()]),
)

export function Popup(props) {
  const {
    show = false,
    position = 'center',
    round,
    safeAreaInsetBottom,
    closeable,
    className,
    style,
    overlay = true,
    children,
  } = props
  const { closeOnClickOverlay = true, ref } = props
  // 使用者要求減少動態效果時沒有動畫，也就不必等
  const duration = reducedMotion() ? 0 : (props.duration ?? 300)
  const [drawn, setDrawn] = useState(show)
  const [phase, setPhase] = useState(show ? 'enter' : 'closed')
  const [zIndex, setZIndex] = useState(layer)
  const node = useRef(null)
  const latest = useRef(props)
  latest.current = props
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => void (mounted.current = false)
  }, [])
  useImperativeHandle(ref, () => ({
    get $el() {
      return node.current
    },
  }))
  const close = useCallback(async () => {
    const { beforeClose, onUpdateShow } = latest.current
    if (beforeClose && !(await beforeClose('close'))) return false
    onUpdateShow?.(false)
    return true
  }, [])

  useLayoutEffect(() => {
    if (!show) return
    setDrawn(true)
    setZIndex(++layer)
    setPhase('enter')
    if (latest.current.takeFocus) queueMicrotask(() => node.current?.focus())
    const unlock = latest.current.lockScroll === false ? () => {} : lockScroll()
    const untrack = latest.current.closeOnPopstate === false ? () => {} : trackOverlay(close)
    const opened = setTimeout(() => {
      setPhase('open')
      latest.current.onOpened?.()
    }, duration)
    return () => {
      clearTimeout(opened)
      unlock()
      untrack()
      setPhase('leave')
      setTimeout(() => {
        setPhase((now) => (now === 'leave' ? 'closed' : now))
        if (mounted.current) latest.current.onClosed?.()
      }, duration)
    }
  }, [show, close, duration])

  if (!drawn && !show) return null
  const hidden = phase === 'closed' && !show
  const motion = phase === 'enter' ? 'enter' : phase === 'leave' ? 'leave' : ''
  const content = (
    <>
      {overlay && (
        <div
          className={cx('van-overlay', motion && `ui-fade-${motion}`)}
          style={{ zIndex, display: hidden ? 'none' : undefined }}
          onClick={() => closeOnClickOverlay && void close()}
        />
      )}
      <div
        {...passAttributes(props)}
        ref={node}
        role={props.role ?? 'dialog'}
        aria-modal={overlay || undefined}
        tabIndex={props.takeFocus ? 0 : -1}
        className={cx(
          bem('popup', position, { round }),
          safeAreaInsetBottom && 'van-safe-area-bottom',
          motion && `ui-${position}-${motion}`,
          className,
        )}
        style={{ zIndex, ...style, display: hidden ? 'none' : style?.display }}
        onKeyDown={props.onKeydown}
      >
        {children}
        {closeable && (
          <Icon
            name="cross"
            role="button"
            tabIndex={0}
            aria-label={uiText('close')}
            className="van-popup__close-icon van-popup__close-icon--top-right van-haptics-feedback"
            onClick={() => void close()}
            onKeyDown={pressKeys(() => void close())}
          />
        )}
      </div>
    </>
  )
  // 沒有 teleport 時留在原本的位置，沿用外層的主題與字型
  if (!props.teleport) return content
  return createPortal(
    <div style={{ display: 'contents' }} {...contained}>
      {content}
    </div>,
    document.body,
  )
}

export const ActionSheet = tracked(function ActionSheet(props) {
  const {
    title,
    description,
    actions = [],
    cancelText,
    closeOnClickAction,
    onSelect,
    onUpdateShow,
    className,
    children,
  } = props
  const cancel = () => {
    onUpdateShow?.(false)
    props.onCancel?.()
  }
  return (
    <Popup
      {...props}
      position="bottom"
      round
      safeAreaInsetBottom
      className={cx('van-action-sheet', className)}
    >
      {title && (
        <div className="van-action-sheet__header">
          {title}
          <Icon
            name="cross"
            role="button"
            tabIndex={0}
            aria-label={uiText('close')}
            className="van-action-sheet__close van-haptics-feedback"
            onClick={cancel}
            onKeyDown={pressKeys(cancel)}
          />
        </div>
      )}
      {description && <div className="van-action-sheet__description">{description}</div>}
      <div className="van-action-sheet__content">
        {actions.map((action, index) => (
          <button
            key={index}
            type="button"
            className={cx(
              bem('action-sheet__item', { disabled: action.disabled }),
              action.className,
            )}
            style={{ color: action.color }}
            onClick={() => {
              if (action.disabled) return
              if (closeOnClickAction) onUpdateShow?.(false)
              onSelect?.(action, index)
            }}
          >
            <span className="van-action-sheet__name">{action.name}</span>
            {action.subname && <div className="van-action-sheet__subname">{action.subname}</div>}
          </button>
        ))}
        {children}
      </div>
      {cancelText && (
        <>
          <div className="van-action-sheet__gap" />
          <button type="button" className="van-action-sheet__cancel" onClick={cancel}>
            {cancelText}
          </button>
        </>
      )}
    </Popup>
  )
})

export function Dialog(props) {
  const {
    show,
    title,
    message,
    messageAlign,
    showCancelButton,
    showConfirmButton = true,
    confirmButtonText,
    cancelButtonText,
    children,
    className,
  } = props
  const act = (name) => () => {
    props.onUpdateShow?.(false)
    props[name]?.()
  }
  return (
    <Popup
      takeFocus
      teleport={props.teleport}
      {...dataAttributes(props)}
      show={show}
      role="dialog"
      aria-label={title || (typeof message === 'string' ? message : undefined)}
      className={cx('van-dialog', className)}
      closeOnClickOverlay={false}
      closeOnPopstate={props.closeOnPopstate}
      onUpdateShow={act('onCancel')}
      onClosed={props.onClosed}
      onOpened={props.onOpened}
      onKeydown={(event) => event.key === 'Escape' && showCancelButton && act('onCancel')()}
    >
      {title && (
        <div
          className={cx(
            'van-dialog__header',
            !message && !children && 'van-dialog__header--isolated',
          )}
        >
          {title}
        </div>
      )}
      {children ? (
        <div className="van-dialog__content">{children}</div>
      ) : (
        message && (
          <div className={cx('van-dialog__content', !title && 'van-dialog__content--isolated')}>
            <div
              className={cx(
                'van-dialog__message',
                title && 'van-dialog__message--has-title',
                messageAlign && `van-dialog__message--${messageAlign}`,
              )}
            >
              {message}
            </div>
          </div>
        )
      )}
      <div className="van-hairline--top van-dialog__footer">
        {showCancelButton && (
          <Button
            size="large"
            className="van-dialog__cancel"
            style={{ color: props.cancelButtonColor }}
            onClick={act('onCancel')}
          >
            {cancelButtonText || uiText('cancel')}
          </Button>
        )}
        {showConfirmButton && (
          <Button
            size="large"
            className={cx('van-dialog__confirm', showCancelButton && 'van-hairline--left')}
            style={{ color: props.confirmButtonColor }}
            onClick={act('onConfirm')}
          >
            {confirmButtonText || uiText('confirm')}
          </Button>
        )}
      </div>
    </Popup>
  )
}
