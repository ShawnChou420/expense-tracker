import {
  computed as mobxComputed,
  configure,
  isObservable,
  observable,
  reaction,
  runInAction,
} from 'mobx'

/*
 * 全站共用的狀態工具，底層是 MobX。
 * 狀態一律放在 .value；改內層欄位（例如 form.value.amount = 1）畫面也會更新。
 */
configure({ enforceActions: 'never' })

/** @template T @typedef {{ value: T }} Ref */
const REF = Symbol.for('expense-tracker.ref')
const brand = (/** @type {any} */ state) => Object.defineProperty(state, REF, { value: true })

/** @template T @param {T} [initial] @returns {{ value: T }} */
export function ref(initial) {
  return brand(observable({ value: initial }))
}

/** 一組欄位的狀態，直接用 form.name 讀寫 @template {object} T @param {T} initial @returns {T} */
export const reactive = (initial) => observable(initial)

/**
 * 由其他狀態算出來的值；可傳 { get, set } 讓它也能寫入。
 * @template T
 * @param {(() => T) | { get: () => T, set: (value: T) => void }} options
 * @returns {{ value: T }}
 */
export function computed(options) {
  const { get, set } = typeof options === 'function' ? { get: options, set: undefined } : options
  const cell = mobxComputed(get)
  const state = {
    get value() {
      return cell.get()
    },
    set value(next) {
      if (!set) throw Error('READONLY')
      set(next)
    },
  }
  return brand(state)
}

export const isRef = (value) => Boolean(value?.[REF])
/** 是狀態就取出內容，否則原樣回傳 */
export const unref = (value) => (isRef(value) ? value.value : value)

// --- 更新時機：同一段程式裡的多次修改合併成一次，先跑 watch 再更新畫面 ---
/** @type {Set<() => void>} */
let jobs = new Set()
/** @type {Set<() => void>} */
let renders = new Set()
/** @type {Promise<void> | null} */
let flushing = null
let commit = (/** @type {() => void} */ work) => work()
/** component.js 用來接上 React 的同步更新 */
export const setCommit = (/** @type {typeof commit} */ next) => (commit = next)

function flush() {
  try {
    for (let round = 0; jobs.size || renders.size; round++) {
      if (round > 100) throw Error('UPDATE_LOOP')
      if (jobs.size) {
        const batch = jobs
        jobs = new Set()
        for (const job of batch) guard(job)
      } else {
        const batch = renders
        renders = new Set()
        commit(() => batch.forEach((render) => render()))
      }
    }
  } finally {
    flushing = null
  }
}
function guard(job) {
  try {
    job()
  } catch (error) {
    // 一個監看出錯不影響其他監看；仍回報給全域錯誤處理
    setTimeout(() => {
      throw error
    })
  }
}
const schedule = () => (flushing ??= Promise.resolve().then(flush))
const queueJob = (/** @type {() => void} */ job) => {
  jobs.add(job)
  schedule()
}
export const queueRender = (/** @type {() => void} */ render) => {
  renders.add(render)
  schedule()
}
export const cancelRender = (/** @type {() => void} */ render) => renders.delete(render)

/** 等目前的修改都反映到畫面後再繼續；也可以直接傳要接著執行的函式 @param {() => any} [run] */
export const nextTick = (run) => (flushing ?? Promise.resolve()).then(() => run?.())

// --- 元件存續範圍：元件移除時一起停掉 ---
/** @type {Array<() => void> | null} */
let scope = null
export function runInScope(/** @type {Array<() => void>} */ next, work) {
  const before = scope
  scope = next
  try {
    return work()
  } finally {
    scope = before
  }
}
export const onScopeDispose = (/** @type {() => void} */ stop) => void scope?.push(stop)

/** 讀過整個內容，內層任何欄位改變都算改變 */
function touch(value, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return
  seen.add(value)
  if (isRef(value)) return touch(value.value, seen)
  if (!isObservable(value) && !Array.isArray(value)) return
  if (value instanceof Map || value instanceof Set)
    for (const row of value.values()) touch(row, seen)
  else for (const key of Object.keys(value)) touch(value[key], seen)
}

let version = 0
/**
 * 狀態改變時執行 callback(新值, 舊值, onCleanup)。
 * onCleanup(fn)：下一次改變或元件移除前先執行 fn，例如取消還在等的請求。
 * @param {any} source 狀態、函式，或兩者的陣列
 * @param {(value: any, previous: any, onCleanup: (run: () => void) => void) => any} callback
 * @param {{ immediate?: boolean, deep?: boolean, flush?: 'pre' | 'post' | 'sync' }} [options] flush: 'sync' 立即執行
 */
export function watch(source, callback, options = {}) {
  const many = Array.isArray(source)
  const read = (item) => (typeof item === 'function' ? item() : unref(item))
  const get = () => (many ? source.map(read) : read(source))
  let previous
  let first = true
  let active = true
  /** @type {(() => void) | undefined} */
  let cleanup
  const clean = () => {
    cleanup?.()
    cleanup = undefined
  }
  const same = (next) =>
    !first &&
    !options.deep &&
    (many ? next.every((item, i) => Object.is(item, previous[i])) : Object.is(next, previous))
  const run = () => {
    if (!active) return
    const next = get()
    if (same(next)) return
    const before = first ? (many ? [] : undefined) : previous
    first = false
    previous = next
    clean()
    callback(next, before, (stopWork) => (cleanup = stopWork))
  }
  const stop = reaction(
    () => {
      const next = get()
      if (options.deep) touch(next)
      // 每次相依改變都要往下走，由 run() 判斷值是否真的不同
      return ++version
    },
    options.flush === 'sync' ? run : () => queueJob(run),
  )
  if (options.immediate) run()
  else {
    previous = get()
    first = false
  }
  const dispose = () => {
    active = false
    clean()
    stop()
    jobs.delete(run)
  }
  onScopeDispose(dispose)
  return dispose
}

/** 立即執行一次，用到的狀態改變時再執行 */
export function watchEffect(/** @type {() => void} */ effect) {
  let stop = () => {}
  const run = () => {
    stop()
    let first = true
    stop = reaction(
      () => {
        if (first) effect()
        first = false
        return ++version
      },
      () => queueJob(run),
    )
  }
  run()
  onScopeDispose(() => {
    stop()
    jobs.delete(run)
  })
}

/** 多個修改合併成一次通知 */
export const batch = runInAction

/** 元件以外也能一次停掉一組 watch：scope.run(() => …) 之後 scope.stop() */
export function effectScope() {
  /** @type {Array<() => void>} */
  const stops = []
  return {
    run: (/** @type {() => any} */ work) => runInScope(stops, work),
    stop: () => stops.splice(0).forEach((stop) => stop()),
  }
}
