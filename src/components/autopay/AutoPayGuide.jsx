import {
  Entry,
  bind,
  component,
  cx,
  each,
  onBeforeUnmount,
  onMounted,
  prevent,
} from '../../lib/component.js'
import { computed, nextTick, ref, unref, watch } from '../../lib/state.js'
import { Icon } from '../../ui/index.js'
import {
  autoPayPlatform,
  autoPayGuideUrl,
  shortcutInstallUrl,
  payErrorKey,
  tutorialUrl,
} from '../../domain/autoPay.js'
import { autoPayRepository as api } from '../../repositories/autoPayRepository.js'
import { authEmail, authToken } from '../../services/authSession.js'
import { loadSetupProgress, saveSetupProgress } from '../../services/quickEntrySetupStore.js'
import { t } from './text.js'
import { AutoPayDiagram } from './AutoPayDiagram.jsx'
import './AutoPayGuide.scoped.css'

export const AutoPayGuide = component(
  (props, { emit, expose }) => {
    const platform = autoPayPlatform()
    const installUrl = shortcutInstallUrl(import.meta.env.VITE_AUTOPAY_SHORTCUT_URL)
    const videoUrl = tutorialUrl(import.meta.env.VITE_AUTOPAY_VIDEO_URL)
    const publicGuide = platform === 'desktop' ? autoPayGuideUrl(window.location.href) : ''
    const qr = ref('')
    const phone = platform === 'iphone'
    const zoom = ref(null)
    const panel = ref(null)
    const title = ref(null)
    const pairing = ref(null)
    const label = ref('iPhone')
    const replacing = ref(null)
    const busy = ref(false)
    const error = ref('')
    const copied = ref(false)
    const reveal = ref(false)
    const now = ref(Date.now())
    const step = ref(1)
    const open = ref(false)
    const viewId = ref(0)
    let tick
    let initialized = false
    const secondsLeft = computed(() =>
      pairing.value
        ? Math.max(0, Math.ceil((Date.parse(pairing.value.expiresAt) - now.value) / 1000))
        : 0,
    )
    const remaining = computed(
      () =>
        Math.floor(secondsLeft.value / 60) + ':' + String(secondsLeft.value % 60).padStart(2, '0'),
    )
    const canPair = computed(() =>
      Boolean(props.status?.enabled && props.verified && authToken.value),
    )

    function clearCode() {
      window.clearInterval(tick)
      pairing.value = null
      copied.value = false
      reveal.value = false
    }

    function init() {
      if (initialized || (authToken.value && !props.status)) return
      const saved = loadSetupProgress(authEmail.value)?.guideStep
      const linked = ['received', 'tested'].includes(props.currentState)
      step.value = Number.isInteger(saved) && saved >= 1 && saved <= 6 ? saved : linked ? 6 : 1
      open.value = !linked || Boolean(props.status?.pairingId)
      initialized = true
    }
    watch(
      () => props.status,
      (status) => {
        init()
        if (pairing.value && status && status.pairingId !== pairing.value.id) {
          clearCode()
          replacing.value = null
        }
      },
      { immediate: true },
    )
    watch(authToken, () => {
      viewId.value++
      clearCode()
      initialized = false
      replacing.value = null
      label.value = 'iPhone'
      error.value = ''
      busy.value = false
      open.value = false
      step.value = 1
    })
    onMounted(async () => {
      if (!publicGuide) return
      try {
        const { default: QR } = await import('qrcode')
        qr.value = await QR.toDataURL(publicGuide, { width: 220, margin: 4 })
      } catch {
        qr.value = ''
      }
    })
    onBeforeUnmount(() => {
      viewId.value++
      clearCode()
    })

    async function navigate(n) {
      step.value = n
      error.value = ''
      reveal.value = false
      open.value = true
      if (authEmail.value) saveSetupProgress(authEmail.value, { guideStep: n })
      await nextTick()
      title.value?.focus({ preventScroll: true })
      panel.value?.scrollIntoView({ block: 'start' })
    }

    function rotate(device) {
      clearCode()
      replacing.value = device
      label.value = device.label
      navigate(2)
    }
    expose({ rotate })

    async function issue() {
      if (!canPair.value || busy.value) return
      const run = viewId.value
      busy.value = true
      error.value = ''
      try {
        const created = await api.issue(label.value, replacing.value?.id)
        if (run !== viewId.value) return
        clearCode()
        pairing.value = created
        now.value = Date.now()
        tick = window.setInterval(() => {
          now.value = Date.now()
          if (!secondsLeft.value) {
            clearCode()
            error.value = 'expired'
            emit('refresh')
          }
        }, 1000)
      } catch (err) {
        if (run === viewId.value) error.value = payErrorKey(err)
      } finally {
        if (run === viewId.value) busy.value = false
      }
    }
    async function copy() {
      const code = pairing.value?.code
      if (!code || !secondsLeft.value) return
      try {
        await navigator.clipboard.writeText(code)
        if (pairing.value?.code === code) copied.value = true
      } catch {
        if (pairing.value?.code === code) reveal.value = true
      }
    }
    async function cancelCode() {
      const id = pairing.value?.id || props.status?.pairingId
      if (!id || busy.value) return
      const run = viewId.value
      busy.value = true
      error.value = ''
      try {
        await api.cancel(id)
        if (run !== viewId.value) return
        clearCode()
        replacing.value = null
        emit('refresh')
      } catch (err) {
        if (run === viewId.value) error.value = payErrorKey(err)
      } finally {
        if (run === viewId.value) busy.value = false
      }
    }
    function onInstall() {
      if (authToken.value) api.installOpened().catch(() => {})
    }

    return () => (
      <section ref={bind(panel)} data-testid="autopay-guide" className="ap-panel ap-stack">
        <div className="ap-row">
          <h2>{t('guide')}</h2>
          {!open.value && (
            <button type="button" onClick={() => navigate(step.value)} className="ap-secondary">
              {t('openGuide')}
            </button>
          )}
        </div>
        {unref(platform) === 'android' && <p className="ap-notice">{t('android')}</p>}
        {Boolean(open.value) && (
          <>
            <div className="ap-steps">
              <span className="ap-caption">{t('guideProgress', { step: step.value })}</span>
              <div aria-hidden="true" className="ap-step-track">
                {each(6, (n) => (
                  <i key={n} className={cx({ past: n <= step.value })} />
                ))}
              </div>
            </div>
            <h3 ref={bind(title)} tabIndex={-1}>
              {t('s' + step.value)}
            </h3>
            <figure>
              <button
                type="button"
                aria-label={t('zoom') + ' · ' + t('s' + step.value)}
                onClick={() => zoom.value?.showModal()}
                className="ap-preview"
              >
                <AutoPayDiagram step={step.value} />
              </button>
              <figcaption className="ap-caption">{t('diagram')}</figcaption>
            </figure>
            <p>{t('d' + step.value)}</p>
            {step.value === 1 && (
              <>
                {phone && unref(installUrl) && props.status?.enabled ? (
                  <a
                    href={unref(installUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="autopay-install"
                    onClick={onInstall}
                    className="ap-cta"
                  >
                    {t('s1')}
                  </a>
                ) : !unref(installUrl) && unref(platform) !== 'android' ? (
                  <p className="ap-notice">{t('noLink')}</p>
                ) : null}
                {unref(platform) !== 'android' && <p className="ap-sub">{t('native')}</p>}
                {Boolean(qr.value) && (
                  <div className="ap-qr">
                    <img src={qr.value} width="112" height="112" alt={t('desktop')} />
                    <div>
                      <strong>{t('desktop')}</strong>
                      <small>{t('qrHint')}</small>
                    </div>
                  </div>
                )}
              </>
            )}
            {Boolean(step.value === 2 && unref(platform) !== 'android') && (
              <>
                {!authToken.value ? (
                  <p className="ap-notice">{t('guest')}</p>
                ) : !props.verified ? (
                  <>
                    <p>{t('needsEmail')}</p>
                    <button
                      type="button"
                      onClick={() => emit('needs-verification')}
                      className="ap-cta"
                    >
                      {t('verify')}
                    </button>
                  </>
                ) : canPair.value ? (
                  <>
                    {Boolean(replacing.value) && (
                      <p className="ap-notice">
                        {t('rotateHint', { name: replacing.value.label })}
                      </p>
                    )}
                    {!pairing.value ? (
                      <form onSubmit={prevent(issue)} className="ap-stack">
                        {Boolean(props.status?.pairingId) && (
                          <p className="ap-sub">{t('activeCode')}</p>
                        )}
                        <label>
                          {t('label')}
                          <Entry
                            value={label.value}
                            read={(text) => text.trim()}
                            onValue={(value) => {
                              label.value = value
                            }}
                            maxLength={40}
                            autoComplete="off"
                          />
                        </label>
                        <button
                          type="submit"
                          disabled={busy.value || props.checking}
                          data-testid="autopay-create-code"
                          className="ap-cta"
                        >
                          {t('generate')}
                        </button>
                      </form>
                    ) : (
                      <div data-testid="autopay-pairing" className="ap-stack">
                        <p className="ap-notice">{t('expires', { time: remaining.value })}</p>
                        <button
                          type="button"
                          disabled={!secondsLeft.value}
                          onClick={copy}
                          className="ap-cta"
                        >
                          {t('copy')}
                        </button>
                        {Boolean(copied.value) && (
                          <span role="status" className="ap-sub">
                            {t('copied')}
                          </span>
                        )}
                        {Boolean(reveal.value) && (
                          <label>
                            {t('copyManual')}{' '}
                            <input
                              value={pairing.value.code}
                              type="text"
                              aria-label={t('code')}
                              readOnly
                              autoComplete="off"
                              autoCapitalize="off"
                              spellCheck="false"
                              onFocus={(event) => event.target.select()}
                            />
                          </label>
                        )}
                      </div>
                    )}
                    {Boolean(pairing.value || props.status?.pairingId) && (
                      <button type="button" disabled={busy.value} onClick={cancelCode}>
                        {t('cancelCode')}
                      </button>
                    )}
                  </>
                ) : null}
              </>
            )}
            {Boolean(phone && step.value > 1) && (
              <a href="shortcuts://" className="ap-secondary">
                {t('openShortcuts')}
              </a>
            )}
            {Boolean((step.value === 2 || step.value === 6) && authToken.value) && (
              <>
                {Boolean(props.currentState) && (
                  <p role="status" className="ap-sub">
                    {t(props.currentState)}
                  </p>
                )}
                <button
                  type="button"
                  disabled={props.checking || busy.value}
                  onClick={() => emit('refresh')}
                  className="ap-secondary"
                >
                  <Icon name="replay" />
                  {t('check')}
                </button>
              </>
            )}
            {Boolean(error.value) && (
              <p role="alert" className="ap-error">
                {t(error.value)}
              </p>
            )}
            <div className="ap-row">
              {step.value > 1 ? (
                <button
                  type="button"
                  disabled={busy.value}
                  onClick={() => navigate(step.value - 1)}
                >
                  {t('previous')}
                </button>
              ) : (
                <button type="button" onClick={() => emit('back')}>
                  {t('later')}
                </button>
              )}
              {step.value < 6 ? (
                <button
                  type="button"
                  disabled={busy.value}
                  data-testid="autopay-next"
                  onClick={() => navigate(step.value + 1)}
                  className="ap-cta"
                >
                  {t('next')}
                  <Icon name="arrow" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    open.value = false
                  }}
                  className="ap-cta"
                >
                  {t('close')}
                </button>
              )}
            </div>
            <dialog ref={bind(zoom)} className="ap-dialog">
              <AutoPayDiagram step={step.value} className="ap-large" />
              <button
                type="button"
                autoFocus
                onClick={() => zoom.value?.close()}
                className="ap-close"
              >
                {t('close')}
              </button>
            </dialog>
          </>
        )}
        {Boolean(unref(videoUrl)) && (
          <a href={unref(videoUrl)} target="_blank" rel="noreferrer noopener">
            {t('video')}
          </a>
        )}
      </section>
    )
  },
  {
    name: 'AutoPayGuide',
    props: { status: undefined, verified: false, checking: false, currentState: undefined },
  },
)
