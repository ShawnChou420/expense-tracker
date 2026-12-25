import { useEffect, useRef } from 'react'
import { createStore } from './shared'

const store = createStore({ text: '', id: 0 })
let timer: ReturnType<typeof setTimeout>

export function showToast(text: string) {
  clearTimeout(timer)
  store.set({ text, id: store.get().id + 1 })
  timer = setTimeout(() => store.set({ text: '' }), 2600)
}

export function Toast() {
  const { text, id } = store.use()
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = host.current
    // popover 會疊在面板（dialog）上方；舊版瀏覽器沒有就用一般固定定位
    if (!element?.showPopover) return
    if (element.matches(':popover-open')) element.hidePopover()
    if (text) element.showPopover()
  }, [text, id])
  return (
    <div ref={host} popover="manual" role="status" className="next-toast" data-show={Boolean(text)}>
      {text}
    </div>
  )
}
