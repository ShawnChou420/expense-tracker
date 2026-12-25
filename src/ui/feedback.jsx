import { useSyncExternalStore } from 'react'
import { Dialog, Popup } from './core.jsx'

/*
 * 提示與確認視窗：任何程式都可以呼叫 showToast()、showConfirmDialog()，
 * 由放在最外層的 <Feedback /> 顯示。
 */
let state = { toast: null, dialogs: [] }
const listeners = new Set()
const set = (patch) => {
  state = { ...state, ...patch }
  listeners.forEach((run) => run())
}
const subscribe = (run) => {
  listeners.add(run)
  return () => listeners.delete(run)
}
let timer
let nextId = 1

/** @param {string | { message: string, duration?: number, className?: string }} options */
export function showToast(options) {
  const {
    message,
    duration = 2000,
    className,
  } = typeof options === 'object' && options ? options : { message: options }
  clearTimeout(timer)
  if (message === undefined || message === null || message === '') return set({ toast: null })
  set({ toast: { message: String(message), className, show: true } })
  timer = setTimeout(() => set({ toast: { ...state.toast, show: false } }), duration)
}

/** 確認時完成，取消時以 'cancel' 拒絕 @param {Record<string, any>} options */
export function showDialog(options) {
  return new Promise((resolve, reject) => {
    const id = nextId++
    const finish = (settle, reason) => () => {
      set({ dialogs: state.dialogs.map((row) => (row.id === id ? { ...row, show: false } : row)) })
      settle(reason)
    }
    const dialog = {
      ...options,
      id,
      show: true,
      onConfirm: finish(resolve, 'confirm'),
      onCancel: finish(reject, 'cancel'),
      onClosed: () => set({ dialogs: state.dialogs.filter((row) => row.id !== id) }),
    }
    set({ dialogs: [...state.dialogs, dialog] })
  })
}
export const showConfirmDialog = (options) => showDialog({ showCancelButton: true, ...options })

export function Feedback() {
  const { toast, dialogs } = useSyncExternalStore(subscribe, () => state)
  return (
    <>
      {dialogs.map(({ id, ...options }) => (
        <Dialog key={id} {...options} teleport="body" />
      ))}
      {toast && (
        <Popup
          teleport="body"
          show={toast.show}
          overlay={false}
          lockScroll={false}
          closeOnPopstate={false}
          role="status"
          className={[
            'van-toast van-toast--middle van-toast--break-word van-toast--text',
            toast.className,
          ]
            .filter(Boolean)
            .join(' ')}
          style={{ zIndex: 9999 }}
        >
          <div className="van-toast__text">{toast.message}</div>
        </Popup>
      )}
    </>
  )
}
