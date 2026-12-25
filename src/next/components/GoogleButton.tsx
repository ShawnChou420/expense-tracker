import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { renderGoogleButton } from '../../services/googleIdentity.js'
import { useI18n } from '../i18n'

type Props = { clientId: string; disabled: boolean; onCredential: (credential: string) => void }

/** Google 官方按鈕由 Google 的程式畫在 host 裡；React 不管理 host 的內容。 */
export function GoogleButton({ clientId, disabled, onCredential }: Props) {
  const { t, locale } = useI18n()
  const host = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const receive = useEffectEvent(onCredential)

  useEffect(() => {
    const element = host.current!
    const observer = new ResizeObserver(() => setWidth(Math.min(element.clientWidth, 400)))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const element = host.current!
    if (!width || disabled) return
    const controller = new AbortController()
    const { signal } = controller
    const fail = () => {
      if (signal.aborted) return
      element.replaceChildren()
      setFailed(true)
    }
    renderGoogleButton(element, {
      clientId,
      width,
      locale,
      signal,
      onError: fail,
      onCredential: (credential: string) => {
        if (!signal.aborted) receive(credential)
      },
    }).catch(fail)
    return () => controller.abort()
  }, [clientId, disabled, locale, width, attempt])

  return (
    <div className="next-google" inert={disabled} aria-disabled={disabled}>
      <div ref={host} className="next-google-host" />
      {failed && (
        <div className="next-google-problem" role="status">
          <span>{t('auth.googleUnavailable')}</span>
          <button
            type="button"
            className="et-link"
            onClick={() => {
              setFailed(false)
              setAttempt((value) => value + 1)
            }}
          >
            {t('common.retry')}
          </button>
        </div>
      )}
    </div>
  )
}
