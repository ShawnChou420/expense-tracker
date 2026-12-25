import { Entry, component, each, onBeforeUnmount, onMounted, prevent } from '../../lib/component.js'
import { computed, ref, watch } from '../../lib/state.js'
import { Icon, showConfirmDialog } from '../../ui/index.js'
import { authToken } from '../../services/authSession.js'
import { amountsHidden } from '../../services/amountPrivacy.js'
import { expenseCategoryLabel } from '../../i18n/labels.js'
import { autoPayRepository as api } from '../../repositories/autoPayRepository.js'
import {
  AUTO_PAY_CURRENCIES,
  REVIEW_CATEGORIES,
  confirmationBody,
  reviewDraft,
  payErrorKey,
} from '../../domain/autoPay.js'
import { t } from './text.js'
import './autopay.css'
import { currentLocale } from '../../i18n/index.js'
import './AutoPayInbox.scoped.css'

export const AutoPayInbox = component(
  (props, { emit, expose }) => {
    const result = ref(null)
    const loading = ref(false)
    const busy = ref(false)
    const error = ref('')
    const feedback = ref('')
    const review = ref(null)
    const draft = ref(null)
    const offset = ref(0)
    const pending = computed(() => result.value?.pendingCount || 0)
    const items = computed(() => result.value?.items || [])
    const recent = computed(() => result.value?.recent || [])
    const body = computed(() => draft.value && confirmationBody(draft.value))
    let epoch = 0

    function money(cents, currency) {
      if (!Number.isSafeInteger(cents) || amountsHidden.value) return '•••'
      if (!AUTO_PAY_CURRENCIES.includes(currency)) return t(currency ? 'whyFOREIGN' : 'whyCURRENCY')
      return new Intl.NumberFormat(currentLocale(), {
        style: 'currency',
        currency,
        currencyDisplay: 'code',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(cents / 100)
    }

    function cancel() {
      review.value = null
      draft.value = null
    }
    function start(item) {
      review.value = item
      draft.value = reviewDraft(item)
      feedback.value = ''
      error.value = ''
    }

    async function refresh(page = offset.value) {
      if (!authToken.value || busy.value) return
      const generation = ++epoch
      loading.value = true
      error.value = ''
      try {
        const data = await api.inbox(page, props.compact)
        if (generation !== epoch) return
        if (!props.compact && page > 0 && !data.items.length) return refresh(0)
        result.value = data
        offset.value = page
        if (review.value && !data.items?.some((i) => i.id === review.value.id)) cancel()
      } catch (err) {
        if (generation === epoch) error.value = payErrorKey(err)
      } finally {
        if (generation === epoch) loading.value = false
      }
    }
    expose({ refresh })

    async function decide(item, choice) {
      if (busy.value || loading.value || amountsHidden.value) return
      const generation = epoch
      busy.value = true
      error.value = ''
      feedback.value = ''
      try {
        if (choice !== 'confirm') {
          const action = choice === 'undo' ? 'undo' : 'discard'
          const consent = await showConfirmDialog({
            title: t(action),
            message: t(action + 'Prompt'),
            confirmButtonText: t(action),
            cancelButtonText: t('cancel'),
          })
            .then(() => true)
            .catch(() => false)
          if (!consent || generation !== epoch) return
        }
        if (choice === 'confirm') {
          if (!body.value) {
            error.value = 'invalid'
            return
          }
          await api.confirm(item.id, body.value)
        } else if (choice === 'undo') await api.undo(item.id)
        else await api.dismiss(item.id)
        if (generation !== epoch) return
        cancel()
        feedback.value = choice === 'confirm' ? 'booked' : choice === 'undo' ? 'undone' : 'skipped'
        busy.value = false
        emit('changed')
        await refresh()
      } catch (err) {
        if (generation === epoch) error.value = payErrorKey(err)
      } finally {
        if (generation === epoch) busy.value = false
      }
    }
    function visible() {
      if (document.visibilityState === 'visible' && !review.value) refresh()
    }
    watch(
      authToken,
      () => {
        epoch++
        cancel()
        busy.value = false
        loading.value = false
        result.value = null
        feedback.value = ''
        error.value = ''
        refresh(0)
      },
      { immediate: true },
    )
    watch(amountsHidden, (hidden) => {
      if (hidden) cancel()
    })
    onMounted(() => document.addEventListener('visibilitychange', visible))
    onBeforeUnmount(() => {
      epoch++
      document.removeEventListener('visibilitychange', visible)
    })

    return () =>
      Boolean(authToken.value && (!props.compact || pending.value)) && (
        <section data-testid="autopay-inbox" className="et-pay ap-inbox">
          {props.compact ? (
            <button type="button" onClick={() => emit('open')} className="ap-summary ap-secondary">
              <Icon name="envelop-o" />
              <span className="ap-grow">{t('count', { count: pending.value })}</span>
              <Icon name="arrow" />
            </button>
          ) : (
            <div className="ap-panel ap-stack">
              <div className="ap-row">
                <h2>{t('inbox')}</h2>
                <button
                  type="button"
                  aria-label={t('refresh')}
                  disabled={loading.value || busy.value}
                  onClick={() => refresh()}
                  className="ap-icon"
                >
                  <Icon name="replay" />
                </button>
              </div>
              {error.value ? (
                <p role="alert" className="ap-error">
                  {t(error.value)}{' '}
                  <button type="button" onClick={() => refresh()}>
                    {t('retry')}
                  </button>
                </p>
              ) : feedback.value ? (
                <p role="status" className="ap-notice">
                  {t(feedback.value)}
                </p>
              ) : null}
              {Boolean(loading.value && !result.value) && (
                <p role="status" className="ap-sub">
                  {t('loading')}
                </p>
              )}
              {Boolean(result.value) && (
                <>
                  {pending.value ? (
                    <div>
                      <strong>{t('count', { count: pending.value })}</strong>
                      <small>{t('excluded')}</small>
                    </div>
                  ) : !recent.value.length ? (
                    <p className="ap-sub">{t('empty')}</p>
                  ) : null}
                  {amountsHidden.value && (pending.value || recent.value.length) ? (
                    <p className="ap-private">{t('private')}</p>
                  ) : (
                    <>
                      {Boolean(items.value.length) && (
                        <ul>
                          {each(items.value, (item) => (
                            <li key={item.id} className="ap-line ap-stack">
                              <div>
                                <div className="ap-row">
                                  <strong>{item.merchant || t('unknown')}</strong>
                                  <span className="ap-numeric">
                                    {item.amountMinor
                                      ? money(item.amountMinor, item.currency)
                                      : t('whyAMOUNT')}
                                  </span>
                                </div>
                                <small>
                                  {item.date} · {t('why' + item.reason)}
                                </small>
                              </div>
                              {review.value?.id === item.id ? (
                                <form
                                  data-testid="autopay-review"
                                  onSubmit={prevent(() => decide(item, 'confirm'))}
                                  className="ap-stack"
                                >
                                  {Boolean(
                                    item.currency && !AUTO_PAY_CURRENCIES.includes(item.currency),
                                  ) && (
                                    <p className="ap-notice">
                                      {t('unsupported', { code: item.currency })}
                                    </p>
                                  )}
                                  <label>
                                    {t('date')}
                                    <input
                                      value={draft.value.date ?? ''}
                                      onChange={(event) => {
                                        draft.value.date = event.target.value
                                      }}
                                      type="date"
                                      min="2000-01-01"
                                      max="2100-12-31"
                                      required
                                    />
                                  </label>
                                  <div className="ap-amount">
                                    <label>
                                      {t('amount')}
                                      <input
                                        value={draft.value.amount ?? ''}
                                        onChange={(event) => {
                                          draft.value.amount = event.target.value
                                        }}
                                        type="text"
                                        inputMode="decimal"
                                        autoComplete="off"
                                        maxLength={10}
                                        placeholder="0.00"
                                        required
                                      />
                                    </label>
                                    <label>
                                      {t('currency')}
                                      <select
                                        value={draft.value.currency ?? ''}
                                        onChange={(event) => {
                                          draft.value.currency = event.target.value
                                          if (
                                            item.currency &&
                                            item.currency !== draft.value.currency
                                          )
                                            draft.value.amount = ''
                                        }}
                                        required
                                      >
                                        <option value="" disabled>
                                          {t('choose')}
                                        </option>
                                        {each(AUTO_PAY_CURRENCIES, (code) => (
                                          <option key={code} value={code}>
                                            {code}
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                  </div>
                                  {Boolean(
                                    draft.value.currency && draft.value.currency !== 'AUD',
                                  ) && <small>{t('foreignHint')}</small>}
                                  <label>
                                    {t('merchant')}
                                    <Entry
                                      value={draft.value.merchant}
                                      read={(text) => text.trim()}
                                      onValue={(value) => {
                                        draft.value.merchant = value
                                      }}
                                      type="text"
                                      autoComplete="off"
                                      maxLength={120}
                                    />
                                  </label>
                                  <label className="ap-check">
                                    <input
                                      checked={Boolean(draft.value.refund)}
                                      onChange={(event) => {
                                        draft.value.refund = event.target.checked
                                      }}
                                      type="checkbox"
                                    />
                                    {t('refund')}
                                  </label>
                                  {!draft.value.refund && (
                                    <label>
                                      {t('category')}
                                      <select
                                        value={draft.value.category ?? ''}
                                        onChange={(event) => {
                                          draft.value.category = event.target.value
                                        }}
                                      >
                                        {each(REVIEW_CATEGORIES, (code) => (
                                          <option key={code} value={code}>
                                            {expenseCategoryLabel(code)}
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                  )}
                                  {Boolean(draft.value.merchant && !draft.value.refund) && (
                                    <label className="ap-check">
                                      <input
                                        checked={Boolean(draft.value.remember)}
                                        onChange={(event) => {
                                          draft.value.remember = event.target.checked
                                        }}
                                        type="checkbox"
                                      />
                                      {t('remember')}
                                    </label>
                                  )}
                                  {!body.value && <small>{t('invalid')}</small>}
                                  <div className="ap-row">
                                    <button type="button" disabled={busy.value} onClick={cancel}>
                                      {t('cancel')}
                                    </button>
                                    <button
                                      type="submit"
                                      disabled={!body.value || busy.value || loading.value}
                                      className="ap-cta"
                                    >
                                      {t(item.reason === 'DUPLICATE' ? 'keepBoth' : 'book')}
                                    </button>
                                  </div>
                                </form>
                              ) : !review.value ? (
                                <div className="ap-row">
                                  <button
                                    type="button"
                                    disabled={busy.value || loading.value}
                                    onClick={() => decide(item, 'dismiss')}
                                  >
                                    {t('discard')}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy.value || loading.value}
                                    data-testid="autopay-open-review"
                                    onClick={() => start(item)}
                                    className="ap-secondary"
                                  >
                                    {t('action')}
                                  </button>
                                </div>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      )}
                      {Boolean(pending.value > 20 && !review.value) && (
                        <div className="ap-row">
                          <button
                            type="button"
                            disabled={offset.value === 0 || loading.value || busy.value}
                            onClick={() => refresh(offset.value - 20)}
                          >
                            {t('prev')}
                          </button>
                          <button
                            type="button"
                            disabled={
                              offset.value + 20 >= pending.value || loading.value || busy.value
                            }
                            onClick={() => refresh(offset.value + 20)}
                          >
                            {t('more')}
                          </button>
                        </div>
                      )}
                      {Boolean(recent.value.length) && (
                        <>
                          <h3>{t('recent')}</h3>
                          {Boolean(Number.isSafeInteger(props.weeklyBudgetRemainingCents)) && (
                            <p className="ap-sub">
                              {t('remaining', {
                                amount: money(props.weeklyBudgetRemainingCents, 'AUD'),
                              })}
                            </p>
                          )}
                          <ul>
                            {each(recent.value, (item) => (
                              <li key={item.id} className="ap-line">
                                <div className="ap-row">
                                  <strong>{item.merchant}</strong>
                                  <span className="ap-numeric">
                                    {item.refund ? '+' : '−'}
                                    {money(item.amountMinor, item.currency)}
                                  </span>
                                </div>
                                <div className="ap-row">
                                  <small>{item.date}</small>
                                  {item.canUndo ? (
                                    <button
                                      type="button"
                                      disabled={busy.value || loading.value || !!review.value}
                                      onClick={() => decide(item, 'undo')}
                                    >
                                      {t('undo')}
                                    </button>
                                  ) : (
                                    <small>{t('editLedger')}</small>
                                  )}
                                </div>
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </section>
      )
  },
  { name: 'AutoPayInbox', props: { compact: true, weeklyBudgetRemainingCents: null } },
)
