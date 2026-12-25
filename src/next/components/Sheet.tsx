import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { closeSheet, guardSheet } from '../router'
import { useI18n } from '../i18n'
import { Glyph } from './Glyph'

type Props = {
  title: string
  name: string
  /** 送出中：不能用關閉鈕、背景、Esc 或返回鍵關掉 */
  busy?: boolean
  /** 標題左側的返回鈕（多步驟流程用） */
  onBack?: () => void
  backLabel?: string
  children: ReactNode
}

/** 底部面板。用原生 dialog：焦點鎖定、Esc 與還原焦點由瀏覽器處理。 */
export function Sheet({ title, name, busy = false, onBack, backLabel, children }: Props) {
  const { w } = useI18n()
  const titleId = useId()
  const host = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = host.current!
    if (!dialog.open) dialog.showModal()
    // 移除前先關閉，瀏覽器才會把焦點還給原本的按鈕
    return () => dialog.close()
  }, [])
  useEffect(() => (busy ? guardSheet(() => false) : undefined), [busy])
  return (
    <dialog
      ref={host}
      className="et-popup next-sheet"
      data-sheet={name}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        void closeSheet()
      }}
      onClose={() => {
        // 瀏覽器連按兩次 Esc 會略過 onCancel：忙碌時重新打開，否則一起退回
        const dialog = host.current
        if (!dialog || dialog.open || !dialog.isConnected) return
        if (busy) dialog.showModal()
        else void closeSheet()
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) void closeSheet()
      }}
    >
      <div className="et-sheet">
        <header className="et-sheet-title">
          {onBack && (
            <button
              type="button"
              className="et-square"
              aria-label={backLabel ?? w('back')}
              disabled={busy}
              onClick={onBack}
            >
              <Glyph name="left" size={20} />
            </button>
          )}
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="et-square"
            aria-label={w('close')}
            disabled={busy}
            onClick={() => void closeSheet()}
          >
            <Glyph name="close" size={20} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
