import { Fragment } from 'react'
import {
  bind,
  component,
  cx,
  each,
  lazyComponent,
  onMounted,
  onUnmounted,
  prevent,
} from '../lib/component.js'
import { computed, ref, unref, watch } from '../lib/state.js'
import {
  Button,
  CellGroup,
  Field,
  Icon,
  Popup,
  PullRefresh,
  showConfirmDialog,
  showToast,
} from '../ui/index.js'
import { WeeklyBudgetCard } from './WeeklyBudgetCard.jsx'
import { formatMonthDay } from '../i18n/format.js'
import { expenseCategoryLabel, expenseFrequencyLabel, expenseGroupLabel } from '../i18n/labels.js'
import { localizeMessage } from '../i18n/messages.js'
import { formatLocalDate, getWeekRange, parseLocalDate } from '../domain/date.js'
import {
  applyKeypadInput,
  CASH_QUICK_CATEGORIES,
  FORM_PAYMENT_METHODS,
  paymentMethodForForm,
  createCashExpense,
  createExpense,
  EXPENSE_FREQUENCIES,
  EXPENSE_GROUPS,
  getExpenseCategory,
  getExpenseGroup,
  getExpenseOccurrences,
  canChangePaymentStatus,
  expenseDetailDraft,
  isExpenseDetailChanged,
  getExpenseSourceKind,
  getExpensesNeedingReview,
  getExpenseSummary,
  getPaymentMethod,
  getQuickCategories,
  getUserNote,
  groupExpensesByDate,
} from '../domain/expenses.js'
import {
  getBudgetLines,
  getSpendingDistribution,
  summarizeWeeklyBudget,
} from '../domain/weeklyBudget.js'
import { dollarsToCents, formatCentsInput } from '../domain/money.js'
import { countUse } from '../services/usage.js'
import { displayAud } from '../services/amountPrivacy.js'
import {
  expenseRepository,
  financialEntryRepository,
  merchantRuleRepository,
  notifyLedgerChanged,
  subscribeToLedgerChanges,
} from '../repositories/appRepositories.js'
import { dashboardSettingsRepository } from '../repositories/inMemoryDashboardSettingsRepository.js'
import { authToken } from '../services/authSession.js'
import { accountRepository } from '../repositories/accountRepository.js'
import { applePayEntryMode } from '../domain/quickEntry.js'
import { useQuickEntryWizard } from '../composables/useQuickEntryWizard.js'
import { isReceiptScanEnabled } from '../services/receipt/featureFlag.js'
import { hasNoCamera } from '../services/receipt/camera.js'
import { findPossibleDuplicates, suggestReceiptCategory } from '../domain/receiptEntry.js'
import { t, currentLocale } from '../i18n/index.js'
import './ExpenseTracker.scoped.css'

const ExpenseDonutChart = lazyComponent(() =>
  import('./ExpenseDonutChart.jsx').then((module) => module.ExpenseDonutChart),
)
const ReceiptScanFlow = lazyComponent(() =>
  import('./receipt/ReceiptScanFlow.jsx').then((module) => module.ReceiptScanFlow),
)

