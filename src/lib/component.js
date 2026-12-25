import {
  Component as ReactComponent,
  Fragment,
  Suspense,
  cloneElement,
  createElement,
  isValidElement,
  lazy,
  useImperativeHandle,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from 'react'
import { flushSync } from 'react-dom'
import { Reaction, observable, observableRef, runInAction } from 'mobx'
import { cancelRender, queueRender, runInScope, setCommit, unref } from './state.js'

setCommit((work) => flushSync(work))

/** 建立中的元件，讓 onMounted 等知道要登記到哪裡 */
let current = null
let ids = 0

const kebab = (name) => name.replace(/-(\w)/g, (_, letter) => letter.toUpperCase())
/** 'update:show' → onUpdateShow */
export const handlerName = (event) =>
  'on' +
  kebab(event.replace(/:(\w)/g, (_, letter) => letter.toUpperCase())).replace(/^\w/, (l) =>
    l.toUpperCase(),
  )

const PASS = /^(className|style|id|role|title|tabIndex|data-.+|aria-.+)$/

/**
 * 有狀態的 React 元件。setup 只在元件出現時跑一次，回傳畫面函式；
 * 畫面函式讀到的狀態改變時，只有這個元件重畫。
 *
 * @param {(props: any, tools: { emit: (event: string, ...args: any[]) => any, expose: (api: object) => void, slots: any }) => () => any} setup
 * @param {{ name?: string, props?: string[] | Record<string, any> }} [options]
 *   props：這個元件自己使用的屬性與預設值；其他 class、aria、data 屬性會加到最外層元素。
 */
export function component(setup, { name, props: declared = [] } = {}) {
  const defaults = Array.isArray(declared) ? {} : declared
  const names = Array.isArray(declared) ? declared : Object.keys(declared)

  function Component(raw) {
    const [, redraw] = useReducer((count) => count + 1, 0)
    const holder = useRef(/** @type {any} */ (null))
    let self = holder.current
    if (!self || self.dead) self = holder.current = create(raw, redraw)
    self.drawing = true
    self.update(raw)
    let output
    let failure
    self.reaction.track(() => {
      try {
        output = self.render()
      } catch (error) {
        failure = { error }
      }
    })
    self.drawing = false
    cancelRender(redraw)
    useImperativeHandle(raw.ref, () => self.api, [self])
    useLayoutEffect(() => {
      self.mounted.forEach((run) => run())
      return () => {
        self.dead = true
        self.unmount.forEach((run) => run())
        self.scope.forEach((stop) => stop())
        self.reaction.dispose()
        cancelRender(redraw)
      }
    }, [self])
    if (failure) throw failure.error
    return withAttributes(output, raw)
  }

  function create(raw, redraw) {
    const state = observable(
      Object.fromEntries(
        names.map((key) => [key, raw[key] === undefined ? defaults[key] : raw[key]]),
      ),
      Object.fromEntries(names.map((key) => [key, observableRef])),
    )
    const self = {
      raw,
      api: {},
      mounted: [],
      unmount: [],
      scope: [],
      drawing: false,
      dead: false,
      render: () => null,
      reaction: new Reaction(name || 'component', () => {
        if (self.drawing || self.dead) return
        // 輸入框需要在事件結束前就更新；其他情況由 queueRender 保證 nextTick 前完成
        redraw()
        queueRender(redraw)
      }),
      update(next) {
        self.raw = next
        runInAction(() => {
          for (const key of names) {
            const value = next[key] === undefined ? defaults[key] : next[key]
            if (!Object.is(state[key], value)) state[key] = value
          }
        })
      },
    }
    const emit = (event, ...args) => self.raw[handlerName(event)]?.(...args)
    const slots = new Proxy(
      {},
      { get: (_, key) => (key === 'default' ? defaultSlot(self.raw) : self.raw.slots?.[key]) },
    )
    const before = current
    current = self
    try {
      self.render = runInScope(self.scope, () =>
        setup(state, { emit, expose: (api) => (self.api = publicApi(api)), slots }),
      )
    } finally {
      current = before
    }
    return self
  }

  function withAttributes(output, raw) {
    const extra = Object.keys(raw).filter((key) => PASS.test(key) && !names.includes(key))
    if (!extra.length || !isValidElement(output) || output.type === Fragment) return output
    const own = /** @type {any} */ (output.props)
    const next = {}
    for (const key of extra) next[key] = raw[key]
    if (next.className) next.className = cx(own.className, next.className)
    if (next.style) next.style = { ...own.style, ...next.style }
    return cloneElement(output, next)
  }
  Component.displayName = name
  return Component
}
/** 給父元件使用的介面：狀態直接是目前的值（父元件寫 card.value.dirty，不必再加 .value） */
const publicApi = (/** @type {Record<string, any>} */ api) => {
  const open = {}
  for (const key of Object.keys(api))
    Object.defineProperty(open, key, { enumerable: true, get: () => unref(api[key]) })
  return open
}

/**
 * 一般 React 元件，但會追蹤畫面裡讀到的狀態。
 * 會呼叫 slots 或 children 函式的元件必須用它包起來：那些函式讀到的狀態屬於這個元件，不屬於外層。
 * @template {(props: any) => any} T @param {T} draw @returns {T}
 */
export function tracked(draw) {
  function Tracked(props) {
    const [, redraw] = useReducer((count) => count + 1, 0)
    const holder = useRef(/** @type {any} */ (null))
    if (!holder.current || holder.current.dead) {
      const self = { drawing: false, dead: false, reaction: null }
      self.reaction = new Reaction(draw.name, () => {
        if (self.drawing || self.dead) return
        redraw()
        queueRender(redraw)
      })
      holder.current = self
    }
    const self = holder.current
    let output
    let failure
    self.drawing = true
    self.reaction.track(() => {
      try {
        output = draw(props)
      } catch (error) {
        failure = { error }
      }
    })
    self.drawing = false
    cancelRender(redraw)
    useLayoutEffect(
      () => () => {
        self.dead = true
        self.reaction.dispose()
        cancelRender(redraw)
      },
      [self],
    )
    if (failure) throw failure.error
    return output
  }
  Tracked.displayName = draw.name
  return /** @type {any} */ (Tracked)
}

const defaultSlot = (raw) =>
  raw.children === undefined || raw.children === null
    ? undefined
    : (...args) => (typeof raw.children === 'function' ? raw.children(...args) : raw.children)

export const onMounted = (run) => void current.mounted.push(run)
export const onUnmounted = (run) => void current.unmount.push(run)
export const onBeforeUnmount = onUnmounted
export const useId = () => `et-${++ids}`

const RETRY = {
  'zh-TW': '無法載入，點此重試',
  'en-AU': 'Couldn’t load. Try again',
  ja: '読み込みに失敗しました。再試行',
  ko: '불러오기 실패 · 다시 시도',
}
/** 一個區塊出錯時只換掉那個區塊，其他畫面照常使用 */
export class Boundary extends ReactComponent {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return createElement(
      'button',
      { type: 'button', className: 'et-retry', onClick: () => location.reload() },
      RETRY[document.documentElement.lang] ?? RETRY['zh-TW'],
    )
  }
}

