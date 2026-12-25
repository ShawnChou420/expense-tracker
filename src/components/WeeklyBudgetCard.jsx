import { component, cx, each, prevent, shown, useId } from '../lib/component.js'
import { computed, ref, unref, watch } from '../lib/state.js'
import { Button, Icon } from '../ui/index.js'
import { formatDateRange, formatMonthDay } from '../i18n/format.js'
import { WEEKLY_BUDGET } from '../domain/weeklyBudget.js'
import { parseQuickMoney } from '../domain/quickEstimate.js'
import { privateText } from '../services/amountPrivacy.js'
import { t } from '../i18n/index.js'
import './WeeklyBudgetCard.scoped.css'

export const WeeklyBudgetCard = component(
  (props, { emit }) => {
    // 首頁「本週生活費」：每週預算、已花、剩餘與本週納入預算的明細。
    // 一律以 AUD 計算與顯示（不跟著首頁顯示幣別換算），計算口徑見 domain/weeklyBudget.js。

    const money = (/** @type {number} */ cents) => {
      const text = `A$${(cents / 100).toLocaleString('en-AU', {
        minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
        maximumFractionDigits: 2,
      })}`
      return privateText(text)
    }

    const editing = ref(false)
    const amountText = ref('')
    const amountError = ref(false)
    const saving = ref(false)
    const detailsOpen = ref(false)
    const detailsId = useId()

    function startEdit() {
      amountText.value = ((props.budgetCents ?? WEEKLY_BUDGET.suggestedCents) / 100).toFixed(2)
      amountError.value = false
      editing.value = true
    }
    watch(
      () => props.budgetCents,
      () => {
        if (!saving.value) editing.value = false
      },
    )
    async function submit(/** @type {boolean} */ disable = false) {
      let cents = null
      if (!disable) {
        cents = parseQuickMoney(amountText.value, {
          minCents: 0,
          maxCents: Number.MAX_SAFE_INTEGER,
        })
        amountError.value =
          cents === null || cents < WEEKLY_BUDGET.minCents || cents > WEEKLY_BUDGET.maxCents
        if (amountError.value) return
      }
      saving.value = true
      try {
        await props.saveBudget(cents)
        editing.value = false
      } catch {
        // 錯誤訊息由父層提示；留在表單保留輸入
      } finally {
        saving.value = false
      }
    }

    const statusText = computed(() => {
      const summary = props.summary
      if (!summary) return ''
      if (summary.status === 'over')
        return t('weeklyBudget.over', { amount: money(summary.overCents) })
      if (summary.status === 'reached') return t('weeklyBudget.reached')
      if (summary.status === 'warning') return t('weeklyBudget.warning')
      return ''
    })
    const periodLabel = computed(() => (props.range ? formatDateRange(props.range) : ''))

    return () => (
      <section
        aria-labelledby="weekly-budget-title"
        className={cx('budget-card', props.summary ? `is-${props.summary.status}` : '')}
      >
        <header className="budget-card__header">
          <h2 id="weekly-budget-title">{t('weeklyBudget.title')}</h2>
          {Boolean(periodLabel.value) && (
            <span className="budget-card__period">{periodLabel.value}</span>
          )}
        </header>
        {/* 設定／編輯預算：同一張卡內切換，不另開彈窗 */}
        {editing.value ? (
          <form onSubmit={prevent(() => submit(false))} className="budget-card__form">
            <label htmlFor="weekly-budget-amount">{t('weeklyBudget.amountLabel')}</label>
            <div className="budget-card__input">
              <span aria-hidden="true">A$</span>
              <input
                id="weekly-budget-amount"
                value={amountText.value ?? ''}
                onChange={(event) => {
                  amountText.value = event.target.value
                }}
                inputMode="decimal"
                autoComplete="off"
                enterKeyHint="done"
                aria-invalid={amountError.value}
                aria-describedby="weekly-budget-hint"
              />
            </div>
            <p
              id="weekly-budget-hint"
              className={cx('budget-card__hint', { 'is-error': amountError.value })}
            >
              {amountError.value ? t('weeklyBudget.rangeError') : t('weeklyBudget.setBody')}
            </p>
            <div className="budget-card__actions">
              <Button type="primary" size="small" round nativeType="submit" loading={saving.value}>
                {t('common.save')}
              </Button>
              <Button
                size="small"
                round
                plain
                disabled={saving.value}
                onClick={() => {
                  editing.value = false
                }}
              >
                {t('common.cancel')}
              </Button>
              {props.budgetCents !== null && (
                <button
                  type="button"
                  disabled={saving.value}
                  onClick={() => submit(true)}
                  className="budget-card__link budget-card__link--danger"
                >
                  {t('weeklyBudget.disable')}
                </button>
              )}
            </div>
          </form>
        ) : !props.loaded ? (
          <>
            {props.loadFailed ? (
              <p role="alert" className="budget-card__notice">
                {t('weeklyBudget.loadFailed')}{' '}
                <button type="button" onClick={() => emit('retry')} className="budget-card__link">
                  {t('common.retry')}
                </button>
              </p>
            ) : (
              <p aria-live="polite" className="budget-card__muted">
                {t('weeklyBudget.loading')}
              </p>
            )}
          </>
        ) : props.budgetCents === null ? (
          <>
            <p className="budget-card__muted">{t('weeklyBudget.setBody')}</p>
            <Button type="primary" size="small" round icon="balance-o" onClick={startEdit}>
              {t('weeklyBudget.setTitle')}
            </Button>
          </>
        ) : props.summary ? (
          <>
            <p aria-live="polite" className="budget-card__headline">
              {props.summary.status === 'over' ? (
                <>{t('weeklyBudget.over', { amount: money(props.summary.overCents) })}</>
              ) : (
                <>{t('weeklyBudget.remaining', { amount: money(props.summary.remainingCents) })}</>
              )}
            </p>
            <p className="budget-card__sub">
              {t('weeklyBudget.spentOfBudget', {
                spent: money(props.summary.spentCents),
                budget: money(props.summary.budgetCents),
              })}{' '}
              <span className="budget-card__percent">{props.summary.percent}%</span>
            </p>
            <div
              role="progressbar"
              aria-valuenow={props.summary.percent}
              aria-valuemin="0"
              aria-valuemax="100"
              aria-valuetext={`${props.summary.percent}%`}
              aria-label={t('weeklyBudget.title')}
              className="budget-card__bar"
            >
              <span style={{ width: `${props.summary.barPercent}%` }} />
            </div>
            {Boolean(statusText.value && props.summary.status !== 'over') && (
              <p className="budget-card__status">
                <Icon name="warning-o" aria-hidden="true" /> {statusText.value}
              </p>
            )}
            {props.summary.remainingCents > 0 && (
              <p className="budget-card__muted">
                {t('weeklyBudget.daily', {
                  days: props.summary.daysLeft,
                  amount: money(props.summary.dailyAllowanceCents),
                })}
              </p>
            )}
            <p className="budget-card__muted budget-card__small">
              {t('weeklyBudget.excludesNote')}
            </p>
            {Boolean(props.stale) && (
              <p role="status" className="budget-card__notice">
                {t('weeklyBudget.refreshFailed')}{' '}
                <button type="button" onClick={() => emit('retry')} className="budget-card__link">
                  {t('common.retry')}
                </button>
              </p>
            )}
            {Boolean(props.partial) && (
              <p className="budget-card__notice">{t('weeklyBudget.partial')}</p>
            )}
            {Boolean(props.missingConversionCount) && (
              <p className="budget-card__notice">
                {t('weeklyBudget.missingConversion', { count: props.missingConversionCount })}
              </p>
            )}
            {Boolean(props.summary.reviewCount) && (
              <p className="budget-card__muted budget-card__small">
                {t('weeklyBudget.reviewHint', { count: props.summary.reviewCount })}
              </p>
            )}
            <div className="budget-card__actions">
              <Button
                type="primary"
                size="small"
                round
                icon="plus"
                onClick={() => emit('add-expense')}
              >
                {t('weeklyBudget.addExpense')}
              </Button>
              <button
                type="button"
                aria-expanded={detailsOpen.value}
                aria-controls={unref(detailsId)}
                onClick={() => {
                  detailsOpen.value = !detailsOpen.value
                }}
                className="budget-card__link"
              >
                {detailsOpen.value ? t('weeklyBudget.hideDetails') : t('weeklyBudget.viewDetails')}
              </button>
              <button type="button" onClick={startEdit} className="budget-card__link">
                {t('weeklyBudget.edit')}
              </button>
            </div>
            <div
              id={unref(detailsId)}
              className="budget-card__lines"
              style={shown(detailsOpen.value)}
            >
              {Boolean(detailsOpen.value) && (
                <>
                  {!props.lines.length ? (
                    <p className="budget-card__muted">{t('weeklyBudget.noLines')}</p>
                  ) : (
                    <ul>
                      {each(props.lines, (line) => (
                        <li key={line.key}>
                          <button type="button" onClick={() => emit('open-line', line)}>
                            <span className="budget-card__line-date">
                              {formatMonthDay(line.date)}
                            </span>
                            <span className="budget-card__line-title">
                              {line.title || t(`expenseCategories.${line.category}`)}{' '}
                              {Boolean(line.needsReview) && (
                                <small className="budget-card__review">
                                  {t('weeklyBudget.needsReview')}
                                </small>
                              )}
                              {Boolean(line.currency) && <small>{line.currency}</small>}
                            </span>
                            <span className="budget-card__line-amount">
                              −{money(line.amountCents)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="budget-card__muted budget-card__small">
                    {t('weeklyBudget.excludedDetail')}
                  </p>
                </>
              )}
            </div>
          </>
        ) : null}
      </section>
    )
  },
  {
    name: 'WeeklyBudgetCard',
    props: {
      budgetCents: null,
      loaded: false,
      loadFailed: false,
      stale: false,
      partial: false,
      summary: null,
      lines: [],
      missingConversionCount: 0,
      range: null,
      saveBudget: undefined,
    },
  },
)
