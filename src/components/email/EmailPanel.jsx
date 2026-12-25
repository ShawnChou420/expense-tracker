import {
  bind,
  component,
  cx,
  onBeforeUnmount,
  onKey,
  onMounted,
  prevent,
} from '../../lib/component.js'
import { computed, nextTick, ref, watch } from '../../lib/state.js'
import { Icon } from '../../ui/index.js'
import { localText } from '../../i18n/index.js'
import { apiRequest, authEmail, authToken, hasPassword } from '../../services/authSession.js'
import { emailMessages } from './emailMessages.js'
import { currentLocale } from '../../i18n/index.js'
import './EmailPanel.scoped.css'

const t = localText(emailMessages)

export const EmailPanel = component(
  (props, { emit, expose }) => {
    const status = ref(null)
    const loading = ref(false)
    const busy = ref(false)
    const editing = ref(false)
    const error = ref('')
    const notice = ref('')
    const address = ref('')
    const password = ref('')
    const firstInput = ref(null)
    const seconds = ref(0)
    const path = '/email-verifications/'
    const needsConfirmation = computed(() => !status.value?.verified || status.value?.pendingChange)
    const shown = computed(
      () => Boolean(authToken.value) && (!props.compact || needsConfirmation.value),
    )
    const waiting = computed(() =>
      ['SENT', 'DELIVERED', 'DELAYED', 'QUEUED'].includes(status.value?.delivery),
    )
    const hint = computed(() => {
      const delivery = status.value?.delivery
      return (
        {
          QUEUED: 'queued',
          DELAYED: 'delayed',
          BOUNCED: 'bounced',
          FAILED: 'failed',
          EXPIRED: 'expiredHint',
        }[delivery] || (waiting.value ? 'pendingHelp' : '')
      )
    })
    let sequence = 0
    let poll
    let timer

    function countdown(delay) {
      clearInterval(timer)
      const end = Date.now() + Math.max(0, delay) * 1000
      function tick() {
        seconds.value = Math.max(0, Math.ceil((end - Date.now()) / 1000))
        if (!seconds.value) clearInterval(timer)
      }
      tick()
      if (seconds.value) timer = setInterval(tick, 1000)
    }

    function stopEditing() {
      editing.value = false
      address.value = ''
      password.value = ''
      error.value = ''
      notice.value = ''
    }

    function startEditing() {
      if (!hasPassword.value) return
      stopEditing()
      editing.value = true
      nextTick(() => firstInput.value?.focus())
    }

    function reset() {
      sequence++
      clearTimeout(poll)
      countdown(0)
      loading.value = false
      busy.value = false
      status.value = null
      stopEditing()
    }

    function displayError(failure) {
      if (failure?.status === 429) return 'restricted'
      if (failure?.status === 503 && failure?.message === 'DISABLED') return 'unavailable'
      if (failure?.status === 400)
        return failure.message?.includes('密碼') ? 'passwordError' : 'invalidAddress'
      return 'network'
    }

    async function refresh(manual = false) {
      if (!authToken.value || loading.value) return
      clearTimeout(poll)
      const request = ++sequence
      loading.value = true
      error.value = ''
      if (manual) notice.value = ''
      try {
        const result = await apiRequest(path + 'status')
        if (request !== sequence) return
        const old = status.value
        status.value = result
        countdown(result.resendAfterSeconds || 0)
        if (result.verified && !old?.verified && (old || props.compact || manual)) {
          emit('verified')
        } else if (old?.pendingChange && !result.pendingChange) {
          emit('changed')
        }
        if (manual && needsConfirmation.value && waiting.value) notice.value = 'pending'
        // Poll briefly to surface a dispatch failure. Waiting for a click needs no background traffic.
        if (result.delivery === 'QUEUED') poll = setTimeout(refreshIfVisible, 3000)
      } catch (failure) {
        if (request === sequence) error.value = displayError(failure)
      } finally {
        if (request === sequence) loading.value = false
      }
    }

    function refreshIfVisible() {
      if (
        document.visibilityState === 'visible' &&
        !busy.value &&
        !editing.value &&
        needsConfirmation.value
      ) {
        refresh()
      }
    }

    async function submit(action) {
      if (!authToken.value || busy.value || loading.value) return
      if (action !== 'cancel' && seconds.value > 0) return
      error.value = ''
      notice.value = ''
      const body = { locale: currentLocale() }
      if (action === 'change') {
        const email = address.value.trim()
        if (
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
          email.length > 100 ||
          email.toLowerCase() === authEmail.value?.toLowerCase()
        ) {
          error.value = 'invalidAddress'
          return
        }
        if (!password.value) {
          error.value = 'passwordError'
          return
        }
        body.newEmail = email
        body.currentPassword = password.value
      }
      busy.value = true
      const request = ++sequence
      try {
        await apiRequest(path + (action === 'cancel' ? 'cancel' : 'request'), {
          method: 'POST',
          body: action === 'cancel' ? {} : body,
        })
        if (request !== sequence) return
        stopEditing()
        if (action !== 'cancel') countdown(60)
        emit('changed')
      } catch (failure) {
        if (request !== sequence) return
        error.value = displayError(failure)
        password.value = ''
        return
      } finally {
        if (request === sequence) busy.value = false
      }
      await refresh()
    }

    function dismiss() {
      stopEditing()
      emit('dismiss')
    }
    watch(
      authToken,
      () => {
        reset()
        refresh()
      },
      { immediate: true },
    )
    onMounted(() => {
      document.addEventListener('visibilitychange', refreshIfVisible)
      window.addEventListener('focus', refreshIfVisible)
    })
    onBeforeUnmount(() => {
      document.removeEventListener('visibilitychange', refreshIfVisible)
      window.removeEventListener('focus', refreshIfVisible)
      reset()
    })
    expose({ refresh })

    return () =>
      Boolean(shown.value) && (
        <section
          aria-label={t('verify')}
          className={cx('email-panel', { 'email-panel--compact': props.compact })}
        >
          <div className="email-panel__title">
            <Icon name={status.value?.verified ? 'passed' : 'envelop-o'} aria-hidden="true" />
            <h3>{t(status.value?.verified ? 'verified' : 'verify')}</h3>
            {Boolean(props.compact) && (
              <button
                type="button"
                disabled={busy.value}
                onClick={dismiss}
                className="email-panel__later"
              >
                {t('later')}
              </button>
            )}
          </div>
          {Boolean(!status.value && loading.value) && <p role="status">{t('loading')}</p>}
          {Boolean(status.value) && (
            <>
              {Boolean(status.value.maskedEmail) && (
                <p dir="ltr" className="email-panel__address">
                  {status.value.maskedEmail}
                </p>
              )}
              {!status.value.available && needsConfirmation.value ? (
                <p>{t('unavailable')}</p>
              ) : status.value.available ? (
                <>
                  {Boolean(!status.value.verified && !editing.value) && <p>{t('verifyWhy')}</p>}
                  {Boolean(!editing.value && hint.value) && (
                    <div
                      role="status"
                      className={cx('email-panel__notice', {
                        'email-panel__problem': !waiting.value,
                      })}
                    >
                      {Boolean(waiting.value) && (
                        <strong>{t('sentTo', { email: status.value.pendingEmail })}</strong>
                      )}
                      <p>{t(hint.value)}</p>
                      {Boolean(status.value.pendingChange) && <p>{t('changeInfo')}</p>}
                    </div>
                  )}
                  {editing.value ? (
                    <form
                      noValidate
                      onSubmit={prevent(() => submit('change'))}
                      onKeyDown={prevent(onKey('Escape', stopEditing))}
                    >
                      <p>{t('changeInfo')}</p>
                      <label>
                        {t('newEmail')}{' '}
                        <input
                          ref={bind(firstInput)}
                          value={address.value ?? ''}
                          onChange={(event) => {
                            address.value = event.target.value
                          }}
                          type="email"
                          inputMode="email"
                          autoComplete="email"
                          maxLength={100}
                          required
                          spellCheck="false"
                          autoCapitalize="none"
                          disabled={busy.value}
                        />
                      </label>
                      <label>
                        {t('password')}{' '}
                        <input
                          value={password.value ?? ''}
                          onChange={(event) => {
                            password.value = event.target.value
                          }}
                          type="password"
                          required
                          autoComplete="current-password"
                          maxLength={128}
                          disabled={busy.value}
                        />
                      </label>
                      <div className="email-panel__actions">
                        <button
                          type="submit"
                          disabled={busy.value || loading.value || seconds.value > 0}
                          className="email-panel__primary"
                        >
                          {busy.value
                            ? t('saving')
                            : seconds.value
                              ? t('resendIn', { seconds: seconds.value })
                              : t('send')}
                        </button>
                        <button type="button" disabled={busy.value} onClick={stopEditing}>
                          {t('cancel')}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="email-panel__actions">
                      {Boolean(needsConfirmation.value && status.value.maskedEmail) && (
                        <button
                          type="button"
                          disabled={busy.value || seconds.value > 0 || loading.value}
                          onClick={() =>
                            status.value.pendingChange ? startEditing() : submit('verify')
                          }
                          className="email-panel__primary"
                        >
                          {busy.value
                            ? t('saving')
                            : seconds.value
                              ? t('resendIn', { seconds: seconds.value })
                              : status.value.delivery === 'NONE'
                                ? t('send')
                                : t('resend')}
                        </button>
                      )}
                      {Boolean(waiting.value) && (
                        <button
                          type="button"
                          disabled={busy.value || loading.value}
                          onClick={() => refresh(true)}
                        >
                          {t('check')}
                        </button>
                      )}
                      {Boolean(status.value.pendingChange) && (
                        <button
                          type="button"
                          disabled={busy.value || loading.value}
                          onClick={() => submit('cancel')}
                        >
                          {t('cancelChange')}
                        </button>
                      )}
                      {Boolean(hasPassword.value) && (
                        <button
                          type="button"
                          disabled={busy.value}
                          onClick={startEditing}
                          className={cx({ 'email-panel__primary': !status.value.maskedEmail })}
                        >
                          {t(status.value.maskedEmail ? 'change' : 'add')}
                        </button>
                      )}
                    </div>
                  )}
                </>
              ) : null}
            </>
          )}
          {Boolean(notice.value && !error.value && waiting.value) && (
            <p role="status">{t(notice.value)}</p>
          )}
          {Boolean(error.value) && (
            <div role="alert" className="email-panel__problem">
              {t(error.value)}{' '}
              {error.value === 'network' && (
                <button type="button" disabled={loading.value} onClick={() => refresh(true)}>
                  {t('retry')}
                </button>
              )}
            </div>
          )}
        </section>
      )
  },
  { name: 'EmailPanel', props: { compact: false } },
)
