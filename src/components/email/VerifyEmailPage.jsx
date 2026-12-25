import { component, cx, onBeforeUnmount } from '../../lib/component.js'
import { computed, ref } from '../../lib/state.js'
import { localText } from '../../i18n/index.js'
import { absoluteEndpoint } from '../../services/authSession.js'
import { LanguageSwitcher } from '../LanguageSwitcher.jsx'
import { emailMessages } from './emailMessages.js'
import { postConfirmation, takeVerificationLink } from './verificationLink.js'
import './VerifyEmailPage.scoped.css'

const t = localText(emailMessages)

export const VerifyEmailPage = component(
  (props, { emit }) => {
    let token = takeVerificationLink()
    const state = ref(token ? 'ready' : 'invalid')
    const busy = ref(false)
    const success = computed(() => ['success', 'changed'].includes(state.value))
    const retry = computed(() => ['offline', 'limited'].includes(state.value))
    let controller

    async function confirm() {
      if (busy.value || !token) return
      busy.value = true
      const active = new AbortController()
      controller = active
      const timeout = setTimeout(() => active.abort(), 25_000)
      try {
        const endpoint = absoluteEndpoint('/email-verifications/confirm')
        const result = await postConfirmation(endpoint, token, active.signal)
        if (controller !== active) return
        state.value = result
        if (!retry.value) token = ''
        if (success.value) emit('verified', { changed: result === 'changed' })
      } catch {
        state.value = 'offline'
      } finally {
        clearTimeout(timeout)
        busy.value = false
      }
    }

    function leave() {
      token = ''
      controller?.abort()
      controller = undefined
      emit('done', { changed: state.value === 'changed', retryVerification: !success.value })
    }
    onBeforeUnmount(() => {
      token = ''
      controller?.abort()
      controller = undefined
    })

    return () => (
      <main className="verify-page">
        <header>
          <strong>Expense Tracker</strong>
          <LanguageSwitcher />
        </header>
        <section aria-labelledby="verify-heading">
          <svg viewBox="0 0 120 92" fill="none" aria-hidden="true" className="verify-page__art">
            <path d="M20 26 57 6q3-2 6 0l37 20v50H20Z" stroke="currentColor" strokeWidth="2" />
            <rect
              x="31"
              y="15"
              width="58"
              height="48"
              rx="3"
              fill="var(--et-surface, #fff)"
              stroke="currentColor"
              strokeWidth="2"
            />
            <path
              d="M42 26h35M42 34h30M42 42h18"
              stroke="currentColor"
              strokeLinecap="round"
              strokeWidth="2"
              opacity=".55"
            />
            <path
              d="M20 27 60 54l40-27v44q0 5-5 5H25q-5 0-5-5Z"
              fill="var(--et-soft,#f0f5f1)"
              stroke="currentColor"
              strokeWidth="2"
            />
            <path d="m21 73 30-25m18 0 30 25" stroke="currentColor" strokeWidth="2" />
            <circle cx="94" cy="66" r="18" fill="currentColor" />
            <g
              stroke="var(--et-on-primary,#fff)"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {success.value ? (
                <path d="m86 66 6 6 10-12" />
              ) : state.value === 'ready' ? (
                <path d="M87 66h14m-6-6 6 6-6 6" />
              ) : (
                <path d="M94 58v9m0 6v.5" />
              )}
            </g>
          </svg>
          <div aria-live="polite" aria-atomic="true">
            <h1 id="verify-heading">{t(state.value + 'Title')}</h1>
            <p>{t(state.value + 'Text')}</p>
          </div>
          {Boolean(state.value === 'ready' || retry.value) && (
            <button
              type="button"
              disabled={busy.value}
              onClick={confirm}
              className="verify-page__main"
            >
              {busy.value ? t('saving') : retry.value ? t('retry') : t('verify')}
            </button>
          )}
          <button type="button" onClick={leave} className={cx({ 'verify-page__main': !token })}>
            {t('back')}
          </button>
        </section>
      </main>
    )
  },
  { name: 'VerifyEmailPage' },
)
