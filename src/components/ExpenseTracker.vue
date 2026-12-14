<script setup>
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue'
import { showConfirmDialog, showToast } from 'vant'
import { useI18n } from 'vue-i18n'
import WeeklyBudgetCard from './WeeklyBudgetCard.vue'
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
import { dollarsToCents, formatAud, formatCentsInput } from '../domain/money.js'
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

const ExpenseDonutChart = defineAsyncComponent(() => import('./ExpenseDonutChart.vue'))
// 收據掃描：第一次打開時才下載元件與 OCR 引擎，不增加支出頁的載入量
const ReceiptScanFlow = defineAsyncComponent(() => import('./receipt/ReceiptScanFlow.vue'))

const { t, locale } = useI18n()
const repository = expenseRepository
const emit = defineEmits(['enable-apple-pay', 'manage-apple-pay'])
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
  void locale.value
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
  void locale.value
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
  showToast(occurrence.status === 'PAID' ? t('expenses.markedPlanned') : t('expenses.markedPaid'))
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
              amount: formatAud(expense.amountCents),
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
  () => Boolean(authToken.value) && detailEditable.value && Boolean(detailMerchant.value.trim()),
)
const detailTime = computed(() => {
  void locale.value
  const at = detailSource.value?.transactionAt
  if (!at) return ''
  const date = new Date(at)
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleTimeString(locale.value, {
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
      changes.category && (changes.category !== source.category || changes.group !== source.group)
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
    const paidAt = previousPaidAt && previousPaidAt !== source.date ? previousPaidAt : record.date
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
        message = t('expenses.merchantRememberFailed', { reason: localizeMessage(error.message) })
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
const cashDisplay = computed(() => formatAud(cashAmountCents.value))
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
/** @type {import('vue').Ref<File | null>} */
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
          amount: formatAud(data.amountCents),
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
    if (identity === authToken.value && current === budgetLoadSeq) budgetRefreshFailed.value = true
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
defineExpose({ openForm, openEditor })
</script>

<template>
  <section class="expense-page app-page">
    <header class="page-header app-page__header">
      <div>
        <h1>{{ t('expenses.title') }}</h1>
        <p>{{ t('expenses.subtitle') }}</p>
      </div>
    </header>

    <van-pull-refresh v-model="refreshing" @refresh="onPullRefresh">
      <div class="week-switcher" :aria-label="t('expenses.switchWeekAria')">
        <button type="button" :aria-label="t('common.previousWeek')" @click="moveWeek(-1)">
          <van-icon name="arrow-left" />
        </button>
        <span>{{ weekLabel }} <small>{{ t('expenses.monToSun') }}</small></span>
        <button type="button" :aria-label="t('common.nextWeek')" @click="moveWeek(1)">
          <van-icon name="arrow" />
        </button>
      </div>
      <button v-if="!isCurrentWeek" type="button" class="today-link" @click="selectCurrentWeek">
        {{ t('expenses.backToThisWeek') }}
      </button>

      <!-- A. 每週生活費預算：與首頁同一張卡、同一份設定 -->
      <WeeklyBudgetCard
        class="expense-budget"
        :budget-cents="budgetCents"
        :loaded="budgetLoaded"
        :load-failed="budgetRefreshFailed && !budgetLoaded"
        :stale="budgetRefreshFailed && budgetLoaded"
        :partial="budgetPartial"
        :summary="budgetSummary"
        :lines="budgetData.lines"
        :missing-conversion-count="budgetData.missingConversionCount"
        :range="weekRange"
        :save-budget="saveWeeklyBudget"
        @add-expense="openCash()"
        @open-line="openBudgetLine"
        @retry="refreshAll().catch(() => {})"
      />

      <!-- B. 消費分布 -->
      <section class="distribution app-page__card" aria-labelledby="distribution-title">
        <div class="section-heading">
          <h2 id="distribution-title">{{ t('expenses.distributionTitle') }}</h2>
          <div class="scope-toggle" role="group" :aria-label="t('expenses.distributionTitle')">
            <button
              type="button"
              :aria-pressed="distributionScope === 'BUDGET'"
              :class="{ active: distributionScope === 'BUDGET' }"
              @click="distributionScope = 'BUDGET'"
            >
              {{ t('expenses.scopeBudget') }}
            </button>
            <button
              type="button"
              :aria-pressed="distributionScope === 'ALL'"
              :class="{ active: distributionScope === 'ALL' }"
              @click="distributionScope = 'ALL'"
            >
              {{ t('expenses.scopeAll') }}
            </button>
          </div>
        </div>
        <p v-if="chartData.totalCents > 0" class="distribution__hint">
          {{
            distributionScope === 'BUDGET'
              ? t('expenses.scopeBudgetHint')
              : t('expenses.scopeAllHint')
          }}
        </p>
        <div v-if="chartData.totalCents > 0" class="distribution__body">
          <ExpenseDonutChart
            class="distribution__chart"
            :distribution="chartData"
            :center-label="t('expenses.spentLabel')"
            @select="selectCategoryFilter"
          />
          <ul class="distribution__legend">
            <li v-for="entry in legend" :key="entry.key">
              <button
                type="button"
                :class="{ active: filter === entry.key }"
                :aria-pressed="filter === entry.key"
                @click="selectCategoryFilter(entry)"
              >
                <span class="legend-dot" :style="{ background: entry.color }"></span>
                <span class="legend-name">{{ entry.label }}</span>
                <strong>{{ formatAud(entry.amountCents) }}</strong>
              </button>
            </li>
          </ul>
        </div>
        <p v-else-if="expensesLoaded" class="distribution__empty">
          {{ t('expenses.distributionEmpty') }}
        </p>
      </section>

      <button
        v-if="reviewExpenses.length && filter !== 'REVIEW'"
        type="button"
        class="review-banner"
        @click="filter = 'REVIEW'"
      >
        <van-icon name="info-o" />
        <span>{{ t('expenses.reviewBanner', { count: reviewExpenses.length }) }}</span>
        <strong>{{ t('expenses.reviewShow') }}</strong>
      </button>

      <!-- C. 最近消費 -->
      <section class="records-section" aria-labelledby="records-title">
        <div class="section-heading">
          <h2 id="records-title">{{ t('expenses.recent') }}</h2>
          <small>{{ t('expenses.countShort', { count: visibleExpenses.length }) }}</small>
        </div>
        <div v-if="filter !== 'ALL'" class="filter-chip">
          <span>{{
            filter === 'REVIEW'
              ? t('expenses.reviewFilter')
              : t('expenses.filterCategory', {
                  name: categoryLabelOf(filterCategory),
                })
          }}</span>
          <button type="button" @click="filter = 'ALL'">
            {{ t('expenses.clearFilter') }}
          </button>
        </div>
        <div v-if="!expensesLoaded && expensesLoadFailed" class="empty-card" role="alert">
          <strong>{{ t('expenses.loadFailed') }}</strong>
          <span>{{ t('expenses.loadFailedHint') }}</span>
          <van-button size="small" round plain type="primary" @click="retryLoad">
            {{ t('expenses.retry') }}
          </van-button>
        </div>
        <div v-else-if="!expensesLoaded" class="empty-card" aria-live="polite">
          <span>{{ t('weeklyBudget.loading') }}</span>
        </div>
        <div v-else-if="visibleExpenses.length === 0" class="empty-card">
          <strong>{{
            filter === 'ALL' ? t('expenses.noExpenses') : t('expenses.noneInCategory')
          }}</strong>
          <span>{{ t('expenses.startHint') }}</span>
        </div>
        <div v-for="day in dayGroups" :key="day.date" class="day-group">
          <h3 class="day-group__title">{{ dayLabel(day.date) }}</h3>
          <div class="day-group__list">
            <button
              v-for="expense in day.items"
              :key="expense.occurrenceId"
              type="button"
              class="expense-row"
              :aria-label="`${titleOf(expense)} ${categoryLabelOf(expense)} −${formatAud(expense.amountCents)}`"
              @click="openDetail(expense)"
            >
              <span class="expense-row__icon"><van-icon :name="iconOf(expense)" /></span>
              <span class="expense-row__info">
                <strong>{{ titleOf(expense) }}</strong>
                <span>
                  {{ categoryLabelOf(expense) }} · {{ sourceLabelOf(expense) }}
                  <em v-if="expense.status !== 'PAID'" class="planned-tag">{{
                    t('expenses.planned')
                  }}</em>
                  <em v-if="expense.needsReview" class="review-tag">{{
                    t('expenses.needsReview')
                  }}</em>
                </span>
              </span>
              <strong :class="['expense-row__amount', { 'is-planned': expense.status !== 'PAID' }]"
                >−{{ formatAud(expense.amountCents) }}</strong
              >
              <van-icon class="expense-row__chevron" name="arrow" />
            </button>
          </div>
        </div>
        <p v-if="summary.plannedCents" class="planned-note">
          {{ t('expenses.planned') }} {{ formatAud(summary.plannedCents) }} ·
          {{ t('expenses.recurringNote') }}
        </p>
      </section>

      <p v-if="summary.investmentLossCents" class="investment-note">
        {{
          t('expenses.investmentLossRecorded', {
            amount: formatAud(summary.investmentLossCents),
          })
        }}
      </p>
      <section
        v-if="applePayMode === 'card'"
        class="apple-pay-card"
        aria-labelledby="apple-pay-title"
      >
        <van-icon name="phone-o" class="apple-pay-card__icon" />
        <div>
          <h2 id="apple-pay-title">{{ t('expenses.applePayTitle') }}</h2>
          <p>{{ t('expenses.applePaySubtitle') }}</p>
          <ul>
            <li>{{ t('expenses.applePayPoint1') }}</li>
            <li>{{ t('expenses.applePayPoint2') }}</li>
            <li>{{ t('expenses.applePayPoint3') }}</li>
          </ul>
        </div>
        <van-button
          class="apple-pay-card__cta"
          type="primary"
          size="small"
          round
          @click="emit('enable-apple-pay')"
          >{{
            applePayStatus?.setupState === 'PAIRING' || applePayStatus?.setupState === 'LINKED'
              ? t('expenses.applePayContinue')
              : t('expenses.applePayStart')
          }}</van-button
        >
      </section>
      <section
        v-else-if="applePayMode === 'status'"
        class="apple-pay-status"
        aria-labelledby="apple-pay-status-title"
      >
        <van-icon
          :name="applePayStatus?.setupState === 'VERIFIED' ? 'passed' : 'clock-o'"
          class="apple-pay-card__icon"
        />
        <div>
          <h2 id="apple-pay-status-title">{{ t('expenses.applePayTitle') }}</h2>
          <p>
            {{
              applePayStatus?.setupState === 'VERIFIED'
                ? t('expenses.applePayVerified')
                : t('expenses.applePayWaiting')
            }}
          </p>
        </div>
        <button type="button" @click="emit('manage-apple-pay')">
          {{ t('expenses.applePayManage') }}
        </button>
      </section>
    </van-pull-refresh>

    <!-- D. 新增支出：主要是現金支出；其他支出、固定帳單走完整表單 -->
    <div class="add-bar">
      <van-button type="primary" block round icon="plus" @click="openCash()">{{
        t('expenses.addCash')
      }}</van-button>
      <button type="button" class="add-bar__secondary" @click="openEditor()">
        {{ t('expenses.otherExpense') }}
      </button>
    </div>

    <van-popup
      v-model:show="showForm"
      teleport="body"
      position="bottom"
      round
      safe-area-inset-bottom
      @opened="focusAmount"
    >
      <form class="sheet-form" @submit.prevent="saveExpense">
        <div class="sheet-header">
          <div>
            <h2>{{ editingId ? t('expenses.edit') : t('expenses.add') }}</h2>
          </div>
          <button type="button" :aria-label="t('common.close')" @click="showForm = false">
            <van-icon name="cross" />
          </button>
        </div>
        <div class="sheet-scroll">
          <label class="amount-hero">
            <span class="amount-hero__currency">AUD $</span>
            <input
              ref="amountInput"
              v-model="form.amount"
              class="amount-hero__input"
              type="text"
              inputmode="decimal"
              enterkeyhint="done"
              placeholder="0.00"
              :aria-label="t('expenses.amountAria')"
              autocomplete="off"
            />
          </label>
          <div
            v-if="!showAllCategories"
            class="quick-categories"
            role="group"
            :aria-label="t('expenses.quickCategoryAria')"
          >
            <button
              v-for="item in quickCategories"
              :key="`${item.group}:${item.category}`"
              type="button"
              :class="{
                selected: form.group === item.group && form.category === item.category,
              }"
              @click="pickQuickCategory(item)"
            >
              {{ expenseCategoryLabel(item.category, item.label) }}
            </button>
            <button type="button" class="quick-categories__more" @click="showAllCategories = true">
              {{ t('expenses.moreCategories') }}
            </button>
          </div>
          <template v-else>
            <p class="field-label">{{ t('expenses.group') }}</p>
            <div class="group-picker">
              <button
                v-for="group in EXPENSE_GROUPS"
                :key="group.id"
                type="button"
                :class="{ selected: form.group === group.id }"
                @click="selectGroup(group)"
              >
                <van-icon :name="group.icon" /><span>{{
                  expenseGroupLabel(group.id, group.label)
                }}</span>
              </button>
            </div>
            <p class="field-label">{{ t('expenses.subcategory') }}</p>
            <div class="subcategory-picker">
              <button
                v-for="category in selectedGroup.categories"
                :key="category.id"
                type="button"
                :class="{ selected: form.category === category.id }"
                @click="selectCategory(category)"
              >
                {{ expenseCategoryLabel(category.id, category.label) }}
              </button>
            </div>
          </template>
          <p v-if="form.category === 'INVESTMENT_LOSS'" class="form-hint">
            {{ t('expenses.investmentHint') }}
          </p>
          <van-cell-group inset class="form-fields">
            <van-field v-model="form.date" :label="t('common.date')" type="date" required />
            <van-field
              v-if="authToken && form.status === 'PAID'"
              v-model="form.paidAt"
              :label="t('expenses.paidOn')"
              type="date"
              required
            />
            <van-field
              v-model="form.title"
              :label="t('expenses.merchantLabel')"
              :placeholder="t('expenses.merchantPlaceholder')"
              clearable
            />
            <van-field
              v-model="form.note"
              :label="t('common.note')"
              type="textarea"
              rows="1"
              autosize
              maxlength="200"
              :placeholder="t('common.optional')"
              clearable
            />
          </van-cell-group>
          <p class="field-label">
            {{ t('expenses.detailPaymentMethod') }}
            <span class="field-optional">{{ t('common.optional') }}</span>
          </p>
          <div
            class="frequency-picker"
            role="group"
            :aria-label="t('expenses.detailPaymentMethod')"
          >
            <button
              type="button"
              :class="{ selected: !form.paymentMethod }"
              @click="form.paymentMethod = ''"
            >
              {{ t('expenses.paymentMethodNone') }}
            </button>
            <button
              v-for="method in FORM_PAYMENT_METHODS"
              :key="method"
              type="button"
              :class="{ selected: form.paymentMethod === method }"
              @click="form.paymentMethod = method"
            >
              {{ t(`expenses.paymentMethods.${method}`) }}
            </button>
          </div>
          <button
            type="button"
            class="more-options"
            :aria-expanded="moreOptionsOpen"
            @click="moreOptionsOpen = !moreOptionsOpen"
          >
            {{ moreOptionsOpen ? t('expenses.hideMore') : t('expenses.showMore') }}
            <van-icon :name="moreOptionsOpen ? 'arrow-up' : 'arrow-down'" />
          </button>
          <template v-if="moreOptionsOpen">
            <p v-if="form.category !== 'INVESTMENT_LOSS'" class="field-label">
              {{ t('expenses.frequency') }}
            </p>
            <div v-if="form.category !== 'INVESTMENT_LOSS'" class="frequency-picker">
              <button
                v-for="frequency in EXPENSE_FREQUENCIES"
                :key="frequency.id"
                type="button"
                :class="{ selected: form.frequency === frequency.id }"
                @click="form.frequency = frequency.id"
              >
                {{ expenseFrequencyLabel(frequency.id, frequency.label) }}
              </button>
            </div>
            <van-cell-group v-if="form.frequency === 'CUSTOM'" inset class="interval-field"
              ><van-field
                v-model="form.intervalDays"
                :label="t('expenses.everyNDays')"
                type="number"
                inputmode="numeric"
                placeholder="1–365"
                required
            /></van-cell-group>
            <van-cell-group v-if="form.frequency !== 'NONE'" inset class="interval-field">
              <van-field
                v-model="form.endDate"
                :label="t('dashboard.endDate')"
                type="date"
                :placeholder="t('expenses.endDatePlaceholder')"
                clearable
              />
            </van-cell-group>
            <p v-if="form.frequency !== 'NONE'" class="form-hint">
              {{ t('expenses.scheduleHint') }}
            </p>
            <p
              v-if="form.category !== 'INVESTMENT_LOSS' && formCanChangeStatus"
              class="field-label"
            >
              {{ t('expenses.paymentStatus') }}
            </p>
            <div
              v-if="form.category !== 'INVESTMENT_LOSS' && formCanChangeStatus"
              class="status-picker"
            >
              <button
                type="button"
                :class="{ selected: form.status === 'PAID' }"
                @click="form.status = 'PAID'"
              >
                {{ t('expenses.paid') }}</button
              ><button
                type="button"
                :class="{ selected: form.status === 'PLANNED' }"
                @click="form.status = 'PLANNED'"
              >
                {{ t('expenses.planned') }}
              </button>
            </div>
            <p
              v-if="form.category !== 'INVESTMENT_LOSS' && formCanChangeStatus"
              class="status-hint"
            >
              {{
                form.frequency === 'NONE' ? t('expenses.plannedHint') : t('expenses.firstOnlyHint')
              }}
            </p>
          </template>
        </div>
        <div class="sheet-footer">
          <van-button type="primary" block native-type="submit">{{
            editingId ? t('expenses.saveChanges') : t('expenses.saveExpense')
          }}</van-button>
        </div>
      </form>
    </van-popup>
    <van-popup
      v-model:show="showPaymentForm"
      teleport="body"
      position="bottom"
      round
      safe-area-inset-bottom
    >
      <form class="sheet-form" @submit.prevent="savePayment">
        <div class="sheet-header">
          <h2>{{ t('expenses.markPayment') }}</h2>
        </div>
        <p class="form-hint">
          {{ t('expenses.paymentHint', { date: payingOccurrence?.date }) }}
        </p>
        <van-field v-model="paymentDate" :label="t('expenses.paidOn')" type="date" required />
        <div class="sheet-footer">
          <van-button block type="primary" native-type="submit">{{
            t('expenses.confirmPaid')
          }}</van-button>
        </div>
      </form>
    </van-popup>

    <!-- 消費詳情 -->
    <van-popup
      v-model:show="showDetail"
      teleport="body"
      position="bottom"
      round
      safe-area-inset-bottom
    >
      <div v-if="detailSource && detailOccurrence" class="sheet-form detail-sheet">
        <div class="sheet-header">
          <h2>{{ t('expenses.detailTitle') }}</h2>
          <button type="button" :aria-label="t('common.close')" @click="showDetail = false">
            <van-icon name="cross" />
          </button>
        </div>
        <div class="sheet-scroll">
          <div class="detail-hero">
            <span class="detail-hero__icon"><van-icon :name="iconOf(detailOccurrence)" /></span>
            <strong class="detail-hero__title">{{ titleOf(detailOccurrence) }}</strong>
            <span class="detail-hero__amount">−{{ formatAud(detailOccurrence.amountCents) }}</span>
            <span class="detail-hero__date"
              >{{ dayLabel(detailOccurrence.date)
              }}<template v-if="detailTime"> · {{ detailTime }}</template></span
            >
            <span
              :class="[
                'detail-hero__status',
                detailOccurrence.status === 'PAID' ? 'is-paid' : 'is-planned',
              ]"
            >
              <van-icon :name="detailOccurrence.status === 'PAID' ? 'passed' : 'clock-o'" />
              {{
                detailOccurrence.status !== 'PAID'
                  ? t('expenses.planned')
                  : detailSource.source === 'APPLE_PAY'
                    ? t('expenses.autoRecorded')
                    : t('expenses.paid')
              }}
            </span>
          </div>

          <div v-if="detailSource.needsReview" class="detail-review">
            <span>{{ t('expenses.needsReview') }}</span>
            <button type="button" @click="confirmExpense(detailOccurrence)">
              {{ t('expenses.confirm') }}
            </button>
          </div>

          <dl class="detail-list">
            <div>
              <dt>{{ t('expenses.detailPaymentMethod') }}</dt>
              <dd>
                {{ t(`expenses.paymentMethods.${getPaymentMethod(detailSource)}`) }}
              </dd>
            </div>
            <div v-if="detailSource.card">
              <dt>{{ t('expenses.detailCard') }}</dt>
              <dd>{{ detailSource.card }}</dd>
            </div>
            <div v-if="getUserNote(detailSource)" class="detail-list__note">
              <dt>{{ t('common.note') }}</dt>
              <dd>{{ getUserNote(detailSource) }}</dd>
            </div>
            <div v-if="detailSource.merchantLocation">
              <dt>{{ t('expenses.detailLocation') }}</dt>
              <dd>{{ detailSource.merchantLocation }}</dd>
            </div>
            <div v-if="detailSource.frequency !== 'NONE'">
              <dt>{{ t('expenses.frequency') }}</dt>
              <dd>
                {{
                  expenseFrequencyLabel(
                    detailSource.frequency,
                    EXPENSE_FREQUENCIES.find((item) => item.id === detailSource.frequency)?.label,
                  )
                }}
              </dd>
            </div>
            <div>
              <dt>{{ t('expenses.detailCategory') }}</dt>
              <dd>
                <button
                  v-if="detailEditable"
                  type="button"
                  class="category-chip"
                  :aria-expanded="detailCategoryOpen"
                  @click="detailCategoryOpen = !detailCategoryOpen"
                >
                  {{ categoryLabelOf(detailSource) }}
                  <van-icon :name="detailCategoryOpen ? 'arrow-up' : 'arrow-down'" />
                </button>
                <span v-else>{{ categoryLabelOf(detailSource) }}</span>
              </dd>
            </div>
          </dl>

          <div v-if="detailCategoryOpen" class="detail-categories">
            <label v-if="canRememberMerchant" class="remember-merchant">
              <input v-model="rememberMerchant" type="checkbox" />
              <span>{{ t('expenses.rememberMerchant', { merchant: detailMerchant }) }}</span>
            </label>
            <template v-for="group in EXPENSE_GROUPS" :key="group.id">
              <p class="field-label">
                {{ expenseGroupLabel(group.id, group.label) }}
              </p>
              <div class="subcategory-picker">
                <button
                  v-for="category in group.categories.filter(
                    (item) => item.id !== 'INVESTMENT_LOSS',
                  )"
                  :key="category.id"
                  type="button"
                  :disabled="detailSaving"
                  :class="{
                    selected:
                      detailSource.group === group.id && detailSource.category === category.id,
                  }"
                  @click="saveDetail({ group: group.id, category: category.id })"
                >
                  {{ expenseCategoryLabel(category.id, category.label) }}
                </button>
              </div>
            </template>
          </div>

          <template v-if="detailEditable">
            <button
              type="button"
              class="more-options"
              :aria-expanded="detailMoreOpen"
              @click="detailMoreOpen = !detailMoreOpen"
            >
              {{ t('expenses.moreDetails') }}
              <van-icon :name="detailMoreOpen ? 'arrow-up' : 'arrow-down'" />
            </button>
            <form v-if="detailMoreOpen" class="detail-more" @submit.prevent="saveDetail()">
              <van-cell-group inset class="form-fields">
                <van-field
                  v-model="detailForm.title"
                  :label="t('expenses.merchantLabel')"
                  :placeholder="t('expenses.merchantPlaceholder')"
                  clearable
                />
                <van-field
                  v-model="detailForm.amount"
                  :label="t('expenses.detailAmount')"
                  type="text"
                  inputmode="decimal"
                  autocomplete="off"
                />
                <van-field v-model="detailForm.date" :label="t('common.date')" type="date" />
                <van-field
                  v-model="detailForm.note"
                  :label="t('common.note')"
                  type="textarea"
                  rows="2"
                  autosize
                  :placeholder="t('common.optional')"
                  clearable
                />
              </van-cell-group>
            </form>
          </template>
        </div>
        <div v-if="detailDirty" class="sheet-footer detail-actions">
          <button type="button" :disabled="detailSaving" @click="discardDetailChanges()">
            {{ t('common.cancel') }}
          </button>
          <button type="button" class="is-primary" :disabled="detailSaving" @click="saveDetail()">
            {{ detailSaving ? t('common.saving') : t('expenses.saveChanges') }}
          </button>
        </div>
        <div v-else class="sheet-footer detail-actions">
          <button
            v-if="canChangePaymentStatus(detailSource)"
            type="button"
            @click="togglePaid(detailOccurrence)"
          >
            {{
              detailOccurrence.status === 'PAID' ? t('expenses.markUnpaid') : t('expenses.markPaid')
            }}
          </button>
          <button v-if="!detailEditable" type="button" @click="openEditor(detailOccurrence)">
            {{ t('common.edit') }}
          </button>
          <button type="button" class="is-danger" @click="removeExpense(detailOccurrence)">
            {{ t('common.delete') }}
          </button>
        </div>
      </div>
    </van-popup>

    <!-- 現金快速記帳：金額＋分類就能儲存 -->
    <van-popup
      v-model:show="showCash"
      teleport="body"
      position="bottom"
      round
      safe-area-inset-bottom
    >
      <form class="sheet-form cash-sheet" @submit.prevent="saveCash">
        <div class="sheet-header">
          <h2>
            {{ cashPaymentMethod === 'CASH' ? t('expenses.cashTitle') : t('receipt.sheetTitle') }}
          </h2>
          <button type="button" :aria-label="t('common.close')" @click="showCash = false">
            <van-icon name="cross" />
          </button>
        </div>
        <div class="sheet-scroll">
          <div v-if="receiptScanEnabled" class="receipt-entry">
            <div class="receipt-entry__buttons">
              <van-button
                v-if="!receiptNoCamera"
                size="small"
                round
                plain
                type="primary"
                icon="photograph"
                @click="pickReceipt('camera')"
                >{{ t('receipt.takePhoto') }}</van-button
              >
              <van-button
                size="small"
                round
                plain
                type="primary"
                icon="photo-o"
                @click="pickReceipt('gallery')"
                >{{ t('receipt.chooseFromGallery') }}</van-button
              >
            </div>
            <p v-if="receiptNoCamera" class="receipt-entry__hint">
              {{ t('receipt.errors.CAMERA_UNAVAILABLE') }}
            </p>
            <input
              ref="receiptCameraInput"
              class="receipt-entry__file"
              type="file"
              accept="image/*"
              capture="environment"
              tabindex="-1"
              aria-hidden="true"
              @change="onReceiptFile"
            />
            <input
              ref="receiptGalleryInput"
              class="receipt-entry__file"
              type="file"
              accept="image/*"
              tabindex="-1"
              aria-hidden="true"
              @change="onReceiptFile"
            />
          </div>
          <div class="cash-amount" aria-live="polite">
            <span>{{ t('expenses.cashAmount') }}</span>
            <strong :class="{ 'is-empty': !cashAmountCents }">{{ cashDisplay }}</strong>
          </div>
          <div
            v-if="!cashAllCategories"
            class="cash-categories"
            role="group"
            :aria-label="t('expenses.quickCategoryAria')"
          >
            <button
              v-for="item in cashQuickCategories"
              :key="`${item.group}:${item.category}`"
              type="button"
              :aria-pressed="cashGroup === item.group && cashCategory === item.category"
              :aria-label="expenseCategoryLabel(item.category, item.label)"
              :class="{
                selected: cashGroup === item.group && cashCategory === item.category,
              }"
              @click="pickCashCategory(item)"
            >
              <van-icon :name="getExpenseCategory(item.group, item.category).icon" />
              <span>{{ expenseCategoryLabel(item.category, item.label) }}</span>
            </button>
          </div>
          <template v-else>
            <div class="group-picker">
              <button
                v-for="group in EXPENSE_GROUPS"
                :key="group.id"
                type="button"
                :class="{ selected: cashGroup === group.id }"
                @click="
                  pickCashCategory({
                    group: group.id,
                    category: group.categories[0].id,
                  })
                "
              >
                <van-icon :name="group.icon" /><span>{{
                  expenseGroupLabel(group.id, group.label)
                }}</span>
              </button>
            </div>
            <div class="subcategory-picker cash-subcategories">
              <button
                v-for="category in cashSelectedGroup.categories.filter(
                  (item) => item.id !== 'INVESTMENT_LOSS',
                )"
                :key="category.id"
                type="button"
                :class="{ selected: cashCategory === category.id }"
                @click="pickCashCategory({ group: cashGroup, category: category.id })"
              >
                {{ expenseCategoryLabel(category.id, category.label) }}
              </button>
            </div>
          </template>
          <button
            type="button"
            class="cash-more-categories"
            @click="cashAllCategories = !cashAllCategories"
          >
            {{ cashAllCategories ? t('expenses.commonCategories') : t('expenses.moreCategories') }}
          </button>

          <div class="keypad" role="group" :aria-label="t('expenses.keypadAria')">
            <button
              v-for="key in KEYPAD_KEYS"
              :key="key"
              type="button"
              :aria-label="key === 'BACKSPACE' ? t('expenses.backspace') : key"
              @click="pressKey(key)"
            >
              <van-icon v-if="key === 'BACKSPACE'" name="close" />
              <template v-else>{{ key }}</template>
            </button>
          </div>

          <van-cell-group inset class="form-fields cash-note">
            <van-field
              v-model="cashNote"
              :label="t('common.note')"
              maxlength="200"
              :placeholder="t('common.optional')"
              clearable
              data-testid="cash-note"
            />
          </van-cell-group>
          <button
            type="button"
            class="more-options"
            :aria-expanded="cashMoreOpen"
            @click="cashMoreOpen = !cashMoreOpen"
          >
            {{ t('expenses.cashMore') }}
            <van-icon :name="cashMoreOpen ? 'arrow-up' : 'arrow-down'" />
          </button>
          <van-cell-group v-if="cashMoreOpen" inset class="form-fields">
            <van-field v-model="cashDate" :label="t('common.date')" type="date" required />
            <van-field
              v-model="cashTitle"
              :label="t('expenses.merchantLabel')"
              :placeholder="t('expenses.merchantPlaceholder')"
              clearable
            />
          </van-cell-group>
          <button type="button" class="add-bar__secondary" @click="openOtherExpense">
            {{ t('expenses.otherExpense') }}
          </button>
        </div>
        <div class="sheet-footer">
          <van-button
            type="primary"
            block
            native-type="submit"
            :loading="cashSaving"
            :disabled="!cashAmountCents || cashSaving"
            >{{
              cashAmountCents
                ? t('expenses.cashSave', { amount: cashDisplay })
                : t('expenses.cashSaveEmpty')
            }}</van-button
          >
        </div>
      </form>
    </van-popup>
    <ReceiptScanFlow
      v-if="receiptScanEnabled && showReceiptScan"
      v-model:show="showReceiptScan"
      :file="receiptFile"
      @confirm="applyReceipt"
    />
  </section>