export const ExpenseTracker = component(
  (props, { emit, expose }) => {
    // 收據掃描：第一次打開時才下載元件與 OCR 引擎，不增加支出頁的載入量

    const repository = expenseRepository
    const expenses = ref([])
    /** 第一次讀取完成前不顯示「沒有支出」，避免網路失敗時誤顯為 A$0 */
    const expensesLoaded = ref(false)
    /** 第一次讀取失敗：顯示重試，而不是一直停在「載入中」 */
    const expensesLoadFailed = ref(false)
    /**
     * Apple Pay 自動記帳入口（狀態以後端 setupState 為準，不看有沒有歷史 Apple Pay 紀錄）：
     * 訪客與尚未完成設定的會員顯示功能卡「開始設定」；已確認配對的會員顯示精簡連線狀態與管理入口。
     * 只是頁面上的一張卡，不會自動彈出登入視窗。
     */
    const quickEntryWizard = useQuickEntryWizard()
    const applePayStatus = ref(/** @type {any} */ (null))
    async function loadApplePayStatus() {
      const identity = authToken.value
      if (!identity) {
        applePayStatus.value = null
        return
      }
      try {
        const next = await accountRepository.quickEntryStatus()
        if (identity === authToken.value) applePayStatus.value = next
      } catch {
        if (identity === authToken.value) applePayStatus.value = null
      }
    }
    const applePayMode = computed(() =>
      applePayEntryMode({ guest: !authToken.value, status: applePayStatus.value }),
    )
    watch(quickEntryWizard.revision, () => loadApplePayStatus())
    const today = ref(formatLocalDate(new Date()))
    const selectedDate = ref(today.value)
    /** 'ALL'、'REVIEW'（舊版待確認），或某個分類 `${group}:${category}` */
    const filter = ref('ALL')
    const showForm = ref(false)
    const showPaymentForm = ref(false)
    const payingOccurrence = ref(null)
    const paymentDate = ref(formatLocalDate(new Date()))
    const editingId = ref(null)
    const form = ref(emptyForm())
    // 完整記帳表單（其他支出、固定帳單）：金額優先，分類先顯示常用的幾個，其他欄位收在「更多選項」
    const amountInput = ref(null)
    const showAllCategories = ref(false)
    const moreOptionsOpen = ref(false)
    const quickCategories = computed(() => {
      const list = getQuickCategories(expenses.value)
      const selected = getExpenseCategory(form.value.group, form.value.category)
      const included = list.some(
        (item) => item.group === form.value.group && item.category === form.value.category,
      )
      return selected && !included
        ? [
            {
              group: form.value.group,
              category: form.value.category,
              label: selected.label,
            },
            ...list,
          ]
        : list
    })
    function pickQuickCategory(item) {
      form.value.group = item.group
      selectCategory({ id: item.category })
    }
    function focusAmount() {
      // 新增時打開就準備輸入金額（iOS 可能需要再點一下才會出現鍵盤）
      if (!editingId.value) amountInput.value?.focus()
    }

    const weekRange = computed(() => getWeekRange(selectedDate.value))
    const summary = computed(() => getExpenseSummary(expenses.value, weekRange.value))
    const selectedGroup = computed(() => getExpenseGroup(form.value.group))
    const weekLabel = computed(() => {
      void currentLocale()
      return `${formatMonthDay(weekRange.value.start)} – ${formatMonthDay(weekRange.value.end)}`
    })
    const isCurrentWeek = computed(() => weekRange.value.start === getWeekRange(today.value).start)
    // 舊版 Apple Pay 自動記帳留下、還沒確認的支出（不限週次）；新的自動記帳不需要確認
    const reviewExpenses = computed(() =>
      getExpensesNeedingReview(expenses.value).map((expense) => ({
        ...expense,
        sourceId: expense.id,
        occurrenceId: expense.id,
      })),
    )
    const weekOccurrences = computed(() => getExpenseOccurrences(expenses.value, weekRange.value))
    const visibleExpenses = computed(() => {
      if (filter.value === 'REVIEW') return reviewExpenses.value
      if (filter.value === 'ALL') return weekOccurrences.value
      return weekOccurrences.value.filter(
        (expense) => `${expense.group}:${expense.category}` === filter.value,
      )
    })
    const dayGroups = computed(() => groupExpensesByDate(visibleExpenses.value))
    const filterCategory = computed(() => {
      if (filter.value === 'ALL' || filter.value === 'REVIEW') return null
      const [group, category] = filter.value.split(':')
      return { group, category }
    })

    // --- 每週生活費預算（與首頁同一份設定與計算） ---
    const entries = ref([])
    const budgetCents = ref(/** @type {number | null} */ (null))
    const budgetLoaded = ref(false)
    const budgetRefreshFailed = ref(false)
    const budgetPartial = ref(false)
    const budgetData = computed(() =>
      getBudgetLines({
        expenses: expenses.value,
        entries: entries.value,
        range: weekRange.value,
      }),
    )
    const budgetSummary = computed(() =>
      budgetCents.value === null
        ? null
        : summarizeWeeklyBudget({
            budgetCents: budgetCents.value,
            lines: budgetData.value.lines,
            today: today.value,
            range: weekRange.value,
          }),
    )
    async function saveWeeklyBudget(/** @type {number | null} */ cents) {
      const identity = authToken.value
      try {
        const saved = await dashboardSettingsRepository.saveWeeklyBudget(cents)
        if (identity !== authToken.value) return saved
        budgetCents.value = saved
        // 首頁的預算卡也要跟著更新
        notifyLedgerChanged()
        showToast(saved === null ? t('weeklyBudget.disabled') : t('weeklyBudget.saved'))
        return saved
      } catch (error) {
        showToast(
          t('weeklyBudget.saveFailed', {
            reason: error instanceof Error ? error.message : t('dashboard.tryLater'),
          }),
        )
        throw error
      }
    }
    function openBudgetLine(/** @type {import('../domain/weeklyBudget.js').BudgetLine} */ line) {
      if (line.sourceType !== 'EXPENSE') return
      openForm({ sourceId: line.sourceId, date: line.date })
    }

    // --- 消費分布 ---
    /** 'BUDGET'＝生活費口徑（與預算卡一致）；'ALL'＝本週所有已付款支出（含房租、固定帳單） */
    const distributionScope = ref('BUDGET')
    const CHART_COLORS = ['#3f9f72', '#6b8fd6', '#d9a64e', '#c46c8a', '#8a7bd1']
    const REST_COLOR = '#a7b2bf'
    const paidOccurrences = computed(() =>
      weekOccurrences.value.filter(
        (expense) => expense.status === 'PAID' && expense.category !== 'INVESTMENT_LOSS',
      ),
    )
    const distribution = computed(() =>
      getSpendingDistribution(
        distributionScope.value === 'BUDGET' ? budgetData.value.lines : paidOccurrences.value,
      ),
    )
    const chartData = computed(() => {
      const slices = distribution.value.slices.map((slice, index) => ({
        ...slice,
        key: `${slice.group}:${slice.category}`,
        label: categoryLabelOf(slice),
        color: CHART_COLORS[index % CHART_COLORS.length],
      }))
      if (distribution.value.restCents > 0)
        slices.push({
          group: 'REST',
          category: 'REST',
          key: 'REST',
          label: t('expenses.restSlice'),
          amountCents: distribution.value.restCents,
          color: REST_COLOR,
        })
      return { totalCents: distribution.value.totalCents, chart: slices }
    })
    const legend = computed(() =>
      distribution.value.detail.map((entry) => {
        const key = `${entry.group}:${entry.category}`
        return {
          ...entry,
          key,
          label: categoryLabelOf(entry),
          color: chartData.value.chart.find((slice) => slice.key === key)?.color || REST_COLOR,
        }
      }),
    )
    function selectCategoryFilter(/** @type {{ key: string }} */ slice) {
      if (!slice || slice.key === 'REST') return
      filter.value = filter.value === slice.key ? 'ALL' : slice.key
    }

    // --- 顯示用文字 ---
    function categoryLabelOf(/** @type {{ group: string, category: string }} */ expense) {
      return expenseCategoryLabel(
        expense.category,
        getExpenseCategory(expense.group, expense.category)?.label || expense.category,
      )
    }
    function titleOf(expense) {
      return expense.title || expense.merchant || categoryLabelOf(expense)
    }
    function iconOf(expense) {
      return (
        getExpenseCategory(expense.group, expense.category)?.icon ||
        getExpenseGroup(expense.group)?.icon ||
        'ellipsis'
      )
    }
    function sourceLabelOf(expense) {
      const method = getPaymentMethod(expense)
      if (method === 'UNKNOWN') return t(`expenses.sourceKind.${getExpenseSourceKind(expense)}`)
      const methodLabel = t(`expenses.paymentMethods.${method}`)
      if (expense.source === 'APPLE_PAY') return `${t('expenses.sourceKind.AUTO')} · ${methodLabel}`
      return methodLabel
    }
    function dayLabel(/** @type {string} */ date) {
      void currentLocale()
      const yesterday = parseLocalDate(today.value)
      yesterday.setDate(yesterday.getDate() - 1)
      const prefix =
        date === today.value
          ? t('expenses.today')
          : date === formatLocalDate(yesterday)
            ? t('expenses.yesterday')
            : ''
      return prefix ? `${prefix} · ${formatMonthDay(date)}` : formatMonthDay(date)
    }

    function emptyForm() {
      return {
        date: formatLocalDate(new Date()),
        group: 'FOOD',
        category: 'GROCERIES',
        amount: '',
        title: '',
        note: '',
        status: 'PAID',
        frequency: 'NONE',
        intervalDays: '',
        endDate: '',
        paidDates: [],
        paidAt: formatLocalDate(new Date()),
        paymentMethod: '',
      }
    }

    function moveWeek(direction) {
      const date = parseLocalDate(selectedDate.value)
      date.setDate(date.getDate() + direction * 7)
      selectedDate.value = formatLocalDate(date)
      filter.value = 'ALL'
    }

    function selectCurrentWeek() {
      selectedDate.value = today.value
      filter.value = 'ALL'
    }

    /**
     * 完整記帳表單：其他支出、固定帳單、投資虧損，或編輯週期支出。
     * @param {any} [expense] 編輯的紀錄；@param {{ date?: string }} [options] 新增時預設日期
     */
    function openEditor(expense, options = {}) {
      const source = expense && expenses.value.find((record) => record.id === expense.sourceId)
      showDetail.value = false
      showCash.value = false
      editingId.value = source?.id || null
      form.value = source
        ? {
            ...source,
            amount: formatCentsInput(source.amountCents),
            intervalDays: source.intervalDays || '',
            endDate: source.endDate || '',
            status:
              source.frequency !== 'NONE' && source.paidDates.includes(source.date)
                ? 'PAID'
                : source.status,
            paidAt:
              source.payments?.find((payment) => payment.occurrenceDate === source.date)?.paidAt ||
              source.date,
            paymentMethod: paymentMethodForForm(source),
          }
        : { ...emptyForm(), date: options.date || selectedDate.value }
      showAllCategories.value = false
      moreOptionsOpen.value = Boolean(
        source && (source.frequency !== 'NONE' || source.status !== 'PAID'),
      )
      showForm.value = true
    }

    /**
     * 對外入口（首頁、日曆、快捷操作）：有 sourceId 就打開該筆的消費詳情，否則打開現金快速記帳。
     * @param {{ sourceId: string, date?: string }} [expense]
     * @param {{ date?: string }} [options]
     */
    function openForm(expense, options = {}) {
      if (expense?.sourceId) {
        const source = expenses.value.find((record) => record.id === expense.sourceId)
        if (!source) return
        const date = expense.date || source.date
        const occurrence = getExpenseOccurrences([source], {
          start: date,
          end: date,
        }).find((item) => item.date === date) || {
          ...source,
          sourceId: source.id,
          occurrenceId: source.id,
        }
        openDetail(occurrence)
        return
      }
      openCash(options.date)
    }

    function selectGroup(group) {
      form.value.group = group.id
      form.value.category = group.categories[0].id
    }

    function selectCategory(category) {
      form.value.category = category.id
      if (category.id === 'INVESTMENT_LOSS') {
        form.value.frequency = 'NONE'
        form.value.status = 'PAID'
      }
    }

    async function saveExpense() {
      const amountCents = dollarsToCents(form.value.amount)
      try {
        const previous = expenses.value.find((record) => record.id === editingId.value)
        if (
          previous?.paidDates?.length &&
          (previous.date !== form.value.date ||
            previous.frequency !== form.value.frequency ||
            previous.amountCents !== amountCents ||
            previous.group !== form.value.group ||
            previous.category !== form.value.category ||
            (previous.frequency === 'CUSTOM' &&
              Number(previous.intervalDays) !== Number(form.value.intervalDays)))
        ) {
          throw new Error(t('errors.expenseHasPaid'))
        }
        const record = createExpense({
          ...form.value,
          // 編輯並儲存即視為確認（舊版 Apple Pay 自動記帳的待確認標記拿掉）
          needsReview: false,
          id: editingId.value || undefined,
          amountCents,
          paidDates:
            form.value.frequency === 'NONE'
              ? []
              : [
                  ...(editingId.value
                    ? form.value.paidDates.filter((date) => date !== form.value.date)
                    : []),
                  ...(form.value.status === 'PAID' ? [form.value.date] : []),
                ],
        })
        // 單次已付款支出保留手動輸入的付款日（訪客也保留，週預算依付款日計算）
        const singlePaid = record.frequency === 'NONE' && record.status === 'PAID'
        await repository.save(
          authToken.value || singlePaid
            ? { ...record, paidAt: form.value.paidAt || record.date }
            : record,
        )
        expenses.value = await repository.list()
        selectedDate.value = record.date
        filter.value = 'ALL'
        showForm.value = false
        if (!editingId.value) countUse('funnel', 'expense_saved')
        showToast(editingId.value ? t('expenses.updated') : t('expenses.recorded'))
        editingId.value = null
      } catch (error) {
        showToast(localizeMessage(error.message))
      }
    }

    async function togglePaid(occurrence) {
      const record = expenses.value.find((item) => item.id === occurrence.sourceId)
      if (!canChangePaymentStatus(record)) return
      showDetail.value = false
      if (authToken.value && occurrence.status !== 'PAID') {
        payingOccurrence.value = occurrence
        paymentDate.value = formatLocalDate(new Date())
        showPaymentForm.value = true
        return
      }
      const source = expenses.value.find((record) => record.id === occurrence.sourceId)
      if (authToken.value && occurrence.status === 'PAID') {
        try {
          await showConfirmDialog({
            title: t('expenses.removePaidTitle'),
            message: t('expenses.removePaidMessage'),
          })
        } catch {
          return
        }
      }
      const updated =
        source.frequency === 'NONE'
          ? createExpense({
              ...source,
              status: source.status === 'PAID' ? 'PLANNED' : 'PAID',
            })
          : createExpense({
              ...source,
              paidDates: source.paidDates.includes(occurrence.date)
                ? source.paidDates.filter((date) => date !== occurrence.date)
                : [...source.paidDates, occurrence.date],
            })
      await repository.save(updated)
      expenses.value = await repository.list()
      showToast(
        occurrence.status === 'PAID' ? t('expenses.markedPlanned') : t('expenses.markedPaid'),
      )
    }

    async function savePayment() {
      if (!payingOccurrence.value || !parseLocalDate(paymentDate.value)) {
        showToast(t('expenses.invalidPaymentDate'))
        return
      }
      try {
        await repository.recordPayment(payingOccurrence.value.sourceId, {
          occurrenceDate: payingOccurrence.value.date,
          paidAt: paymentDate.value,
          amountCents: payingOccurrence.value.amountCents,
        })
        showPaymentForm.value = false
        await refreshExpenses()
        showToast(t('expenses.paymentRecorded'))
      } catch (error) {
        showToast(localizeMessage(error.message))
      }
    }

    async function removeExpense(expense) {
      const source = expenses.value.find((record) => record.id === expense.sourceId)
      try {
        await showConfirmDialog({
          title:
            source.frequency === 'NONE'
              ? t('expenses.deleteOneTitle')
              : t('expenses.deleteSeriesTitle'),
          message:
            source.frequency === 'NONE'
              ? t('expenses.deleteOneMessage', {
                  date: expense.date,
                  amount: displayAud(expense.amountCents),
                })
              : t('expenses.deleteSeriesMessage'),
        })
      } catch {
        return
      }
      try {
        await repository.remove(source.id)
        showDetail.value = false
        expenses.value = await repository.list()
        showToast(t('expenses.deleted'))
      } catch (error) {
        showToast(localizeMessage(error.message))
      }
    }
    async function confirmExpense(expense) {
      const source = expenses.value.find((record) => record.id === expense.sourceId)
      if (!source) return
      try {
        await repository.save(createExpense({ ...source, needsReview: false }))
        expenses.value = await repository.list()
        if (filter.value === 'REVIEW' && !reviewExpenses.value.length) filter.value = 'ALL'
        showToast(t('expenses.confirmed'))
      } catch (error) {
        showToast(localizeMessage(error.message))
      }
    }

    // --- 消費詳情 ---
    const showDetail = ref(false)
    const detailOccurrence = ref(/** @type {any} */ (null))
    const detailSource = computed(() =>
      detailOccurrence.value
        ? expenses.value.find((record) => record.id === detailOccurrence.value.sourceId) || null
        : null,
    )
    const detailEditable = computed(() => detailSource.value?.frequency === 'NONE')
    /** 編輯中的那筆原始紀錄是 Apple Pay 自動記帳（已付款）時，表單不顯示付款狀態切換 */
    const formCanChangeStatus = computed(() =>
      editingId.value
        ? canChangePaymentStatus(expenses.value.find((record) => record.id === editingId.value))
        : true,
    )
    const detailForm = ref({ title: '', note: '', amount: '', date: '' })
    const detailMoreOpen = ref(false)
    const detailCategoryOpen = ref(false)
    const detailSaving = ref(false)
    /** 改分類時一併記住：下次這間商家的 Apple Pay 自動記帳直接用這個分類（會員限定） */
    const rememberMerchant = ref(false)
    const detailMerchant = computed(
      () => detailSource.value?.merchant || detailSource.value?.title || '',
    )
    const canRememberMerchant = computed(
      () =>
        Boolean(authToken.value) && detailEditable.value && Boolean(detailMerchant.value.trim()),
    )
    const detailTime = computed(() => {
      void currentLocale()
      const at = detailSource.value?.transactionAt
      if (!at) return ''
      const date = new Date(at)
      return Number.isNaN(date.getTime())
        ? ''
        : date.toLocaleTimeString(currentLocale(), {
            hour: '2-digit',
            minute: '2-digit',
          })
    })
    function openDetail(occurrence) {
      showCash.value = false
      showForm.value = false
      detailOccurrence.value = occurrence
      const source = expenses.value.find((record) => record.id === occurrence.sourceId)
      detailForm.value = expenseDetailDraft(source, occurrence.date)
      detailMoreOpen.value = false
      detailCategoryOpen.value = false
      rememberMerchant.value = false
      showDetail.value = true
    }
    /** 明細有改過才顯示「取消／儲存變更」，取代原本的付款狀態與刪除按鈕 */
    const detailDirty = computed(
      () =>
        detailEditable.value &&
        isExpenseDetailChanged(
          detailForm.value,
          expenseDetailDraft(detailSource.value, detailOccurrence.value?.date),
        ),
    )
    function discardDetailChanges() {
      detailForm.value = expenseDetailDraft(detailSource.value, detailOccurrence.value?.date)
    }
    /** 修改單次支出（分類或選填明細）：更新原本那筆，保留所有中繼資料與付款日 */
    async function saveDetail(/** @type {{ group?: string, category?: string }} */ changes = {}) {
      const source = detailSource.value
      if (!source || source.frequency !== 'NONE' || detailSaving.value) return
      detailSaving.value = true
      try {
        const categoryChanged =
          changes.category &&
          (changes.category !== source.category || changes.group !== source.group)
        const record = createExpense({
          ...source,
          title: detailForm.value.title,
          note: detailForm.value.note,
          date: detailForm.value.date,
          amountCents: dollarsToCents(detailForm.value.amount),
          group: changes.group || source.group,
          category: changes.category || source.category,
          categorySource: categoryChanged ? 'USER' : source.categorySource,
          needsReview: false,
        })
        // 付款日：之前手動改過（和消費日不同）就保留，否則跟著消費日
        const previousPaidAt = source.payments?.[0]?.paidAt || source.paidAt
        const paidAt =
          previousPaidAt && previousPaidAt !== source.date ? previousPaidAt : record.date
        await repository.save(record.status === 'PAID' ? { ...record, paidAt } : record)
        expenses.value = await repository.list()
        detailOccurrence.value = {
          ...detailOccurrence.value,
          ...record,
          date: record.date,
        }
        detailCategoryOpen.value = false
        let message = categoryChanged ? t('expenses.categoryUpdated') : t('expenses.updated')
        if (categoryChanged && rememberMerchant.value && canRememberMerchant.value) {
          try {
            await merchantRuleRepository.save({
              merchant: detailMerchant.value,
              group: record.group,
              category: record.category,
            })
            message = t('expenses.merchantRemembered', {
              merchant: detailMerchant.value,
              category: categoryLabelOf(record),
            })
          } catch (error) {
            message = t('expenses.merchantRememberFailed', {
              reason: localizeMessage(error.message),
            })
          }
        }
        showToast(message)
      } catch (error) {
        showToast(localizeMessage(error.message))
      } finally {
        detailSaving.value = false
      }
    }

    // --- 現金快速記帳 ---
    const showCash = ref(false)
    const cashText = ref('')
    const cashGroup = ref('FOOD')
    const cashCategory = ref('DINING')
    const cashDate = ref(today.value)
    const cashTitle = ref('')
    const cashNote = ref('')
    const cashMoreOpen = ref(false)
    const cashAllCategories = ref(false)
    const cashSaving = ref(false)
    /** 付款方式：一般記帳是現金；從收據帶入時改成辨識結果（CARD／UNKNOWN） */
    const cashPaymentMethod = ref('CASH')
    const cashQuickCategories = computed(() => getQuickCategories([], 7, CASH_QUICK_CATEGORIES))
    const cashSelectedGroup = computed(() => getExpenseGroup(cashGroup.value))
    const cashAmountCents = computed(() => dollarsToCents(cashText.value) || 0)
    const cashDisplay = computed(() => displayAud(cashAmountCents.value))
    const KEYPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'BACKSPACE']
    function openCash(/** @type {string | undefined} */ date) {
      showDetail.value = false
      showForm.value = false
      cashText.value = ''
      cashGroup.value = 'FOOD'
      cashCategory.value = 'DINING'
      cashDate.value = date || today.value
      cashTitle.value = ''
      cashNote.value = ''
      cashMoreOpen.value = false
      cashAllCategories.value = false
      cashPaymentMethod.value = 'CASH'
      showCash.value = true
    }
    function pressKey(/** @type {string} */ key) {
      cashText.value = applyKeypadInput(cashText.value, key)
    }
    function pickCashCategory(/** @type {{ group: string, category: string }} */ item) {
      cashGroup.value = item.group
      cashCategory.value = item.category
    }
    function openOtherExpense() {
      const date = cashDate.value
      openEditor(undefined, { date })
    }
    async function saveCash() {
      if (cashSaving.value) return
      if (cashAmountCents.value <= 0) {
        showToast(t('expenses.cashAmountRequired'))
        return
      }
      cashSaving.value = true
      try {
        const record = createCashExpense({
          amountCents: cashAmountCents.value,
          group: cashGroup.value,
          category: cashCategory.value,
          date: cashDate.value,
          title: cashTitle.value,
          note: cashNote.value,
          paymentMethod: cashPaymentMethod.value,
        })
        await repository.save({ ...record, paidAt: record.date })
        expenses.value = await repository.list()
        selectedDate.value = record.date
        filter.value = 'ALL'
        showCash.value = false
        countUse('funnel', 'expense_saved')
        showToast(t('expenses.recorded'))
      } catch (error) {
        // 失敗時保留輸入，讓使用者可以直接重試
        showToast(localizeMessage(error.message))
      } finally {
        cashSaving.value = false
      }
    }

    // --- 收據掃描（Feature Flag：開發環境或網址加 ?receipt=1）---
    // 流程：記帳表單 → 拍照／選照片 → 預覽 → 裝置端辨識 → 確認結果 → 帶回記帳表單 → 使用者按儲存。
    // 照片只在這台裝置處理；這裡只拿到使用者確認過的欄位，不保存照片或辨識原文。
    const receiptScanEnabled = isReceiptScanEnabled()
    const showReceiptScan = ref(false)
    /** @type {import('../lib/state.js').Ref<File | null>} */
    const receiptFile = ref(null)
    const receiptCameraInput = ref(null)
    const receiptGalleryInput = ref(null)
    const receiptNoCamera = ref(false)
    if (receiptScanEnabled)
      hasNoCamera().then((none) => {
        receiptNoCamera.value = none
      })
    function pickReceipt(/** @type {'camera' | 'gallery'} */ kind) {
      const input = kind === 'camera' ? receiptCameraInput.value : receiptGalleryInput.value
      if (!input) return
      input.value = ''
      input.click() // 必須在使用者點擊的同一個事件裡呼叫，iOS 才會打開相機
    }
    function onReceiptFile(/** @type {Event} */ event) {
      const input = /** @type {HTMLInputElement} */ (event.target)
      const file = input.files?.[0] || null
      input.value = ''
      if (!file) return // 使用者取消：留在記帳表單
      receiptFile.value = file
      showReceiptScan.value = true
    }
    watch(showReceiptScan, (open) => {
      if (!open) receiptFile.value = null // 關閉時放掉檔案參考
    })
    /**
     * 使用者確認辨識結果後，帶入記帳表單（不直接儲存）
     * @param {{ merchant: string, date: string, time: string, amountCents: number, paymentMethod: string }} data
     */
    async function applyReceipt(data) {
      const duplicates = findPossibleDuplicates(expenses.value, {
        date: data.date,
        amountCents: data.amountCents,
        merchant: data.merchant,
      })
      if (duplicates.length) {
        try {
          await showConfirmDialog({
            title: t('receipt.duplicateTitle'),
            message: t('receipt.errors.DUPLICATE_EXPENSE_WARNING', {
              date: formatMonthDay(data.date),
              amount: displayAud(data.amountCents),
            }),
            confirmButtonText: t('receipt.duplicateContinue'),
          })
        } catch {
          return
        }
      }
      const rules = authToken.value ? await merchantRuleRepository.list().catch(() => []) : []
      const category = suggestReceiptCategory(data.merchant, rules || [])
      if (category) {
        cashGroup.value = category.group
        cashCategory.value = category.category
        cashAllCategories.value = !CASH_QUICK_CATEGORIES.some(
          ([group, item]) => group === category.group && item === category.category,
        )
      }
      cashText.value = formatCentsInput(data.amountCents)
      cashDate.value = data.date
      cashTitle.value = data.merchant
      cashPaymentMethod.value = data.paymentMethod
      cashMoreOpen.value = true // 讓使用者看得到帶入的日期與商家
      showCash.value = true
      showToast(t('receipt.filled'))
    }

    // --- 資料讀取 ---
    let unsubscribeLedger = null
    async function refreshExpenses() {
      const identity = authToken.value
      let next
      try {
        next = await repository.list()
      } catch (error) {
        if (identity === authToken.value && !expensesLoaded.value) expensesLoadFailed.value = true
        throw error
      }
      if (identity === authToken.value) {
        expenses.value = next
        expensesLoaded.value = true
        expensesLoadFailed.value = false
      }
    }
    let budgetLoadSeq = 0
    async function refreshBudget() {
      const identity = authToken.value
      const current = ++budgetLoadSeq
      let entriesFailed = false
      try {
        const [nextEntries, settings] = await Promise.all([
          financialEntryRepository.list().catch(() => {
            entriesFailed = true
            return []
          }),
          dashboardSettingsRepository.getSettings(),
        ])
        if (identity !== authToken.value || current !== budgetLoadSeq) return
        entries.value = nextEntries || []
        budgetPartial.value = entriesFailed
        budgetCents.value = settings.weeklyBudgetCents ?? null
        budgetLoaded.value = true
        budgetRefreshFailed.value = false
      } catch (error) {
        if (identity === authToken.value && current === budgetLoadSeq)
          budgetRefreshFailed.value = true
        throw error
      }
    }
    function refreshAll() {
      today.value = formatLocalDate(new Date())
      return Promise.all([refreshExpenses(), refreshBudget()])
    }
    async function retryLoad() {
      expensesLoadFailed.value = false
      try {
        await refreshAll()
      } catch (error) {
        showToast(localizeMessage(error.message))
      }
    }
    const refreshing = ref(false)
    async function onPullRefresh() {
      try {
        await refreshAll()
      } catch (error) {
        showToast(localizeMessage(error.message))
      } finally {
        refreshing.value = false
      }
    }
    // Apple Pay 捷徑從 App 外寫入：回到前景時重新讀取（最多每 30 秒一次）
    let lastForegroundRefresh = 0
    function onVisibilityChange() {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastForegroundRefresh < 30_000) return
      lastForegroundRefresh = Date.now()
      refreshAll().catch(() => {})
      loadApplePayStatus()
    }
    onMounted(() => {
      unsubscribeLedger = subscribeToLedgerChanges(() =>
        refreshAll().catch((error) => showToast(localizeMessage(error.message))),
      )
      document.addEventListener('visibilitychange', onVisibilityChange)
      refreshAll().catch((error) => showToast(localizeMessage(error.message)))
      loadApplePayStatus()
    })
    onUnmounted(() => {
      unsubscribeLedger?.()
      document.removeEventListener('visibilitychange', onVisibilityChange)
    })
    watch(authToken, () => {
      expenses.value = []
      entries.value = []
      expensesLoaded.value = false
      expensesLoadFailed.value = false
      budgetLoaded.value = false
      budgetCents.value = null
      applePayStatus.value = null
      refreshAll().catch((error) => showToast(localizeMessage(error.message)))
      loadApplePayStatus()
    })

    // 讓首頁快捷操作、日曆可以直接打開現金記帳或某筆的消費詳情
    expose({ openForm, openEditor })

    return () => (
      <section className="expense-page app-page">
        <header className="page-header app-page__header">
          <div>
            <h1>{t('expenses.title')}</h1>
            <p>{t('expenses.subtitle')}</p>
          </div>
        </header>
        <PullRefresh
          modelValue={refreshing.value}
          onUpdateModelValue={(value) => {
            refreshing.value = value
          }}
          onRefresh={onPullRefresh}
        >
          <div aria-label={t('expenses.switchWeekAria')} className="week-switcher">
            <button
              type="button"
              aria-label={t('common.previousWeek')}
              onClick={() => moveWeek(-1)}
            >
              <Icon name="arrow-left" />
            </button>
            <span>
              {weekLabel.value} <small>{t('expenses.monToSun')}</small>
            </span>
            <button type="button" aria-label={t('common.nextWeek')} onClick={() => moveWeek(1)}>
              <Icon name="arrow" />
            </button>
          </div>
          {!isCurrentWeek.value && (
            <button type="button" onClick={selectCurrentWeek} className="today-link">
              {t('expenses.backToThisWeek')}
            </button>
          )}
          {/* A. 每週生活費預算：與首頁同一張卡、同一份設定 */}
          <WeeklyBudgetCard
            budgetCents={budgetCents.value}
            loaded={budgetLoaded.value}
            loadFailed={budgetRefreshFailed.value && !budgetLoaded.value}
            stale={budgetRefreshFailed.value && budgetLoaded.value}
            partial={budgetPartial.value}
            summary={budgetSummary.value}
            lines={budgetData.value.lines}
            missingConversionCount={budgetData.value.missingConversionCount}
            range={weekRange.value}
            saveBudget={saveWeeklyBudget}
            onAddExpense={() => openCash()}
            onOpenLine={openBudgetLine}
            onRetry={() => refreshAll().catch(() => {})}
            className="expense-budget"
          />
          {/* B. 消費分布 */}
          <section aria-labelledby="distribution-title" className="distribution app-page__card">
            <div className="section-heading">
              <h2 id="distribution-title">{t('expenses.distributionTitle')}</h2>
              <div
                role="group"
                aria-label={t('expenses.distributionTitle')}
                className="scope-toggle"
              >
                <button
                  type="button"
                  aria-pressed={distributionScope.value === 'BUDGET'}
                  onClick={() => {
                    distributionScope.value = 'BUDGET'
                  }}
                  className={cx({ active: distributionScope.value === 'BUDGET' })}
                >
                  {t('expenses.scopeBudget')}
                </button>
                <button
                  type="button"
                  aria-pressed={distributionScope.value === 'ALL'}
                  onClick={() => {
                    distributionScope.value = 'ALL'
                  }}
                  className={cx({ active: distributionScope.value === 'ALL' })}
                >
                  {t('expenses.scopeAll')}
                </button>
              </div>
            </div>
            {chartData.value.totalCents > 0 && (
              <p className="distribution__hint">
                {distributionScope.value === 'BUDGET'
                  ? t('expenses.scopeBudgetHint')
                  : t('expenses.scopeAllHint')}
              </p>
            )}
            {chartData.value.totalCents > 0 ? (
              <div className="distribution__body">
                <ExpenseDonutChart
                  distribution={chartData.value}
                  centerLabel={t('expenses.spentLabel')}
                  onSelect={selectCategoryFilter}
                  className="distribution__chart"
                />
                <ul className="distribution__legend">
                  {each(legend.value, (entry) => (
                    <li key={entry.key}>
                      <button
                        type="button"
                        aria-pressed={filter.value === entry.key}
                        onClick={() => selectCategoryFilter(entry)}
                        className={cx({ active: filter.value === entry.key })}
                      >
                        <span className="legend-dot" style={{ background: entry.color }} />
                        <span className="legend-name">{entry.label}</span>
                        <strong>{displayAud(entry.amountCents)}</strong>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : expensesLoaded.value ? (
              <p className="distribution__empty">{t('expenses.distributionEmpty')}</p>
            ) : null}
          </section>
          {Boolean(reviewExpenses.value.length && filter.value !== 'REVIEW') && (
            <button
              type="button"
              onClick={() => {
                filter.value = 'REVIEW'
              }}
              className="review-banner"
            >
              <Icon name="info-o" />
              <span>{t('expenses.reviewBanner', { count: reviewExpenses.value.length })}</span>
              <strong>{t('expenses.reviewShow')}</strong>
            </button>
          )}
          {/* C. 最近消費 */}
          <section aria-labelledby="records-title" className="records-section">
            <div className="section-heading">
              <h2 id="records-title">{t('expenses.recent')}</h2>
              <small>{t('expenses.countShort', { count: visibleExpenses.value.length })}</small>
            </div>
            {filter.value !== 'ALL' && (
              <div className="filter-chip">
                <span>
                  {filter.value === 'REVIEW'
                    ? t('expenses.reviewFilter')
                    : t('expenses.filterCategory', {
                        name: categoryLabelOf(filterCategory.value),
                      })}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    filter.value = 'ALL'
                  }}
                >
                  {t('expenses.clearFilter')}
                </button>
              </div>
            )}
            {!expensesLoaded.value && expensesLoadFailed.value ? (
              <div role="alert" className="empty-card">
                <strong>{t('expenses.loadFailed')}</strong>
                <span>{t('expenses.loadFailedHint')}</span>
                <Button size="small" round plain type="primary" onClick={retryLoad}>
                  {t('expenses.retry')}
                </Button>
              </div>
            ) : !expensesLoaded.value ? (
              <div aria-live="polite" className="empty-card">
                <span>{t('weeklyBudget.loading')}</span>
              </div>
            ) : visibleExpenses.value.length === 0 ? (
              <div className="empty-card">
                <strong>
                  {filter.value === 'ALL' ? t('expenses.noExpenses') : t('expenses.noneInCategory')}
                </strong>
                <span>{t('expenses.startHint')}</span>
              </div>
            ) : null}
            {each(dayGroups.value, (day) => (
              <div key={day.date} className="day-group">
                <h3 className="day-group__title">{dayLabel(day.date)}</h3>
                <div className="day-group__list">
                  {each(day.items, (expense) => (
                    <button
                      key={expense.occurrenceId}
                      type="button"
                      aria-label={`${titleOf(expense)} ${categoryLabelOf(expense)} −${displayAud(expense.amountCents)}`}
                      onClick={() => openDetail(expense)}
                      className="expense-row"
                    >
                      <span className="expense-row__icon">
                        <Icon name={iconOf(expense)} />
                      </span>
                      <span className="expense-row__info">
                        <strong>{titleOf(expense)}</strong>
                        <span>
                          {categoryLabelOf(expense)} · {sourceLabelOf(expense)}{' '}
                          {expense.status !== 'PAID' && (
                            <em className="planned-tag">{t('expenses.planned')}</em>
                          )}
                          {Boolean(expense.needsReview) && (
                            <em className="review-tag">{t('expenses.needsReview')}</em>
                          )}
                        </span>
                      </span>
                      <strong
                        className={cx([
                          'expense-row__amount',
                          { 'is-planned': expense.status !== 'PAID' },
                        ])}
                      >
                        −{displayAud(expense.amountCents)}
                      </strong>
                      <Icon name="arrow" className="expense-row__chevron" />
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {Boolean(summary.value.plannedCents) && (
              <p className="planned-note">
                {t('expenses.planned')} {displayAud(summary.value.plannedCents)} ·{' '}
                {t('expenses.recurringNote')}
              </p>
            )}
          </section>
          {Boolean(summary.value.investmentLossCents) && (
            <p className="investment-note">
              {t('expenses.investmentLossRecorded', {
                amount: displayAud(summary.value.investmentLossCents),
              })}
            </p>
          )}
          {applePayMode.value === 'card' ? (
            <section aria-labelledby="apple-pay-title" className="apple-pay-card">
              <Icon name="phone-o" className="apple-pay-card__icon" />
              <div>
                <h2 id="apple-pay-title">{t('expenses.applePayTitle')}</h2>
                <p>{t('expenses.applePaySubtitle')}</p>
                <ul>
                  <li>{t('expenses.applePayPoint1')}</li>
                  <li>{t('expenses.applePayPoint2')}</li>
                  <li>{t('expenses.applePayPoint3')}</li>
                </ul>
              </div>
              <Button
                type="primary"
                size="small"
                round
                onClick={() => emit('enable-apple-pay')}
                className="apple-pay-card__cta"
              >
                {applePayStatus.value?.setupState === 'PAIRING' ||
                applePayStatus.value?.setupState === 'LINKED'
                  ? t('expenses.applePayContinue')
                  : t('expenses.applePayStart')}
              </Button>
            </section>
          ) : applePayMode.value === 'status' ? (
            <section aria-labelledby="apple-pay-status-title" className="apple-pay-status">
              <Icon
                name={applePayStatus.value?.setupState === 'VERIFIED' ? 'passed' : 'clock-o'}
                className="apple-pay-card__icon"
              />
              <div>
                <h2 id="apple-pay-status-title">{t('expenses.applePayTitle')}</h2>
                <p>
                  {applePayStatus.value?.setupState === 'VERIFIED'
                    ? t('expenses.applePayVerified')
                    : t('expenses.applePayWaiting')}
                </p>
              </div>
              <button type="button" onClick={() => emit('manage-apple-pay')}>
                {t('expenses.applePayManage')}
              </button>
            </section>
          ) : null}
        </PullRefresh>
        {/* D. 新增支出：主要是現金支出；其他支出、固定帳單走完整表單 */}
        <div className="add-bar">
          <Button type="primary" block round icon="plus" onClick={() => openCash()}>
            {t('expenses.addCash')}
          </Button>
          <button type="button" onClick={() => openEditor()} className="add-bar__secondary">
            {t('expenses.otherExpense')}
          </button>
        </div>
        <Popup
          show={showForm.value}
          onUpdateShow={(value) => {
            showForm.value = value
          }}
          teleport="body"
          position="bottom"
          round
          safeAreaInsetBottom
          onOpened={focusAmount}
        >
          <form onSubmit={prevent(saveExpense)} className="sheet-form">
            <div className="sheet-header">
              <div>
                <h2>{editingId.value ? t('expenses.edit') : t('expenses.add')}</h2>
              </div>
              <button
                type="button"
                aria-label={t('common.close')}
                onClick={() => {
                  showForm.value = false
                }}
              >
                <Icon name="cross" />
              </button>
            </div>
            <div className="sheet-scroll">
              <label className="amount-hero">
                <span className="amount-hero__currency">AUD $</span>
                <input
                  ref={bind(amountInput)}
                  value={form.value.amount ?? ''}
                  onChange={(event) => {
                    form.value.amount = event.target.value
                  }}
                  type="text"
                  inputMode="decimal"
                  enterKeyHint="done"
                  placeholder="0.00"
                  aria-label={t('expenses.amountAria')}
                  autoComplete="off"
                  className="amount-hero__input"
                />
              </label>
              {!showAllCategories.value ? (
                <div
                  role="group"
                  aria-label={t('expenses.quickCategoryAria')}
                  className="quick-categories"
                >
                  {each(quickCategories.value, (item) => (
                    <button
                      key={`${item.group}:${item.category}`}
                      type="button"
                      onClick={() => pickQuickCategory(item)}
                      className={cx({
                        selected:
                          form.value.group === item.group && form.value.category === item.category,
                      })}
                    >
                      {expenseCategoryLabel(item.category, item.label)}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      showAllCategories.value = true
                    }}
                    className="quick-categories__more"
                  >
                    {t('expenses.moreCategories')}
                  </button>
                </div>
              ) : (
                <>
                  <p className="field-label">{t('expenses.group')}</p>
                  <div className="group-picker">
                    {each(EXPENSE_GROUPS, (group) => (
                      <button
                        key={group.id}
                        type="button"
                        onClick={() => selectGroup(group)}
                        className={cx({ selected: form.value.group === group.id })}
                      >
                        <Icon name={group.icon} />
                        <span>{expenseGroupLabel(group.id, group.label)}</span>
                      </button>
                    ))}
                  </div>
                  <p className="field-label">{t('expenses.subcategory')}</p>
                  <div className="subcategory-picker">
                    {each(selectedGroup.value.categories, (category) => (
                      <button
                        key={category.id}
                        type="button"
                        onClick={() => selectCategory(category)}
                        className={cx({ selected: form.value.category === category.id })}
                      >
                        {expenseCategoryLabel(category.id, category.label)}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {form.value.category === 'INVESTMENT_LOSS' && (
                <p className="form-hint">{t('expenses.investmentHint')}</p>
              )}
              <CellGroup inset className="form-fields">
                <Field
                  modelValue={form.value.date}
                  onUpdateModelValue={(value) => {
                    form.value.date = value
                  }}
                  label={t('common.date')}
                  type="date"
                  required
                />
                {Boolean(authToken.value && form.value.status === 'PAID') && (
                  <Field
                    modelValue={form.value.paidAt}
                    onUpdateModelValue={(value) => {
                      form.value.paidAt = value
                    }}
                    label={t('expenses.paidOn')}
                    type="date"
                    required
                  />
                )}
                <Field
                  modelValue={form.value.title}
                  onUpdateModelValue={(value) => {
                    form.value.title = value
                  }}
                  label={t('expenses.merchantLabel')}
                  placeholder={t('expenses.merchantPlaceholder')}
                  clearable
                />
                <Field
                  modelValue={form.value.note}
                  onUpdateModelValue={(value) => {
                    form.value.note = value
                  }}
                  label={t('common.note')}
                  type="textarea"
                  rows={1}
                  autosize
                  maxlength="200"
                  placeholder={t('common.optional')}
                  clearable
                />
              </CellGroup>
              <p className="field-label">
                {t('expenses.detailPaymentMethod')}{' '}
                <span className="field-optional">{t('common.optional')}</span>
              </p>
              <div
                role="group"
                aria-label={t('expenses.detailPaymentMethod')}
                className="frequency-picker"
              >
                <button
                  type="button"
                  onClick={() => {
                    form.value.paymentMethod = ''
                  }}
                  className={cx({ selected: !form.value.paymentMethod })}
                >
                  {t('expenses.paymentMethodNone')}
                </button>
                {each(FORM_PAYMENT_METHODS, (method) => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => {
                      form.value.paymentMethod = method
                    }}
                    className={cx({ selected: form.value.paymentMethod === method })}
                  >
                    {t(`expenses.paymentMethods.${method}`)}
                  </button>
                ))}
              </div>
              <button
                type="button"
                aria-expanded={moreOptionsOpen.value}
                onClick={() => {
                  moreOptionsOpen.value = !moreOptionsOpen.value
                }}
                className="more-options"
              >
                {moreOptionsOpen.value ? t('expenses.hideMore') : t('expenses.showMore')}{' '}
                <Icon name={moreOptionsOpen.value ? 'arrow-up' : 'arrow-down'} />
              </button>
              {Boolean(moreOptionsOpen.value) && (
                <>
                  {form.value.category !== 'INVESTMENT_LOSS' && (
                    <p className="field-label">{t('expenses.frequency')}</p>
                  )}
                  {form.value.category !== 'INVESTMENT_LOSS' && (
                    <div className="frequency-picker">
                      {each(EXPENSE_FREQUENCIES, (frequency) => (
                        <button
                          key={frequency.id}
                          type="button"
                          onClick={() => {
                            form.value.frequency = frequency.id
                          }}
                          className={cx({ selected: form.value.frequency === frequency.id })}
                        >
                          {expenseFrequencyLabel(frequency.id, frequency.label)}
                        </button>
                      ))}
                    </div>
                  )}
                  {form.value.frequency === 'CUSTOM' && (
                    <CellGroup inset className="interval-field">
                      <Field
                        modelValue={form.value.intervalDays}
                        onUpdateModelValue={(value) => {
                          form.value.intervalDays = value
                        }}
                        label={t('expenses.everyNDays')}
                        type="number"
                        inputmode="numeric"
                        placeholder="1–365"
                        required
                      />
                    </CellGroup>
                  )}
                  {form.value.frequency !== 'NONE' && (
                    <CellGroup inset className="interval-field">
                      <Field
                        modelValue={form.value.endDate}
                        onUpdateModelValue={(value) => {
                          form.value.endDate = value
                        }}
                        label={t('dashboard.endDate')}
                        type="date"
                        placeholder={t('expenses.endDatePlaceholder')}
                        clearable
                      />
                    </CellGroup>
                  )}
                  {form.value.frequency !== 'NONE' && (
                    <p className="form-hint">{t('expenses.scheduleHint')}</p>
                  )}
                  {Boolean(
                    form.value.category !== 'INVESTMENT_LOSS' && formCanChangeStatus.value,
                  ) && <p className="field-label">{t('expenses.paymentStatus')}</p>}
                  {Boolean(
                    form.value.category !== 'INVESTMENT_LOSS' && formCanChangeStatus.value,
                  ) && (
                    <div className="status-picker">
                      <button
                        type="button"
                        onClick={() => {
                          form.value.status = 'PAID'
                        }}
                        className={cx({ selected: form.value.status === 'PAID' })}
                      >
                        {t('expenses.paid')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          form.value.status = 'PLANNED'
                        }}
                        className={cx({ selected: form.value.status === 'PLANNED' })}
                      >
                        {t('expenses.planned')}
                      </button>
                    </div>
                  )}
                  {Boolean(
                    form.value.category !== 'INVESTMENT_LOSS' && formCanChangeStatus.value,
                  ) && (
                    <p className="status-hint">
                      {form.value.frequency === 'NONE'
                        ? t('expenses.plannedHint')
                        : t('expenses.firstOnlyHint')}
                    </p>
                  )}
                </>
              )}
            </div>
            <div className="sheet-footer">
              <Button type="primary" block nativeType="submit">
                {editingId.value ? t('expenses.saveChanges') : t('expenses.saveExpense')}
              </Button>
            </div>
          </form>
        </Popup>
        <Popup
          show={showPaymentForm.value}
          onUpdateShow={(value) => {
            showPaymentForm.value = value
          }}
          teleport="body"
          position="bottom"
          round
          safeAreaInsetBottom
        >
          <form onSubmit={prevent(savePayment)} className="sheet-form">
            <div className="sheet-header">
              <h2>{t('expenses.markPayment')}</h2>
            </div>
            <p className="form-hint">
              {t('expenses.paymentHint', { date: payingOccurrence.value?.date })}
            </p>
            <Field
              modelValue={paymentDate.value}
              onUpdateModelValue={(value) => {
                paymentDate.value = value
              }}
              label={t('expenses.paidOn')}
              type="date"
              required
            />
            <div className="sheet-footer">
              <Button block type="primary" nativeType="submit">
                {t('expenses.confirmPaid')}
              </Button>
            </div>
          </form>
        </Popup>
        {/* 消費詳情 */}
        <Popup
          show={showDetail.value}
          onUpdateShow={(value) => {
            showDetail.value = value
          }}
          teleport="body"
          position="bottom"
          round
          safeAreaInsetBottom
        >
          {Boolean(detailSource.value && detailOccurrence.value) && (
            <div className="sheet-form detail-sheet">
              <div className="sheet-header">
                <h2>{t('expenses.detailTitle')}</h2>
                <button
                  type="button"
                  aria-label={t('common.close')}
                  onClick={() => {
                    showDetail.value = false
                  }}
                >
                  <Icon name="cross" />
                </button>
              </div>
              <div className="sheet-scroll">
                <div className="detail-hero">
                  <span className="detail-hero__icon">
                    <Icon name={iconOf(detailOccurrence.value)} />
                  </span>
                  <strong className="detail-hero__title">{titleOf(detailOccurrence.value)}</strong>
                  <span className="detail-hero__amount">
                    −{displayAud(detailOccurrence.value.amountCents)}
                  </span>
                  <span className="detail-hero__date">
                    {dayLabel(detailOccurrence.value.date)}
                    {Boolean(detailTime.value) && <>· {detailTime.value}</>}
                  </span>
                  <span
                    className={cx([
                      'detail-hero__status',
                      detailOccurrence.value.status === 'PAID' ? 'is-paid' : 'is-planned',
                    ])}
                  >
                    <Icon name={detailOccurrence.value.status === 'PAID' ? 'passed' : 'clock-o'} />{' '}
                    {detailOccurrence.value.status !== 'PAID'
                      ? t('expenses.planned')
                      : detailSource.value.source === 'APPLE_PAY'
                        ? t('expenses.autoRecorded')
                        : t('expenses.paid')}
                  </span>
                </div>
                {Boolean(detailSource.value.needsReview) && (
                  <div className="detail-review">
                    <span>{t('expenses.needsReview')}</span>
                    <button type="button" onClick={() => confirmExpense(detailOccurrence.value)}>
                      {t('expenses.confirm')}
                    </button>
                  </div>
                )}
                <dl className="detail-list">
                  <div>
                    <dt>{t('expenses.detailPaymentMethod')}</dt>
                    <dd>{t(`expenses.paymentMethods.${getPaymentMethod(detailSource.value)}`)}</dd>
                  </div>
                  {Boolean(detailSource.value.card) && (
                    <div>
                      <dt>{t('expenses.detailCard')}</dt>
                      <dd>{detailSource.value.card}</dd>
                    </div>
                  )}
                  {Boolean(getUserNote(detailSource.value)) && (
                    <div className="detail-list__note">
                      <dt>{t('common.note')}</dt>
                      <dd>{getUserNote(detailSource.value)}</dd>
                    </div>
                  )}
                  {Boolean(detailSource.value.merchantLocation) && (
                    <div>
                      <dt>{t('expenses.detailLocation')}</dt>
                      <dd>{detailSource.value.merchantLocation}</dd>
                    </div>
                  )}
                  {detailSource.value.frequency !== 'NONE' && (
                    <div>
                      <dt>{t('expenses.frequency')}</dt>
                      <dd>
                        {expenseFrequencyLabel(
                          detailSource.value.frequency,
                          EXPENSE_FREQUENCIES.find(
                            (item) => item.id === detailSource.value.frequency,
                          )?.label,
                        )}
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt>{t('expenses.detailCategory')}</dt>
                    <dd>
                      {detailEditable.value ? (
                        <button
                          type="button"
                          aria-expanded={detailCategoryOpen.value}
                          onClick={() => {
                            detailCategoryOpen.value = !detailCategoryOpen.value
                          }}
                          className="category-chip"
                        >
                          {categoryLabelOf(detailSource.value)}{' '}
                          <Icon name={detailCategoryOpen.value ? 'arrow-up' : 'arrow-down'} />
                        </button>
                      ) : (
                        <span>{categoryLabelOf(detailSource.value)}</span>
                      )}
                    </dd>
                  </div>
                </dl>
                {Boolean(detailCategoryOpen.value) && (
                  <div className="detail-categories">
                    {Boolean(canRememberMerchant.value) && (
                      <label className="remember-merchant">
                        <input
                          checked={Boolean(rememberMerchant.value)}
                          onChange={(event) => {
                            rememberMerchant.value = event.target.checked
                          }}
                          type="checkbox"
                        />
                        <span>
                          {t('expenses.rememberMerchant', { merchant: detailMerchant.value })}
                        </span>
                      </label>
                    )}
                    {each(EXPENSE_GROUPS, (group) => (
                      <Fragment key={group.id}>
                        <p className="field-label">{expenseGroupLabel(group.id, group.label)}</p>
                        <div className="subcategory-picker">
                          {each(
                            group.categories.filter((item) => item.id !== 'INVESTMENT_LOSS'),
                            (category) => (
                              <button
                                key={category.id}
                                type="button"
                                disabled={detailSaving.value}
                                onClick={() =>
                                  saveDetail({ group: group.id, category: category.id })
                                }
                                className={cx({
                                  selected:
                                    detailSource.value.group === group.id &&
                                    detailSource.value.category === category.id,
                                })}
                              >
                                {expenseCategoryLabel(category.id, category.label)}
                              </button>
                            ),
                          )}
                        </div>
                      </Fragment>
                    ))}
                  </div>
                )}
                {Boolean(detailEditable.value) && (
                  <>
                    <button
                      type="button"
                      aria-expanded={detailMoreOpen.value}
                      onClick={() => {
                        detailMoreOpen.value = !detailMoreOpen.value
                      }}
                      className="more-options"
                    >
                      {t('expenses.moreDetails')}{' '}
                      <Icon name={detailMoreOpen.value ? 'arrow-up' : 'arrow-down'} />
                    </button>
                    {Boolean(detailMoreOpen.value) && (
                      <form onSubmit={prevent(() => saveDetail())} className="detail-more">
                        <CellGroup inset className="form-fields">
                          <Field
                            modelValue={detailForm.value.title}
                            onUpdateModelValue={(value) => {
                              detailForm.value.title = value
                            }}
                            label={t('expenses.merchantLabel')}
                            placeholder={t('expenses.merchantPlaceholder')}
                            clearable
                          />
                          <Field
                            modelValue={detailForm.value.amount}
                            onUpdateModelValue={(value) => {
                              detailForm.value.amount = value
                            }}
                            label={t('expenses.detailAmount')}
                            type="text"
                            inputmode="decimal"
                            autocomplete="off"
                          />
                          <Field
                            modelValue={detailForm.value.date}
                            onUpdateModelValue={(value) => {
                              detailForm.value.date = value
                            }}
                            label={t('common.date')}
                            type="date"
                          />
                          <Field
                            modelValue={detailForm.value.note}
                            onUpdateModelValue={(value) => {
                              detailForm.value.note = value
                            }}
                            label={t('common.note')}
                            type="textarea"
                            rows={2}
                            autosize
                            placeholder={t('common.optional')}
                            clearable
                          />
                        </CellGroup>
                      </form>
                    )}
                  </>
                )}
              </div>
              {detailDirty.value ? (
                <div className="sheet-footer detail-actions">
                  <button
                    type="button"
                    disabled={detailSaving.value}
                    onClick={() => discardDetailChanges()}
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={detailSaving.value}
                    onClick={() => saveDetail()}
                    className="is-primary"
                  >
                    {detailSaving.value ? t('common.saving') : t('expenses.saveChanges')}
                  </button>
                </div>
              ) : (
                <div className="sheet-footer detail-actions">
                  {Boolean(canChangePaymentStatus(detailSource.value)) && (
                    <button type="button" onClick={() => togglePaid(detailOccurrence.value)}>
                      {detailOccurrence.value.status === 'PAID'
                        ? t('expenses.markUnpaid')
                        : t('expenses.markPaid')}
                    </button>
                  )}
                  {!detailEditable.value && (
                    <button type="button" onClick={() => openEditor(detailOccurrence.value)}>
                      {t('common.edit')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => removeExpense(detailOccurrence.value)}
                    className="is-danger"
                  >
                    {t('common.delete')}
                  </button>
                </div>
              )}
            </div>
          )}
        </Popup>
        {/* 現金快速記帳：金額＋分類就能儲存 */}
        <Popup
          show={showCash.value}
          onUpdateShow={(value) => {
            showCash.value = value
          }}
          teleport="body"
          position="bottom"
          round
          safeAreaInsetBottom
        >
          <form onSubmit={prevent(saveCash)} className="sheet-form cash-sheet">
            <div className="sheet-header">
              <h2>
                {cashPaymentMethod.value === 'CASH'
                  ? t('expenses.cashTitle')
                  : t('receipt.sheetTitle')}
              </h2>
              <button
                type="button"
                aria-label={t('common.close')}
                onClick={() => {
                  showCash.value = false
                }}
              >
                <Icon name="cross" />
              </button>
            </div>
            <div className="sheet-scroll">
              {Boolean(unref(receiptScanEnabled)) && (
                <div className="receipt-entry">
                  <div className="receipt-entry__buttons">
                    {!receiptNoCamera.value && (
                      <Button
                        size="small"
                        round
                        plain
                        type="primary"
                        icon="photograph"
                        onClick={() => pickReceipt('camera')}
                      >
                        {t('receipt.takePhoto')}
                      </Button>
                    )}
                    <Button
                      size="small"
                      round
                      plain
                      type="primary"
                      icon="photo-o"
                      onClick={() => pickReceipt('gallery')}
                    >
                      {t('receipt.chooseFromGallery')}
                    </Button>
                  </div>
                  {Boolean(receiptNoCamera.value) && (
                    <p className="receipt-entry__hint">{t('receipt.errors.CAMERA_UNAVAILABLE')}</p>
                  )}
                  <input
                    ref={bind(receiptCameraInput)}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    tabIndex={-1}
                    aria-hidden="true"
                    onChange={onReceiptFile}
                    className="receipt-entry__file"
                  />
                  <input
                    ref={bind(receiptGalleryInput)}
                    type="file"
                    accept="image/*"
                    tabIndex={-1}
                    aria-hidden="true"
                    onChange={onReceiptFile}
                    className="receipt-entry__file"
                  />
                </div>
              )}
              <div aria-live="polite" className="cash-amount">
                <span>{t('expenses.cashAmount')}</span>
                <strong className={cx({ 'is-empty': !cashAmountCents.value })}>
                  {cashDisplay.value}
                </strong>
              </div>
              {!cashAllCategories.value ? (
                <div
                  role="group"
                  aria-label={t('expenses.quickCategoryAria')}
                  className="cash-categories"
                >
                  {each(cashQuickCategories.value, (item) => (
                    <button
                      key={`${item.group}:${item.category}`}
                      type="button"
                      aria-pressed={
                        cashGroup.value === item.group && cashCategory.value === item.category
                      }
                      aria-label={expenseCategoryLabel(item.category, item.label)}
                      onClick={() => pickCashCategory(item)}
                      className={cx({
                        selected:
                          cashGroup.value === item.group && cashCategory.value === item.category,
                      })}
                    >
                      <Icon name={getExpenseCategory(item.group, item.category).icon} />
                      <span>{expenseCategoryLabel(item.category, item.label)}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <>
                  <div className="group-picker">
                    {each(EXPENSE_GROUPS, (group) => (
                      <button
                        key={group.id}
                        type="button"
                        onClick={() =>
                          pickCashCategory({
                            group: group.id,
                            category: group.categories[0].id,
                          })
                        }
                        className={cx({ selected: cashGroup.value === group.id })}
                      >
                        <Icon name={group.icon} />
                        <span>{expenseGroupLabel(group.id, group.label)}</span>
                      </button>
                    ))}
                  </div>
                  <div className="subcategory-picker cash-subcategories">
                    {each(
                      cashSelectedGroup.value.categories.filter(
                        (item) => item.id !== 'INVESTMENT_LOSS',
                      ),
                      (category) => (
                        <button
                          key={category.id}
                          type="button"
                          onClick={() =>
                            pickCashCategory({ group: cashGroup.value, category: category.id })
                          }
                          className={cx({ selected: cashCategory.value === category.id })}
                        >
                          {expenseCategoryLabel(category.id, category.label)}
                        </button>
                      ),
                    )}
                  </div>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  cashAllCategories.value = !cashAllCategories.value
                }}
                className="cash-more-categories"
              >
                {cashAllCategories.value
                  ? t('expenses.commonCategories')
                  : t('expenses.moreCategories')}
              </button>
              <div role="group" aria-label={t('expenses.keypadAria')} className="keypad">
                {each(KEYPAD_KEYS, (key) => (
                  <button
                    key={key}
                    type="button"
                    aria-label={key === 'BACKSPACE' ? t('expenses.backspace') : key}
                    onClick={() => pressKey(key)}
                  >
                    {key === 'BACKSPACE' ? <Icon name="close" /> : <>{key}</>}
                  </button>
                ))}
              </div>
              <CellGroup inset className="form-fields cash-note">
                <Field
                  modelValue={cashNote.value}
                  onUpdateModelValue={(value) => {
                    cashNote.value = value
                  }}
                  label={t('common.note')}
                  maxlength="200"
                  placeholder={t('common.optional')}
                  clearable
                  data-testid="cash-note"
                />
              </CellGroup>
              <button
                type="button"
                aria-expanded={cashMoreOpen.value}
                onClick={() => {
                  cashMoreOpen.value = !cashMoreOpen.value
                }}
                className="more-options"
              >
                {t('expenses.cashMore')}{' '}
                <Icon name={cashMoreOpen.value ? 'arrow-up' : 'arrow-down'} />
              </button>
              {Boolean(cashMoreOpen.value) && (
                <CellGroup inset className="form-fields">
                  <Field
                    modelValue={cashDate.value}
                    onUpdateModelValue={(value) => {
                      cashDate.value = value
                    }}
                    label={t('common.date')}
                    type="date"
                    required
                  />
                  <Field
                    modelValue={cashTitle.value}
                    onUpdateModelValue={(value) => {
                      cashTitle.value = value
                    }}
                    label={t('expenses.merchantLabel')}
                    placeholder={t('expenses.merchantPlaceholder')}
                    clearable
                  />
                </CellGroup>
              )}
              <button type="button" onClick={openOtherExpense} className="add-bar__secondary">
                {t('expenses.otherExpense')}
              </button>
            </div>
            <div className="sheet-footer">
              <Button
                type="primary"
                block
                nativeType="submit"
                loading={cashSaving.value}
                disabled={!cashAmountCents.value || cashSaving.value}
              >
                {cashAmountCents.value
                  ? t('expenses.cashSave', { amount: cashDisplay.value })
                  : t('expenses.cashSaveEmpty')}
              </Button>
            </div>
          </form>
        </Popup>
        {Boolean(unref(receiptScanEnabled) && showReceiptScan.value) && (
          <ReceiptScanFlow
            show={showReceiptScan.value}
            onUpdateShow={(value) => {
              showReceiptScan.value = value
            }}
            file={receiptFile.value}
            onConfirm={applyReceipt}
          />
        )}
      </section>
    )
  },
  { name: 'ExpenseTracker' },
)
