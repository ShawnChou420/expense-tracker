import { bind, component, cx, onBeforeUnmount, onMounted } from '../lib/component.js'
import { ref, watch } from '../lib/state.js'
import { renderGoogleButton } from '../services/googleIdentity.js'
import { t, currentLocale } from '../i18n/index.js'
import './GoogleSignInButton.scoped.css'

export const GoogleSignInButton = component(
  (props, { emit }) => {
    const host = ref(null)
    const width = ref(0)
    const failed = ref(false)
    const retry = ref(0)
    let observer

    function measure() {
      width.value = Math.min(host.value?.clientWidth || 0, 400)
    }
    onMounted(() => {
      measure()
      observer = new ResizeObserver(measure)
      observer.observe(host.value)
    })
    onBeforeUnmount(() => observer?.disconnect())

    watch(
      [width, currentLocale, () => props.clientId, () => props.disabled, retry],
      async (_, __, onCleanup) => {
        const element = host.value
        if (!element || !width.value || props.disabled || !props.clientId) return
        const controller = new AbortController()
        const { signal } = controller
        onCleanup(() => controller.abort())
        failed.value = false
        function fail() {
          if (signal.aborted) return
          element.replaceChildren()
          failed.value = true
          emit('error')
        }
        try {
          await renderGoogleButton(element, {
            clientId: props.clientId,
            width: width.value,
            locale: currentLocale(),
            signal,
            onError: fail,
            onCredential(credential) {
              if (!signal.aborted && !props.disabled) emit('credential', credential)
            },
          })
        } catch {
          fail()
        }
      },
      { flush: 'post' },
    )

    return () => (
      <div inert={props.disabled} aria-disabled={props.disabled} className="google-button">
        <div ref={bind(host)} className={cx('google-button__host', { 'is-empty': failed.value })} />
        {Boolean(failed.value) && (
          <div role="status" className="google-button__problem">
            <span>{t('auth.googleUnavailable')}</span>
            <button type="button" disabled={props.disabled} onClick={() => retry.value++}>
              {t('common.retry')}
            </button>
          </div>
        )}
      </div>
    )
  },
  { name: 'GoogleSignInButton', props: { clientId: undefined, disabled: false } },
)