/** 用到時才下載的頁面；載入期間不顯示內容，下載失敗時顯示重試 */
export function lazyComponent(load) {
  const Lazy = lazy(async () => ({ default: await load() }))
  return function LazyPage(props) {
    return createElement(
      Boundary,
      null,
      createElement(Suspense, { fallback: null }, createElement(Lazy, props)),
    )
  }
}

/** class 組合：字串、陣列、{ 名稱: 是否加上 } */
export function cx(...parts) {
  const names = []
  for (const part of parts) {
    if (!part) continue
    if (typeof part === 'string') names.push(part)
    else if (Array.isArray(part)) names.push(cx(...part))
    else for (const key of Object.keys(part)) if (part[key]) names.push(key)
  }
  return names.filter(Boolean).join(' ') || undefined
}

const binds = new WeakMap()
/** 把 DOM 元素（或子元件的方法）放進狀態 */
export function bind(target) {
  if (!binds.has(target))
    binds.set(target, (element) => {
      // 子元件提供的方法是一般物件；包一層讓狀態保留原物件，不要複製
      const plain = element && Object.getPrototypeOf(element) === Object.prototype
      target.value = plain ? Object.create(element) : element
    })
  return binds.get(target)
}

/** v 為 false 時隱藏但保留內容 */
export const shown = (visible, style) => (visible ? style : { ...style, display: 'none' })

/** 清單：陣列、數字（1…n）或物件 */
export function each(source, draw) {
  const list = unref(source)
  if (!list) return null
  if (typeof list === 'number') return Array.from({ length: list }, (_, i) => draw(i + 1, i))
  if (Array.isArray(list)) return list.map((item, i) => draw(item, i))
  if (typeof list[Symbol.iterator] === 'function') return [...list].map((item, i) => draw(item, i))
  return Object.keys(list).map((key, i) => draw(list[key], key, i))
}

export const prevent = (run) => (event) => {
  event.preventDefault()
  return run?.(event)
}
export const stop = (run) => (event) => {
  event.stopPropagation()
  return run?.(event)
}
export const onKey = (key, run) => (event) => {
  if (event.key === key) return run?.(event)
}
/** 文字輸入轉數字；不完整的內容保留原字串 */
export function toNumber(text) {
  const value = parseFloat(text)
  return Number.isNaN(value) ? text : value
}

/**
 * 輸入後會轉換內容的輸入框（去頭尾空白、轉數字）。
 * 使用者還在打字時顯示原本輸入的文字，避免「1.」被改回「1」、空白打不進去。
 * @param {{ as?: string, value: any, read: (text: string) => any, onValue: (value: any) => void } & Record<string, any>} props
 */
export function Entry({ as = 'input', value, read, onValue, onChange, onBlur, ...rest }) {
  const [draft, setDraft] = useState(/** @type {string | null} */ (null))
  const text = value === undefined || value === null ? '' : String(value)
  const live = draft !== null && Object.is(String(read(draft)), text)
  return createElement(as, {
    ...rest,
    value: live ? draft : text,
    onChange: (event) => {
      setDraft(event.target.value)
      onValue(read(event.target.value))
      onChange?.(event)
    },
    onBlur: (event) => {
      setDraft(null)
      onBlur?.(event)
    },
  })
}
