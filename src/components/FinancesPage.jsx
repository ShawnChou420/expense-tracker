import { component, cx, each, onMounted, onUnmounted } from '../lib/component.js'
import { computed, ref, unref, watch } from '../lib/state.js'
import { ActionSheet, Button, Icon } from '../ui/index.js'
import { formatDateRange, formatMonthDay } from '../i18n/format.js'
import { expenseCategoryLabel, incomeCategoryLabel } from '../i18n/labels.js'
import { formatLocalDate, parseLocalDate } from '../domain/date.js'
import { getDashboardRange } from '../domain/dashboard.js'
import { formatCentsIn } from '../domain/displayCurrency.js'
import { privateText } from '../services/amountPrivacy.js'
import {
  FINANCE_FILTERS,
  filterFinanceItems,
  financeItemSign,
  getCustomRange,
  getFinanceItems,
  getFinanceSummary,
  groupFinanceItemsByDate,
} from '../domain/finances.js'
import { formatOriginalAmount } from '../domain/fx.js'
import {
  expenseRepository,
  financialEntryRepository,
  passengerRepository,
  salaryDepositRepository,
  subscribeToLedgerChanges,
  tripRepository,
} from '../repositories/appRepositories.js'
import { authToken } from '../services/authSession.js'
import { FinancialEntrySheet } from './FinancialEntrySheet.jsx'
import { t } from '../i18n/index.js'
import './FinancesPage.scoped.css'

