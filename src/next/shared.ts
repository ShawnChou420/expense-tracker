import { useCallback, useSyncExternalStore } from 'react'
import { watch, type Ref } from 'vue'

type Shared<T> = Readonly<Ref<T>>

/** 訂閱共用狀態；回傳取消訂閱的函式。 */
export function subscribeShared<T>(source: Shared<T>, notify: () => void): () => void {
  return watch(source, () => notify(), { flush: 'sync' })
}

/**
 * 讀取 src/services 的共用狀態（登入、主題、隱藏金額…）。
 * 改寫期間 Vue 與 React 用同一份服務，登入與偏好才不會有兩套邏輯；
 * 這裡只用到 Vue 的響應式核心，不會掛載任何 Vue 元件。
 * 只適用「整個換掉 .value」的狀態；直接修改物件內部不會觸發更新。
 */
export function useShared<T>(source: Shared<T>): T {
  const subscribe = useCallback((notify: () => void) => subscribeShared(source, notify), [source])
  return useSyncExternalStore(subscribe, () => source.value)
}

/** React 端自己的小型狀態，不依賴 Vue。 */
export function createStore<T extends object>(initial: T) {
  let state = initial
  const listeners = new Set<() => void>()
  const subscribe = (notify: () => void) => {
    listeners.add(notify)
    return () => {
      listeners.delete(notify)
    }
  }
  const get = () => state
  return {
    get,
    subscribe,
    set(patch: Partial<T>) {
      state = { ...state, ...patch }
      for (const notify of [...listeners]) notify()
    },
    use: () => useSyncExternalStore(subscribe, get),
  }
}