</template>

<style scoped>
.receipt-entry {
  margin-bottom: var(--space-row);
}
.receipt-entry__buttons {
  display: flex;
  gap: var(--space-1);
}
.receipt-entry__buttons > * {
  flex: 1;
}
.receipt-entry__hint {
  margin: var(--space-1) 0 0;
  color: var(--color-muted);
  font-size: var(--font-caption);
}
.receipt-entry__file {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}
.expense-page {
  width: 100%;
  color: #1b2a3b;
}
.week-switcher,
.section-heading,
.sheet-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.header-action {
  flex: none;
  max-width: 48%;
  padding-inline: 12px;
  white-space: normal;
}
.today-link {
  min-height: 38px;
  border: 0;
  background: transparent;
  color: #1976d2;
  border-radius: 999px;
  padding: 8px 12px;
  font-size: 12px;
  font-weight: 700;
}
.week-switcher {
  margin-top: 10px;
  padding: 3px;
  border-radius: 13px;
  border: 1px solid #e6edf5;
  background: #f8fafc;
  text-align: center;
}
.week-switcher button {
  width: 42px;
  height: 42px;
  border: 0;
  background: transparent;
  color: #345474;
  font-size: 15px;
}
.week-switcher span {
  font-size: 14px;
  font-weight: 800;
}
.week-switcher small {
  display: block;
  margin-top: 2px;
  font-size: 10px;
  color: #8290a0;
  font-weight: 400;
}
.section-heading {
  margin: 0 2px 12px;
}
.section-heading h2 {
  margin: 0;
  font-size: var(--font-heading);
  letter-spacing: -0.02em;
}
.section-heading small {
  color: #8290a0;
  font-size: 12px;
}
.review-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 48px;
  padding: 10px 14px;
  border: 1px solid #fde68a;
  border-radius: var(--page-card-radius, 16px);
  background: #fffbeb;
  color: #92400e;
  font: inherit;
  font-size: 13px;
  text-align: left;
}
.review-banner span {
  flex: 1;
}
.review-banner strong {
  color: #b45309;
}
.empty-card {
  display: flex;
  align-items: center;
  flex-direction: column;
  gap: 9px;
  padding: 17px 14px;
  border: 1px dashed #d7e3f0;
  border-radius: 20px;
  background: #fff;
  text-align: center;
}
.empty-card span {
  color: #8290a0;
  font-size: 12px;
  line-height: 1.5;
}
.sheet-form {
  display: flex;
  flex-direction: column;
  max-height: min(88dvh, 760px);
  background: #f5f7fa;
}
.sheet-header {
  flex: none;
  padding: 19px 20px 12px;
}
.sheet-header h2 {
  margin: 0;
  font-size: 21px;
}
.sheet-header button {
  width: 36px;
  height: 36px;
  border: 0;
  border-radius: 50%;
  background: #eaf1f9;
  color: #345474;
}
.sheet-scroll {
  overflow: auto;
  padding: 0 16px 22px;
  overscroll-behavior: contain;
}
.field-label {
  margin: 18px 4px 10px;
  font-size: 13px;
  font-weight: 800;
}
.field-optional {
  margin-left: 6px;
  color: var(--color-muted);
  font-weight: 600;
}
.amount-hero {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin: 4px 0 14px;
  padding: 14px 16px;
  border: 1.5px solid var(--color-border);
  border-radius: var(--radius-medium);
  background: var(--color-surface);
}
.amount-hero:focus-within {
  border-color: var(--color-primary);
}
.amount-hero__currency {
  flex: none;
  color: var(--color-muted);
  font-size: 15px;
  font-weight: 700;
}
.amount-hero__input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--color-heading);
  font: inherit;
  font-size: 34px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  outline: none;
}
.quick-categories {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 14px;
}
.quick-categories button,
.more-options {
  min-height: var(--touch-target);
  padding: 0 14px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-surface);
  color: var(--color-heading);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
}
.quick-categories button.selected {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary);
}
.quick-categories .quick-categories__more {
  border-style: dashed;
  color: var(--color-primary);
}
.more-options {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  margin: 12px 0 4px;
  border: 0;
  border-radius: var(--radius-medium);
  background: transparent;
  color: var(--color-primary);
  font-size: 13px;
}
.group-picker {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
}
.group-picker button {
  display: flex;
  align-items: center;
  flex-direction: column;
  justify-content: center;
  gap: 6px;
  min-height: 65px;
  padding: 6px 2px;
  border: 1px solid #e6edf5;
  border-radius: 12px;
  background: #fff;
  color: #657588;
  font-size: 10px;
}
.group-picker button .van-icon {
  font-size: 19px;
}
.group-picker button.selected {
  border-color: #1976d2;
  background: #eaf3fe;
  color: #166dd1;
  font-weight: 800;
}
.subcategory-picker,
.frequency-picker {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.subcategory-picker button,
.frequency-picker button {
  min-height: 38px;
  padding: 0 12px;
  border: 1px solid #e6edf5;
  border-radius: 11px;
  background: #fff;
  color: #657588;
  font-size: 12px;
  font-weight: 700;
}
.subcategory-picker button.selected,
.frequency-picker button.selected {
  border-color: #1976d2;
  background: #eaf3fe;
  color: #166dd1;
}
.form-hint {
  margin: 10px 4px 0;
  color: #657588;
  font-size: 11px;
  line-height: 1.5;
}
.interval-field {
  margin-top: 12px;
}
.form-fields {
  margin: 20px 0 0;
}
.status-picker {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 9px;
}
.status-picker button {
  min-height: 43px;
  border: 1px solid #e6edf5;
  border-radius: 11px;
  background: #fff;
  color: #657588;
  font-weight: 700;
}
.status-picker button.selected {
  border-color: #1976d2;
  background: #eaf3fe;
  color: #166dd1;
}
.status-hint {
  margin: 9px 4px 0;
  color: #8290a0;
  font-size: 11px;
}
.sheet-footer {
  flex: none;
  padding: 12px 16px 14px;
  border-top: 1px solid #e6edf5;
  background: #fff;
}
.sheet-footer .van-button {
  height: 48px;
  border: 0;
  border-radius: 12px;
  background: #1989fa;
  font-weight: 800;
}
@media (min-width: 720px) {
  .expense-page {
    max-width: 820px;
    margin: auto;
  }
  .group-picker {
    grid-template-columns: repeat(5, 1fr);
  }
}
@media (max-width: 370px) {
  .group-picker {
    grid-template-columns: repeat(4, 1fr);
  }
}

.page-header,
.section-heading,
.sheet-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.page-header {
  gap: 10px;
}
.week-switcher {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.today-link {
  display: block;
  margin: 4px auto 0;
}
.expense-budget,
.distribution,
.records-section {
  margin-top: var(--page-section-gap, 16px);
}
.distribution {
  padding: 15px 16px;
}
.scope-toggle {
  display: inline-flex;
  padding: 3px;
  border-radius: 999px;
  background: var(--color-surface-muted, #eef2f7);
}
.scope-toggle button {
  min-height: 32px;
  padding: 0 12px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--color-muted, #657588);
  font: inherit;
  font-size: 12px;
  font-weight: 700;
}
.scope-toggle button.active {
  background: var(--color-surface, #fff);
  color: var(--color-primary, #1268da);
  box-shadow: 0 1px 4px #1d426a1a;
}
.distribution__hint,
.distribution__empty {
  margin: -4px 2px 8px;
  color: var(--color-muted, #8290a0);
  font-size: 12px;
}
.distribution__body {
  display: grid;
  grid-template-columns: 128px minmax(0, 1fr);
  align-items: center;
  gap: 14px;
}
.distribution__body .distribution__chart {
  width: 128px;
  height: 128px;
}
.distribution__legend {
  margin: 0;
  padding: 0;
  list-style: none;
}
.distribution__legend button {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 40px;
  padding: 0 6px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--color-heading, #1b2a3b);
  font: inherit;
  font-size: 13px;
  text-align: left;
}
.distribution__legend button.active {
  background: var(--color-primary-soft, #eaf3fe);
}
.legend-dot {
  flex: none;
  width: 9px;
  height: 9px;
  border-radius: 50%;
}
.legend-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.distribution__legend strong {
  font-variant-numeric: tabular-nums;
}
.filter-chip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 0 0 10px;
  padding: 6px 6px 6px 12px;
  border-radius: 999px;
  background: var(--color-primary-soft, #eaf3fe);
  color: var(--color-primary, #1268da);
  font-size: 12px;
  font-weight: 700;
}
.filter-chip button {
  min-height: 30px;
  padding: 0 10px;
  border: 0;
  border-radius: 999px;
  background: var(--color-surface, #fff);
  color: inherit;
  font: inherit;
}
.day-group + .day-group {
  margin-top: 14px;
}
.day-group__title {
  margin: 0 2px 8px;
  color: var(--color-muted, #657588);
  font-size: 12px;
  font-weight: 700;
}
.day-group__list {
  overflow: hidden;
  border: 1px solid #e6edf5;
  border-radius: 16px;
  background: var(--color-surface, #fff);
}
.expense-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 64px;
  padding: 10px 12px 10px 14px;
  border: 0;
  border-bottom: 1px solid #edf1f5;
  background: transparent;
  color: var(--color-heading, #1b2a3b);
  font: inherit;
  text-align: left;
}
.expense-row:last-child {
  border-bottom: 0;
}
.expense-row__icon,
.detail-hero__icon {
  display: grid;
  flex: none;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: #eaf3fe;
  color: var(--color-primary, #1268da);
  font-size: 19px;
}
.expense-row__info {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}
.expense-row__info strong {
  overflow: hidden;
  font-size: 15px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.expense-row__info span {
  color: var(--color-muted, #8290a0);
  font-size: 12px;
}
.planned-tag,
.review-tag {
  margin-left: 4px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  font-style: normal;
  font-weight: 700;
}
.planned-tag {
  background: #fff1df;
  color: #ac752d;
}
.review-tag {
  background: #fef3c7;
  color: #92400e;
}
.expense-row__amount {
  flex: none;
  font-size: 16px;
  font-variant-numeric: tabular-nums;
}
.expense-row__amount.is-planned {
  color: var(--color-muted, #8290a0);
}
.expense-row__chevron {
  flex: none;
  color: #b6c1cd;
  font-size: 13px;
}
.planned-note,
.investment-note {
  margin: 12px 2px 0;
  color: var(--color-muted, #8290a0);
  font-size: 12px;
  line-height: 1.5;
}
.apple-pay-card {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 12px;
  align-items: start;
  margin-top: 14px;
  padding: 14px;
  border: 1px solid #dbe6f3;
  border-radius: 16px;
  background: var(--color-surface, #fff);
}
.apple-pay-card__icon {
  grid-row: span 2;
  color: var(--color-primary, #1268da);
  font-size: 22px;
}
.apple-pay-card h2 {
  margin: 0;
  font-size: 14px;
}
.apple-pay-card p {
  margin: 2px 0 0;
  color: var(--color-muted, #657588);
  font-size: 12px;
  line-height: 1.5;
}
.apple-pay-card ul {
  margin: 6px 0 0;
  padding-left: 16px;
  color: var(--color-text, #34465a);
  font-size: 12px;
  line-height: 1.6;
}
.apple-pay-card__cta {
  grid-column: 2;
  justify-self: start;
  min-width: 112px;
  height: 36px;
  margin-top: 6px;
  font-weight: 700;
}
.apple-pay-status {
  display: grid;
  grid-template-columns: auto 1fr auto;
  gap: 10px;
  align-items: center;
  margin-top: 14px;
  padding: 10px 12px;
  border: 1px solid #dbe6f3;
  border-radius: 14px;
  background: var(--color-surface, #fff);
}
.apple-pay-status h2 {
  margin: 0;
  font-size: 13px;
}
.apple-pay-status p {
  margin: 0;
  color: var(--color-muted, #657588);
  font-size: 12px;
}
.apple-pay-status .apple-pay-card__icon {
  grid-row: auto;
}
.apple-pay-status button {
  min-height: 44px;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: var(--color-primary, #1268da);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
}
.add-bar {
  position: sticky;
  bottom: calc(var(--van-tabbar-height, 50px) + env(safe-area-inset-bottom, 0px) + 10px);
  z-index: 2;
  display: grid;
  gap: 4px;
  margin-top: 18px;
  padding: 10px;
  border-radius: 20px;
  background: color-mix(in srgb, var(--color-surface, #fff) 92%, transparent);
  box-shadow: 0 6px 20px #1d426a1f;
  backdrop-filter: blur(8px);
}
.add-bar .van-button {
  height: 48px;
  font-weight: 800;
}
.add-bar__secondary,
.cash-more-categories {
  min-height: 36px;
  border: 0;
  background: transparent;
  color: var(--color-primary, #1268da);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
}
.cash-sheet .add-bar__secondary {
  display: block;
  margin: 10px auto 0;
}
.detail-hero {
  display: grid;
  justify-items: center;
  gap: 6px;
  padding: 6px 0 16px;
  text-align: center;
}
.detail-hero__icon {
  width: 52px;
  height: 52px;
  border-radius: 50%;
  font-size: 24px;
}
.detail-hero__title {
  font-size: 18px;
  overflow-wrap: anywhere;
}
.detail-hero__amount {
  font-size: 30px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.03em;
}
.detail-hero__date {
  color: var(--color-muted, #657588);
  font-size: 13px;
}
.detail-hero__status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 13px;
  font-weight: 700;
}
.detail-hero__status.is-paid {
  color: #2f8a5b;
}
.detail-hero__status.is-planned {
  color: #ac752d;
}
.detail-review {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
  padding: 10px 12px;
  border-radius: 12px;
  background: #fffbeb;
  color: #92400e;
  font-size: 13px;
}
.detail-review button {
  min-height: 34px;
  border: 0;
  background: transparent;
  color: #15803d;
  font: inherit;
  font-weight: 700;
}
.detail-list {
  margin: 0;
  padding: 2px 14px;
  border-radius: 16px;
  background: var(--color-surface, #fff);
}
.detail-list > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 48px;
  border-bottom: 1px solid #edf1f5;
}
.detail-list > div:last-child {
  border-bottom: 0;
}
.detail-list dt {
  color: var(--color-muted, #657588);
  font-size: 13px;
}
.detail-list dd {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  text-align: right;
  overflow-wrap: anywhere;
}
.category-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 34px;
  padding: 0 12px;
  border: 1px solid var(--color-border, #dbe4ee);
  border-radius: 999px;
  background: transparent;
  color: var(--color-heading, #1b2a3b);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
}
.detail-categories {
  margin-top: 4px;
}
.remember-merchant {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  margin-top: 10px;
  padding: 0 12px;
  border-radius: 12px;
  background: var(--color-surface, #fff);
  color: var(--color-heading, #1b2a3b);
  font-size: 13px;
}
.remember-merchant input {
  width: 18px;
  height: 18px;
  accent-color: var(--color-primary, #1268da);
}
.detail-actions {
  display: flex;
  gap: 8px;
  justify-content: space-between;
}
.detail-actions button {
  flex: 1;
  min-height: 44px;
  border: 1px solid var(--color-border, #e6edf5);
  border-radius: 12px;
  background: var(--color-surface, #fff);
  color: var(--color-heading, #345474);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
}
.detail-actions .is-danger {
  color: #c25050;
}
.detail-actions .is-primary {
  flex: 2;
  border-color: var(--color-primary, #1268da);
  background: var(--color-primary, #1268da);
  color: #fff;
}
.detail-actions button:disabled {
  opacity: 0.6;
}
.cash-amount {
  display: grid;
  justify-items: center;
  gap: 0;
  padding: 0 0 10px;
}
.cash-amount span {
  color: var(--color-muted, #657588);
  font-size: 13px;
}
.cash-amount strong {
  font-size: 34px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.03em;
}
.cash-amount strong.is-empty {
  color: #b6c1cd;
}
.cash-categories {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.cash-categories button {
  display: grid;
  justify-items: center;
  gap: 4px;
  min-height: 54px;
  padding: 6px 4px;
  border: 1px solid var(--color-border, #e6edf5);
  border-radius: 14px;
  background: var(--color-surface, #fff);
  color: var(--color-heading, #345474);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
}
.cash-categories button .van-icon {
  font-size: 20px;
}
.cash-categories button.selected {
  border-color: var(--color-primary, #1268da);
  background: var(--color-primary, #1268da);
  color: #fff;
}
.cash-subcategories {
  margin-top: 10px;
}
.cash-more-categories {
  display: block;
  margin: 6px auto 4px;
}
.keypad {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  margin-top: 6px;
}
.keypad button {
  display: grid;
  place-items: center;
  min-height: 46px;
  border: 0;
  border-radius: 12px;
  background: var(--color-surface, #fff);
  color: var(--color-heading, #1b2a3b);
  font: inherit;
  font-size: 22px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.keypad button:active {
  background: var(--color-primary-soft, #eaf3fe);
}
@media (max-width: 340px) {
  .distribution__body {
    grid-template-columns: 1fr;
    justify-items: center;
  }
  .distribution__legend {
    width: 100%;
  }
}
</style>