export const FinancesPage = component(
  (props, { emit, expose }) => {
    // 收支頁（Expense Tracker 3.0）：收入、支出、車資、一般收入一起看。
    // 計算全部在 domain/finances.js；這裡只負責讀資料、篩選與顯示。
    // 已確認收入／已支付支出／實際差額 與 投資績效、待收款、預估薪資 分開，不互相加總。

    const today = formatLocalDate(new Date())
    const period = ref('week')
    const anchor = ref(today)
    const customStart = ref(today.slice(0, 8) + '01')
    const customEnd = ref(today)
    const filter = ref('ALL')

    const trips = ref([])
    const expenses = ref([])
    const passengers = ref([])
    const entries = ref([])
    /** @type {import('../lib/state.js').Ref<Array<any> | null>} */
    const salaryDeposits = ref(null)
    const loading = ref(false)
    const loadError = ref('')
    // 一般收入（financial_entry）讀不到時（例如後端還沒更新）：其他收支照常顯示，只提示這一項
    const entriesUnavailable = ref(false)

    const range = computed(() =>
      period.value === 'custom'
        ? getCustomRange(customStart.value, customEnd.value)
        : getDashboardRange(anchor.value, period.value),
    )
    const isCurrent = computed(
      () =>
        period.value === 'custom' ||
        range.value?.start === getDashboardRange(today, period.value)?.start,
    )

    function setPeriod(value) {
      period.value = value
      anchor.value = today
    }
    function movePeriod(direction) {
      const date = parseLocalDate(anchor.value)
      if (!date) return
      if (period.value === 'week') date.setDate(date.getDate() + direction * 7)
      else date.setMonth(date.getMonth() + direction, 1)
      anchor.value = formatLocalDate(date)
    }

    const passengerNames = computed(() =>
      Object.fromEntries(passengers.value.map((passenger) => [passenger.id, passenger.name])),
    )
    const sources = computed(() => ({
      range: range.value,
      expenses: expenses.value,
      trips: trips.value,
      salaryDeposits: salaryDeposits.value,
      entries: entries.value,
      workRecords: props.workRecords,
      passengerNames: passengerNames.value,
    }))
    const summary = computed(() => getFinanceSummary(sources.value))
    const items = computed(() => getFinanceItems(sources.value))
    const groups = computed(() =>
      groupFinanceItemsByDate(filterFinanceItems(items.value, filter.value)),
    )

    const money = (/** @type {number} */ cents) =>
      privateText(formatCentsIn(cents, props.displayCurrency))
    const signed = (/** @type {number} */ cents) =>
      `${cents > 0 ? '+' : cents < 0 ? '−' : ''}${money(Math.abs(cents))}`

    const filterLabels = computed(() => ({
      ALL: t('finances.page.filterAll'),
      INCOME: t('finances.page.filterIncome'),
      EXPENSE: t('finances.page.filterExpense'),
      FARE: t('finances.page.filterFare'),
    }))

    /** @param {any} item */
    function itemTitle(item) {
      if (item.sourceType === 'SALARY_DEPOSIT') return t('finances.page.salary')
      if (item.sourceType === 'TRIP_CHARGE')
        return item.title
          ? t('finances.page.fareOf', { name: item.title })
          : t('finances.page.fare')
      if (item.kind === 'TRANSFER') return item.title || t('finances.typeTransfer')
      if (item.title) return item.title
      if (item.sourceType === 'FINANCIAL_ENTRY' && item.detail?.entry?.type === 'INCOME')
        return incomeCategoryLabel(item.category)
      return expenseCategoryLabel(item.category)
    }
    /** @param {any} item */
    function itemSubtitle(item) {
      const parts = []
      if (item.sourceType === 'FINANCIAL_ENTRY') {
        const entry = item.detail?.entry
        // 沒有說明時標題就是分類，不再重複
        if (item.title && entry?.type === 'INCOME') parts.push(incomeCategoryLabel(entry.category))
        else if (item.title && entry?.type === 'EXPENSE')
          parts.push(expenseCategoryLabel(entry.category))
        if (entry?.currency !== 'AUD')
          parts.push(formatOriginalAmount(entry.amountMinor, entry.currency))
      } else if (item.sourceType === 'EXPENSE' && item.title) {
        parts.push(expenseCategoryLabel(item.category))
      }
      return parts.filter(Boolean).join(' · ')
    }
    /** @param {any} item */
    function itemBadge(item) {
      if (item.sourceType === 'TRIP_CHARGE') {
        if (item.status === 'UNPAID')
          return { text: t('finances.page.badgeUnpaid'), tone: 'pending' }
        if (item.status === 'PARTIAL')
          return {
            text: t('finances.page.badgePartial', { amount: money(item.detail.receivedCents) }),
            tone: 'pending',
          }
        return { text: t('finances.page.badgeReceived'), tone: 'done' }
      }
      if (item.audCents === null) return { text: t('finances.unconverted'), tone: 'warn' }
      if (item.kind === 'TRANSFER') return { text: t('finances.page.notCounted'), tone: 'muted' }
      if (item.kind === 'INVESTMENT') return { text: t('finances.page.investment'), tone: 'muted' }
      if (item.basis === 'PLANNED') return { text: t('finances.statusPlanned'), tone: 'pending' }
      if (item.category === 'REFUND') return { text: t('finances.page.notCounted'), tone: 'muted' }
      return null
    }
    /** @param {any} item */
    function itemAmount(item) {
      if (item.audCents === null)
        return formatOriginalAmount(item.original.amountMinor, item.original.currency)
      const sign = financeItemSign(item)
      return sign === 0 ? money(item.audCents) : signed(sign * item.audCents)
    }
    /** @param {any} item */
    function itemTone(item) {
      const sign = financeItemSign(item)
      if (item.audCents === null || sign === 0 || item.basis !== 'ACTUAL') return 'neutral'
      return sign > 0 ? 'income' : 'expense'
    }

    const sheet = ref({ show: false, entry: null, type: 'INCOME' })
    function openSheet(type = 'INCOME', entry = null) {
      sheet.value = { show: true, entry, type }
    }
    // 新增：先選類型。支出一律開支出頁的記帳表單（與日曆、Apple Pay 自動記帳同一種紀錄，澳幣）
    const showAddMenu = ref(false)
    const addActions = computed(() => [
      {
        id: 'expense',
        name: t('finances.page.addExpense'),
        subname: t('finances.page.addExpenseHint'),
      },
      {
        id: 'income',
        name: t('finances.page.addIncome'),
        subname: t('finances.page.addIncomeHint'),
      },
      {
        id: 'transfer',
        name: t('finances.page.addTransfer'),
        subname: t('finances.page.addTransferHint'),
      },
    ])
    /** @param {{ id: string }} action */
    function onAddSelect(action) {
      showAddMenu.value = false
      if (action.id === 'expense') emit('add-expense')
      else openSheet(action.id === 'transfer' ? 'TRANSFER' : 'INCOME')
    }
    /** @param {any} item */
    function openItem(item) {
      if (item.sourceType === 'FINANCIAL_ENTRY')
        openSheet(item.detail.entry.type, item.detail.entry)
      else if (item.sourceType === 'EXPENSE')
        emit('open-expense', { sourceId: item.sourceId, date: item.date })
      else if (item.sourceType === 'TRIP_CHARGE') emit('navigate', 'trips')
    }

    let seq = 0
    async function refresh() {
      const current = ++seq
      loading.value = true
      try {
        const [nextTrips, nextExpenses, nextPassengers, nextDeposits, nextEntries] =
          await Promise.all([
            tripRepository.list(),
            expenseRepository.list(),
            passengerRepository.list(),
            salaryDepositRepository.list().catch(() => null),
            financialEntryRepository.list().catch(() => null),
          ])
        if (current !== seq) return
        trips.value = nextTrips || []
        expenses.value = nextExpenses || []
        passengers.value = nextPassengers || []
        salaryDeposits.value = nextDeposits
        entries.value = nextEntries || []
        entriesUnavailable.value = nextEntries === null
        loadError.value = ''
      } catch (error) {
        if (current === seq) loadError.value = /** @type {Error} */ (error).message
      } finally {
        if (current === seq) loading.value = false
      }
    }

    let loaded = false
    watch(
      () => props.active,
      (active) => {
        if (active && !loaded) {
          loaded = true
          refresh()
        }
      },
      { immediate: true },
    )
    watch(authToken, () => {
      seq += 1
      trips.value = []
      expenses.value = []
      passengers.value = []
      entries.value = []
      salaryDeposits.value = null
      loaded = false
      if (props.active) {
        loaded = true
        refresh()
      }
    })
    let unsubscribe = () => {}
    onMounted(() => {
      unsubscribe = subscribeToLedgerChanges(() => {
        if (loaded) refresh()
      })
    })
    onUnmounted(() => unsubscribe())

    expose({ openSheet })

    return () => (
      <main data-testid="finances-page" className="finances-page app-page">
        <header className="app-page__header">
          <div>
            <h1>{t('finances.page.title')}</h1>
            <p>{t('finances.page.subtitle')}</p>
          </div>
          <Button
            type="primary"
            size="small"
            icon="plus"
            data-testid="finances-add"
            onClick={() => {
              showAddMenu.value = true
            }}
            className="finances-page__add"
          >
            {t('finances.page.add')}
          </Button>
        </header>
        <section aria-label={t('period.filterAria')} className="period app-page__card">
          <div className="period__modes">
            <button
              type="button"
              onClick={() => setPeriod('week')}
              className={cx({ selected: period.value === 'week' })}
            >
              {t('common.thisWeek')}
            </button>
            <button
              type="button"
              onClick={() => setPeriod('month')}
              className={cx({ selected: period.value === 'month' })}
            >
              {t('common.thisMonth')}
            </button>
            <button
              type="button"
              onClick={() => setPeriod('custom')}
              className={cx({ selected: period.value === 'custom' })}
            >
              {t('finances.page.custom')}
            </button>
          </div>
          {period.value !== 'custom' ? (
            <div className="period__nav">
              <button
                type="button"
                aria-label={t('period.previous')}
                onClick={() => movePeriod(-1)}
              >
                <Icon name="arrow-left" />
              </button>
              <strong>{formatDateRange(range.value)}</strong>
              <button type="button" aria-label={t('period.next')} onClick={() => movePeriod(1)}>
                <Icon name="arrow" />
              </button>
            </div>
          ) : (
            <div className="period__custom">
              <label>
                <span>{t('finances.page.from')}</span>
                <input
                  value={customStart.value ?? ''}
                  onChange={(event) => {
                    customStart.value = event.target.value
                  }}
                  type="date"
                />
              </label>
              <label>
                <span>{t('finances.page.to')}</span>
                <input
                  value={customEnd.value ?? ''}
                  onChange={(event) => {
                    customEnd.value = event.target.value
                  }}
                  type="date"
                />
              </label>
            </div>
          )}
          {!isCurrent.value && (
            <button
              type="button"
              onClick={() => {
                anchor.value = unref(today)
              }}
              className="period__reset"
            >
              {t('finances.page.backToCurrent')}
            </button>
          )}
          {!range.value && <p className="period__error">{t('finances.page.customInvalid')}</p>}
        </section>
        {loadError.value ? (
          <p className="finances-page__error">{loadError.value}</p>
        ) : entriesUnavailable.value ? (
          <p data-testid="finances-entries-unavailable" className="finances-page__error">
            {t('finances.page.entriesUnavailable')}
          </p>
        ) : null}
        <section data-testid="finances-actual" className="actual app-page__card">
          <div className="actual__net">
            <span>{t('finances.page.net')}</span>
            <strong className={cx(summary.value.netCents < 0 ? 'is-expense' : 'is-income')}>
              {signed(summary.value.netCents)}
            </strong>
            <small>{t('finances.page.netHint')}</small>
          </div>
          <div className="actual__split">
            <div>
              <span>{t('finances.page.confirmedIncome')}</span>
              <strong className="is-income">{money(summary.value.confirmedIncomeCents)}</strong>
            </div>
            <div>
              <span>{t('finances.page.paidExpense')}</span>
              <strong className="is-expense">{money(summary.value.paidExpenseCents)}</strong>
            </div>
          </div>
          {each(summary.value.unconverted, (item) => (
            <p key={item.currency} className="actual__note">
              {t('finances.page.unconvertedNote', {
                count: item.count,
                amount: formatOriginalAmount(item.amountMinor, item.currency),
              })}
            </p>
          ))}
        </section>
        <section aria-label={t('finances.page.separateAria')} className="side-cards">
          <div className="side-card app-page__card">
            <span>{t('finances.page.estimatedPay')}</span>
            <strong>{money(summary.value.estimatedPayCents)}</strong>
            <small>{t('finances.page.estimatedPayHint')}</small>
          </div>
          <div className="side-card app-page__card">
            <span>{t('finances.page.receivable')}</span>
            <strong>{money(summary.value.receivable.totalCents)}</strong>
            <small>
              {t('finances.page.receivableHint', {
                fare: money(summary.value.receivable.fareCents),
                planned: money(summary.value.receivable.plannedIncomeCents),
              })}
            </small>
          </div>
          <div className="side-card app-page__card">
            <span>{t('finances.page.investment')}</span>
            <strong className={cx(summary.value.investment.netCents < 0 ? 'is-expense' : '')}>
              {signed(summary.value.investment.netCents)}
            </strong>
            <small>
              {t('finances.page.investmentHint', {
                gain: money(summary.value.investment.gainCents),
                loss: money(summary.value.investment.lossCents),
              })}
            </small>
          </div>
          {Boolean(summary.value.refundCents || summary.value.transferCount) && (
            <div className="side-card app-page__card">
              <span>{t('finances.page.notCounted')}</span>
              <strong>{money(summary.value.refundCents)}</strong>
              <small>
                {t('finances.page.notCountedHint', {
                  refund: money(summary.value.refundCents),
                  count: summary.value.transferCount,
                })}
              </small>
            </div>
          )}
        </section>
        <div role="group" aria-label={t('finances.page.filterAria')} className="filters">
          {each(FINANCE_FILTERS, (id) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter.value === id}
              onClick={() => {
                filter.value = id
              }}
              className={cx({ selected: filter.value === id })}
            >
              {filterLabels.value[id]}
            </button>
          ))}
        </div>
        <div className="shortcuts">
          <button type="button" onClick={() => emit('navigate', 'expenses')}>
            <Icon name="records" /> {t('finances.page.openExpenses')}
          </button>
          <button type="button" onClick={() => emit('navigate', 'trips')}>
            <Icon name="logistics" /> {t('finances.page.openTrips')}
          </button>
          <button type="button" onClick={() => openSheet('TRANSFER')}>
            <Icon name="exchange" /> {t('finances.page.addTransfer')}
          </button>
        </div>
        {groups.value.length ? (
          <section data-testid="finances-list" className="list">
            {each(groups.value, (group) => (
              <div key={group.date} className="list__day">
                <h3>{formatMonthDay(group.date)}</h3>
                {each(group.items, (item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => openItem(item)}
                    className={cx('list__item app-page__card', {
                      'is-static': item.sourceType === 'SALARY_DEPOSIT',
                    })}
                  >
                    <span className="list__text">
                      <strong>{itemTitle(item)}</strong>
                      {Boolean(itemSubtitle(item)) && <small>{itemSubtitle(item)}</small>}
                    </span>
                    <span className="list__amount">
                      <strong className={cx(`tone-${itemTone(item)}`)}>{itemAmount(item)}</strong>
                      {Boolean(itemBadge(item)) && (
                        <em className={cx(`badge badge--${itemBadge(item)?.tone}`)}>
                          {itemBadge(item)?.text}
                        </em>
                      )}
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </section>
        ) : !loading.value ? (
          <p className="list__empty">{t('finances.page.empty')}</p>
        ) : null}
        <ActionSheet
          show={showAddMenu.value}
          onUpdateShow={(value) => {
            showAddMenu.value = value
          }}
          title={t('finances.page.addTitle')}
          actions={addActions.value}
          cancelText={t('common.cancel')}
          teleport="body"
          closeOnClickAction
          data-testid="finances-add-menu"
          onSelect={onAddSelect}
        />
        <FinancialEntrySheet
          show={sheet.value.show}
          onUpdateShow={(value) => {
            sheet.value.show = value
          }}
          entry={sheet.value.entry}
          defaultType={sheet.value.type}
          exchangeRates={props.exchangeRates}
        />
      </main>
    )
  },
  {
    name: 'FinancesPage',
    props: { active: false, workRecords: [], displayCurrency: null, exchangeRates: {} },
  },
)
