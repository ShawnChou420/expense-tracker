import { bind, component, each, onBeforeUnmount, onMounted } from '../../lib/component.js'
import { computed, ref, watch } from '../../lib/state.js'
import { Icon, showConfirmDialog } from '../../ui/index.js'
import { authToken } from '../../services/authSession.js'
import { amountsHidden } from '../../services/amountPrivacy.js'
import { accountRepository } from '../../repositories/accountRepository.js'
import { merchantRuleRepository } from '../../repositories/appRepositories.js'
import { autoPayRepository as api } from '../../repositories/autoPayRepository.js'
import { expenseCategoryLabel } from '../../i18n/labels.js'
import { deviceState, payErrorKey } from '../../domain/autoPay.js'
import { t } from './text.js'
import { AutoPayGuide } from './AutoPayGuide.jsx'
import { AutoPayInbox } from './AutoPayInbox.jsx'
import './autopay.css'
import { currentLocale } from '../../i18n/index.js'
import './AutoPayPage.scoped.css'

export const AutoPayPage = component(
  (props, { emit }) => {
    const status = ref(null)
    const error = ref('')
    const notice = ref('')
    const busy = ref(false)
    const loading = ref(false)
    const rules = ref(null)
    const inbox = ref(null)
    const guide = ref(null)
    const verified = computed(() => status.value?.verified ?? props.verified)
    const devices = computed(() => status.value?.devices || [])
    const active = computed(() => devices.value.filter((item) => !item.revokedAt && !item.expired))
    const past = computed(() => devices.value.filter((item) => item.revokedAt || item.expired))
    const current = computed(() =>
      active.value.length
        ? deviceState(active.value[0])
        : past.value.length
          ? deviceState(past.value[0])
          : 'notLinked',
    )
    const hasEntries = computed(
      () => status.value?.pendingCount > 0 || devices.value.some((item) => item.firstEventAt),
    )
    let generation = 0

    function time(value) {
      return new Intl.DateTimeFormat(currentLocale(), {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(value))
    }
    async function load(withInbox = false) {
      if (!authToken.value || loading.value || busy.value) return
      const request = ++generation
      if (withInbox) inbox.value?.refresh()
      error.value = ''
      loading.value = true
      try {
        const next = await api.status()
        if (request === generation) status.value = next
      } catch (err) {
        if (request === generation) error.value = payErrorKey(err)
      } finally {
        if (request === generation) loading.value = false
      }
    }
    function notify() {
      emit('changed')
      load()
    }
    async function update(action, item) {
      if (busy.value || loading.value) return
      const request = generation
      busy.value = true
      error.value = ''
      notice.value = ''
      try {
        const direct = action === 'direct'
        if (!direct || !item.directBook) {
          const name = action === 'legacy' ? t('legacy') : item.label
          const ok = await showConfirmDialog({
            title: direct ? t('direct') : t('revoke'),
            message: direct ? t('directHint') : t('revokePrompt', { name }),
            confirmButtonText: direct ? t('next') : t('revoke'),
            cancelButtonText: t('cancel'),
          })
            .then(() => true)
            .catch(() => false)
          if (!ok || request !== generation) return
        }
        if (direct) await api.direct(item.id, !item.directBook)
        else if (action === 'legacy') await accountRepository.revokeQuickEntryKey()
        else await api.revoke(item.id)
        if (request !== generation) return
        if (!direct) notice.value = action === 'legacy' ? 'legacyDone' : 'revokeDone'
        busy.value = false
        notify()
      } catch (err) {
        if (request === generation) error.value = payErrorKey(err)
      } finally {
        if (request === generation) busy.value = false
      }
    }

    async function readRules(event) {
      if (!event.target.open || rules.value || !authToken.value) return
      const identity = authToken.value
      try {
        const data = await merchantRuleRepository.list()
        if (authToken.value === identity) rules.value = data
      } catch (err) {
        if (authToken.value === identity) error.value = payErrorKey(err)
      }
    }
    async function forget(rule) {
      if (busy.value) return
      const identity = authToken.value
      busy.value = true
      try {
        const ok = await showConfirmDialog({
          title: t('rules'),
          message: t('forgetRule', { name: rule.merchant }),
          confirmButtonText: t('remove'),
          cancelButtonText: t('cancel'),
        })
          .then(() => true)
          .catch(() => false)
        if (!ok || identity !== authToken.value) return
        await merchantRuleRepository.remove(rule.id)
        if (identity === authToken.value)
          rules.value = rules.value.filter((item) => item.id !== rule.id)
      } catch (err) {
        if (identity === authToken.value) error.value = payErrorKey(err)
      } finally {
        if (identity === authToken.value) busy.value = false
      }
    }
    function visible() {
      if (document.visibilityState === 'visible') load()
    }
    watch(
      authToken,
      () => {
        generation++
        status.value = null
        rules.value = null
        error.value = ''
        notice.value = ''
        loading.value = false
        busy.value = false
        load()
      },
      { immediate: true },
    )
    onMounted(() => document.addEventListener('visibilitychange', visible))
    onBeforeUnmount(() => {
      generation++
      document.removeEventListener('visibilitychange', visible)
    })

    return () => (
      <section data-testid="autopay-page" className="et-pay ap-page">
        <header className="ap-row">
          <button
            type="button"
            aria-label={t('back')}
            onClick={() => emit('back')}
            className="ap-icon"
          >
            <Icon name="arrow-left" />
          </button>
          <h1 className="ap-grow">ET AutoPay</h1>
          {Boolean(authToken.value) && (
            <button
              type="button"
              aria-label={t('refresh')}
              disabled={loading.value || busy.value}
              onClick={() => load(true)}
              className="ap-icon"
            >
              <Icon name="replay" />
            </button>
          )}
        </header>
        <div className="ap-intro">
          <h2>{t('title')}</h2>
          <p className="ap-sub">{t('intro')}</p>
          <div className="ap-row">
            {Boolean(status.value) && (
              <strong role="status" className="ap-state">
                {t(current.value)}
              </strong>
            )}
            <button type="button" onClick={() => emit('manual')} className="ap-secondary">
              <Icon name="plus" />
              {t('manual')}
            </button>
          </div>
        </div>
        {!authToken.value ? (
          <p className="ap-notice">{t('guest')}</p>
        ) : loading.value && !status.value ? (
          <p role="status" className="ap-sub">
            {t('loading')}
          </p>
        ) : status.value && !status.value.enabled ? (
          <p className="ap-notice">{t('paused')}</p>
        ) : status.value && !verified.value ? (
          <div className="ap-notice ap-row">
            <span>{t('needsEmail')}</span>
            <button type="button" onClick={() => emit('needs-verification')} className="ap-cta">
              {t('verify')}
            </button>
          </div>
        ) : null}
        {Boolean(error.value) && (
          <p role="alert" className="ap-error">
            {t(error.value)}{' '}
            <button type="button" onClick={() => load(true)}>
              {t('retry')}
            </button>
          </p>
        )}
        {Boolean(notice.value) && (
          <p role="status" className="ap-notice">
            {t(notice.value)}
          </p>
        )}
        {Boolean(authToken.value && hasEntries.value) && (
          <AutoPayInbox
            ref={bind(inbox)}
            compact={false}
            weeklyBudgetRemainingCents={props.weeklyBudgetRemainingCents}
            onChanged={notify}
          />
        )}
        {Boolean(status.value && (devices.value.length || status.value.legacyActive)) && (
          <section data-testid="autopay-devices" className="ap-panel ap-stack">
            <h2>{t('devices')}</h2>
            {Boolean(active.value.length) && (
              <ul>
                {each(active.value, (device) => (
                  <li key={device.id} className="ap-line">
                    <strong>{device.label}</strong>
                    <p>{t(deviceState(device))}</p>
                    {Boolean(device.testedAt) && (
                      <small>
                        {t('lastTest')} · {time(device.testedAt)}
                      </small>
                    )}
                    {Boolean(device.lastEventAt) && (
                      <small>
                        {t('lastEvent')} · {time(device.lastEventAt)}
                      </small>
                    )}
                    {Boolean(device.testedAt) && (
                      <>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={device.directBook}
                          disabled={
                            busy.value ||
                            loading.value ||
                            (!device.directBook && (!status.value.enabled || !verified.value))
                          }
                          onClick={() => update('direct', device)}
                          className="ap-switch"
                        >
                          <Icon name={device.directBook ? 'checked' : 'circle'} />
                          {t('direct')}
                        </button>
                        <small>{t('directHint')}</small>
                      </>
                    )}
                    <div className="ap-row">
                      {Boolean(verified.value && status.value.enabled && device.testedAt) && (
                        <button
                          type="button"
                          disabled={busy.value || loading.value}
                          onClick={() => guide.value?.rotate(device)}
                        >
                          {t('rotate')}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy.value || loading.value}
                        onClick={() => update('revoke', device)}
                        className="ap-danger"
                      >
                        {t('revoke')}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {Boolean(status.value.legacyActive) && (
              <div className="ap-line">
                <strong>{t('legacy')}</strong>
                <small>{t('legacyHint')}</small>
                <button
                  type="button"
                  disabled={busy.value || loading.value}
                  onClick={() => update('legacy')}
                  className="ap-danger"
                >
                  {t('revoke')}
                </button>
              </div>
            )}
            {Boolean(past.value.length) && (
              <details>
                <summary>{t('history')}</summary>
                <ul>
                  {each(past.value, (device) => (
                    <li key={device.id} className="ap-line">
                      <strong>{device.label}</strong> · {t(deviceState(device))}{' '}
                      <small>{time(device.revokedAt || device.pairedAt)}</small>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        )}
        <AutoPayGuide
          ref={bind(guide)}
          status={status.value}
          currentState={current.value}
          verified={verified.value}
          checking={loading.value || busy.value}
          onRefresh={() => load(true)}
          onBack={() => emit('back')}
          onNeedsVerification={() => emit('needs-verification')}
        />
        <section className="ap-panel">
          {Boolean(authToken.value && !amountsHidden.value) && (
            <details onToggle={readRules}>
              <summary>{t('rules')}</summary>
              {Boolean(rules.value && !rules.value.length) && <small>{t('noRules')}</small>}
              {Boolean(rules.value) && (
                <ul>
                  {each(rules.value, (rule) => (
                    <li key={rule.id} className="ap-line ap-row">
                      <span className="ap-grow">
                        {rule.merchant} · {expenseCategoryLabel(rule.category)}
                      </span>
                      <button
                        type="button"
                        aria-label={t('forgetRule', { name: rule.merchant })}
                        disabled={busy.value}
                        onClick={() => forget(rule)}
                        className="ap-danger"
                      >
                        {t('remove')}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </details>
          )}
          <h2>{t('faq')}</h2>
          {each(3, (n) => (
            <details key={n}>
              <summary>{t('q' + n)}</summary>
              <p className="ap-sub">{t('a' + n)}</p>
            </details>
          ))}
          <a
            href="https://support.apple.com/en-au/guide/shortcuts/apd690170742/ios"
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('apple')}
            <Icon name="share-o" />
          </a>
        </section>
        <p className="ap-sub">{t('privacy')}</p>
      </section>
    )
  },
  { name: 'AutoPayPage', props: { verified: false, weeklyBudgetRemainingCents: null } },
)
