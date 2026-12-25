import {
  component,
  cx,
  each,
  lazyComponent,
  onMounted,
  onUnmounted,
  prevent,
} from '../lib/component.js'
import { computed, nextTick, ref, unref, watch } from '../lib/state.js'
import {
  Button,
  Collapse,
  CollapseItem,
  Field,
  Icon,
  Popup,
  Progress,
  Switch,
  showConfirmDialog,
  showDialog,
  showToast,
} from '../ui/index.js'
import { LanguageSwitcher } from './LanguageSwitcher.jsx'
import { formatDateRange, formatHoursLabel, formatLongDate, joinList } from '../i18n/format.js'
import { expenseGroupLabel } from '../i18n/labels.js'
import { formatLocalDate, parseLocalDate } from '../domain/date.js'
import {
  getActualTransactions,
  getDashboardRange,
  getDashboardSummary,
  getDesignatedWorkProgress,
  getPreferredIncomeMode,
  getSavingProgress,
  validateSavingGoal,
} from '../domain/dashboard.js'
import { dollarsToCents, formatCentsInput, signedDollarsToCents } from '../domain/money.js'
import { dashboardSettingsRepository } from '../repositories/inMemoryDashboardSettingsRepository.js'
import { getNextOnboardingStep, getOnboardingSteps } from '../domain/onboarding.js'
import {
  DASHBOARD_MODULES,
  isModuleAvailable,
  getDisplayOrder,
  getPromptOrder,
  getVisibleModuleIds,
  normalizeLayout,
} from '../domain/dashboardLayout.js'
import { DashboardCustomizeSheet } from './DashboardCustomizeSheet.jsx'
import { QuickPayEstimator } from './QuickPayEstimator.jsx'
import { getGuestNextStep } from '../domain/quickEstimate.js'
import { WeeklyBudgetCard } from './WeeklyBudgetCard.jsx'
import { SignupInvite } from './SignupInvite.jsx'
import { useSignupHandoff } from '../composables/useSignupHandoff.js'
import { getBudgetLines, summarizeWeeklyBudget } from '../domain/weeklyBudget.js'
import { getEstimatedWeekBalance, getPendingFareSummary } from '../domain/home.js'
import { getExpenseSummary } from '../domain/expenses.js'
import { getWeekRange } from '../domain/date.js'
import { getIncomeYearProgress } from '../domain/incomeYear.js'
import { getWeeklyPaySummary } from '../domain/weeklyPay.js'
import { StatCard } from './ui/StatCard.jsx'
import { ProgressCard } from './ui/ProgressCard.jsx'
import { EmptyState } from './ui/EmptyState.jsx'
import { HeroCard } from './ui/HeroCard.jsx'
import { QuickActions } from './ui/QuickActions.jsx'
import { PeriodSwitcher } from './ui/PeriodSwitcher.jsx'
import { LatestPayslipCard } from './LatestPayslipCard.jsx'
import { authEmail, authToken } from '../services/authSession.js'
import {
  expenseRepository,
  salaryDepositRepository,
  subscribeToLedgerChanges,
  tripRepository,
  financialEntryRepository,
} from '../repositories/appRepositories.js'
import { VisaJourneyCard } from './VisaJourneyCard.jsx'
import { TodayShiftCard } from './TodayShiftCard.jsx'
import { FuelPriceCard } from './FuelPriceCard.jsx'
import { TodaySection } from './TodaySection.jsx'
import { countRosterWorkDays } from '../domain/visaJourney.js'
import { formatCentsIn } from '../domain/displayCurrency.js'
import { amountsHidden, privateText, toggleAmountsHidden } from '../services/amountPrivacy.js'
import { GuestHome } from './life/GuestHome.jsx'
import { LifeJourneyCard } from './life/LifeJourneyCard.jsx'
import { TimelinePreview } from './life/TimelinePreview.jsx'
import { NewMemberStart } from './life/NewMemberStart.jsx'
import { SoftSignupPrompt } from './life/SoftSignupPrompt.jsx'
import { JourneyForm } from './life/JourneyForm.jsx'
import { guestDraftStore } from '../services/guestDraftStore.js'
import { journeyVersion, memberJourneyStore } from '../services/lifeJourneyStore.js'
import { guestConversion } from '../services/guestConversion.js'
import { track } from '../services/analytics.js'
import { todayRepository } from '../repositories/todayRepository.js'
import { buildTimelinePreview, getHomeState } from '../domain/lifeJourney.js'
import { FEATURES } from '../config/features.js'
import { t, currentLocale } from '../i18n/index.js'
import './DashboardPage.scoped.css'

const IncomeTrendChart = lazyComponent(() =>
  import('./IncomeTrendChart.jsx').then((module) => module.IncomeTrendChart),
)
const ExpenseDonutChart = lazyComponent(() =>
  import('./ExpenseDonutChart.jsx').then((module) => module.ExpenseDonutChart),
)

export const DashboardPage = component(
  (props, { emit }) => {
    /** AUD cents → 目前顯示幣別的金額文字；開啟「隱藏金額」時換成 ••• */
    const money = (/** @type {number} */ cents) => {
      return privateText(formatCentsIn(cents, props.displayCurrency))
    }

    const today = formatLocalDate(new Date())
    // 「今天」區塊用的即時時間：每分鐘更新，跨午夜時自動換成新的一天
    const now = ref(new Date())
    const liveToday = computed(() => formatLocalDate(now.value))
    let clockTimer = null
    const liveDateLabel = computed(() => {
      void currentLocale() // 切換語言時重新格式化
      return formatLongDate(now.value)
    })
    const period = ref('week')
    const anchor = ref(today)
    const trips = ref([])
    const expenses = ref([])
    const salaryDeposits = ref(null)
    // 通用手動交易（一般收入、外幣支出）：首頁實際收入與存款目標會納入已入帳的一般收入
    const entries = ref([])
    const sortedSalaryDeposits = computed(() =>
      [...(salaryDeposits.value || [])].sort((a, b) => b.paidAt.localeCompare(a.paidAt)),
    )
    const hasSalaryDeposits = computed(() => sortedSalaryDeposits.value.length > 0)
    // 「開始使用」引導：全部完成後自動隱藏；按 × 只在這次開啟期間隱藏
    const onboardingDismissed = ref(false)
    const onboarding = computed(() =>
      getOnboardingSteps({
        workRecords: props.workRecords,
        expenses: expenses.value,
        savingGoal: savingGoal.value,
        salaryDeposits: salaryDeposits.value,
        isMember: Boolean(authToken.value),
        workSetupReady: props.setup.ready,
      }),
    )
    const nextOnboardingStep = computed(() => getNextOnboardingStep(onboarding.value))
    const showSalaryForm = ref(false)
    const editingSalaryId = ref(null)
    const salaryForm = ref({
      paidAt: today,
      amount: '',
      gross: '',
      tax: '',
      periodStart: '',
      periodEnd: '',
    })
    const savingGoal = ref(null)
    const workDayTarget = ref(null)
    const incomeMode = ref('actual')
    const selectedIncomePoint = ref(null)
    const selectedExpenseGroup = ref(null)
    const showGoalForm = ref(false)
    const showTargetForm = ref(false)
    const workDetailsOpen = ref([])
    const incomeDetailsOpen = ref([])
    // 這個頁面就是報表：進階統計直接展開，並排在其他模組前面
    const advancedOpen = ref(true)
    const goalForm = ref({ name: '', target: '', initial: '0.00', startDate: today, endDate: '' })
    const targetForm = ref('')

    const range = computed(() => getDashboardRange(anchor.value, period.value))
    const currentRange = computed(() => getDashboardRange(today, period.value))
    const isCurrentPeriod = computed(() => range.value?.start === currentRange.value?.start)

    // --- 首頁重點：今天、本週、年度稅務、簽證工作日 ---
    const weeklyPay = computed(() =>
      getWeeklyPaySummary(props.workRecords, today, props.payrollRates),
    )
    const incomeYearProgress = computed(() =>
      getIncomeYearProgress({
        records: props.workRecords,
        salaryDeposits: salaryDeposits.value,
        employerYtd: props.employerYtd,
        today,
      }),
    )
    const taxProgressHint = computed(() => {
      const progress = incomeYearProgress.value
      if (!progress) return ''
      if (progress.crossed) return t('dashboard.taxCrossed')
      if (progress.projectedWithinYear && progress.projectedCrossDate) {
        return t('dashboard.taxProjected', {
          amount: money(progress.recentWeeklyAverageCents),
          date: progress.projectedCrossDate,
        })
      }
      if (progress.recentWeeklyAverageCents > 0) return t('dashboard.taxWithinYear')
      return t('dashboard.taxNoData')
    })
    const summary = computed(() =>
      getDashboardSummary({
        range: range.value,
        workRecords: props.workRecords,
        trips: trips.value,
        expenses: expenses.value,
        salaryDeposits: salaryDeposits.value,
        entries: entries.value,
      }),
    )
    // 支出分布圖的分類名稱依目前語系顯示（資料只存 id）
    const localizedDistribution = computed(() => {
      void currentLocale()
      const localize = (entry) => ({ ...entry, label: expenseGroupLabel(entry.id, entry.label) })
      const distribution = summary.value.distribution
      return {
        ...distribution,
        chart: distribution.chart.map(localize),
        detail: distribution.detail.map(localize),
      }
    })
    const transactions = computed(() =>
      getActualTransactions({
        trips: trips.value,
        expenses: expenses.value,
        salaryDeposits: salaryDeposits.value,
        entries: entries.value,
      }),
    )
    const saving = computed(() => getSavingProgress(savingGoal.value, transactions.value, today))
    const workProgress = computed(() =>
      getDesignatedWorkProgress(props.workRecords, workDayTarget.value),
    )
    const eligibleDates = computed(() =>
      [
        ...new Set(
          props.workRecords
            .filter((record) => record.shiftType !== 'leave' && record.paidMinutes > 0)
            .map((record) => record.workDate),
        ),
      ].sort((a, b) => b.localeCompare(a)),
    )

    const weekLabel = computed(() => {
      void currentLocale()
      return formatDateRange(getWeekRange(today))
    })
    const accountInitial = computed(() =>
      authToken.value && authEmail.value ? authEmail.value.trim().charAt(0).toUpperCase() : '',
    )
    const weekExpenses = computed(() => getExpenseSummary(expenses.value, getWeekRange(today)))
    const weekBalance = computed(() =>
      getEstimatedWeekBalance(weeklyPay.value.netCents, weekExpenses.value),
    )
    const pendingFares = computed(() => getPendingFareSummary(trips.value))
    // 沒有預扣（扣稅比例未設定或為 0）時，「實領」等於稅前，標題改稱稅前，也不再重複列出稅前／預扣
    const heroHasWithholding = computed(() => weeklyPay.value.taxCents > 0)
    const heroLabel = computed(() =>
      heroHasWithholding.value
        ? t('dashboard.estimatedWeeklyNet')
        : t('dashboard.estimatedWeeklyGross'),
    )
    const heroItems = computed(() =>
      heroHasWithholding.value
        ? [
            { label: t('dashboard.weeklyGross'), value: money(weeklyPay.value.grossCents) },
            { label: t('dashboard.estimatedWithholding'), value: money(weeklyPay.value.taxCents) },
          ]
        : [],
    )
    // 主卡只留週別與時數；未含項目、暫定費率收進「計算說明」，點了才看
    const heroMeta = computed(
      () =>
        t('dashboard.weekMeta', {
          week: weekLabel.value,
          hours: formatHoursLabel(weeklyPay.value.paidMinutes),
          days: weeklyPay.value.shiftCount,
        }) + (weeklyPay.value.ppeCents > 0 ? ` · ${t('dashboard.includesPpe')}` : ''),
    )
    const heroNotes = computed(() => {
      const flags = weeklyPay.value.rateFlags
      return [
        flags.provisional.length ? t('dashboard.provisionalRates') : '',
        flags.excluded.length
          ? t('dashboard.excludedRates', { items: joinList(flags.excluded) })
          : '',
      ].filter(Boolean)
    })
    function openHeroNotes() {
      showDialog({
        title: t('dashboard.payNotesTitle'),
        message: heroNotes.value.join('\n'),
        messageAlign: 'left',
      })
    }
    // 首頁主卡的空狀態：還沒設定費率→引導工作設定；設定好但這週沒班→引導排班
    const heroEmpty = computed(() => {
      if (!props.setup.payReady && weeklyPay.value.shiftCount === 0) {
        return {
          title: t('dashboard.setupTitle'),
          description: t('dashboard.setupDescription'),
          action: t('dashboard.startSetup'),
          icon: 'setting-o',
        }
      }
      if (weeklyPay.value.shiftCount === 0) {
        return props.setup.scheduleReady
          ? {
              title: t('dashboard.noShiftsTitle'),
              description: t('dashboard.fillWeekDescription'),
              action: t('dashboard.fillWeekAction'),
              icon: 'plus',
            }
          : {
              title: t('dashboard.noShiftsTitle'),
              description: t('dashboard.setShiftsDescription'),
              action: t('dashboard.setShiftsAction'),
              icon: 'clock-o',
            }
      }
      return null
    })
    function onHeroAction() {
      if (!props.setup.payReady) emit('work-setup', 1)
      else if (!props.setup.scheduleReady) emit('work-setup', 2)
      else emit('quick-action', 'fill-week')
    }
    const quickActions = computed(() => [
      { key: 'shift', label: t('dashboard.addShift'), icon: 'calendar-o' },
      { key: 'expense', label: t('dashboard.addExpense'), icon: 'records' },
      { key: 'income', label: t('dashboard.addIncome'), icon: 'gold-coin-o' },
      { key: 'trip', label: t('dashboard.addTrip'), icon: 'logistics' },
    ])

    function movePeriod(direction) {
      const date = parseLocalDate(anchor.value)
      if (period.value === 'week') date.setDate(date.getDate() + direction * 7)
      else date.setMonth(date.getMonth() + direction, 1)
      anchor.value = formatLocalDate(date)
    }

    function setPeriod(value) {
      period.value = value
      anchor.value = today
    }

    function openSalaryEditor(deposit = null) {
      editingSalaryId.value = deposit?.id ?? null
      salaryForm.value = deposit
        ? {
            paidAt: deposit.paidAt,
            amount: formatCentsInput(deposit.amountCents),
            gross: deposit.grossCents == null ? '' : formatCentsInput(deposit.grossCents),
            tax: deposit.taxCents == null ? '' : formatCentsInput(deposit.taxCents),
            periodStart: deposit.periodStart || '',
            periodEnd: deposit.periodEnd || '',
          }
        : { paidAt: today, amount: '', gross: '', tax: '', periodStart: '', periodEnd: '' }
      showSalaryForm.value = true
    }

    async function saveSalary() {
      const net = dollarsToCents(salaryForm.value.amount)
      const gross = salaryForm.value.gross === '' ? null : dollarsToCents(salaryForm.value.gross)
      const tax = salaryForm.value.tax === '' ? null : dollarsToCents(salaryForm.value.tax)
      if (
        !parseLocalDate(salaryForm.value.paidAt) ||
        !Number.isSafeInteger(net) ||
        net < 0 ||
        (gross !== null && (!Number.isSafeInteger(gross) || gross < 0)) ||
        (tax !== null && (!Number.isSafeInteger(tax) || tax < 0)) ||
        (salaryForm.value.periodStart && !parseLocalDate(salaryForm.value.periodStart)) ||
        (salaryForm.value.periodEnd && !parseLocalDate(salaryForm.value.periodEnd)) ||
        (salaryForm.value.periodStart &&
          salaryForm.value.periodEnd &&
          salaryForm.value.periodEnd < salaryForm.value.periodStart)
      ) {
        showToast(t('dashboard.salaryCheckInput'))
        return
      }
      try {
        await salaryDepositRepository.save({
          id: editingSalaryId.value || crypto.randomUUID(),
          paidAt: salaryForm.value.paidAt,
          amountCents: net,
          grossCents: gross,
          taxCents: tax,
          periodStart: salaryForm.value.periodStart || null,
          periodEnd: salaryForm.value.periodEnd || null,
        })
        showSalaryForm.value = false
        await refreshLedger()
        showToast(t('dashboard.salarySaved'))
      } catch (error) {
        showToast(error.message)
      }
    }

    async function removeSalary(deposit) {
      try {
        await showConfirmDialog({
          title: t('dashboard.deleteSalaryTitle'),
          message: t('dashboard.deleteSalaryMessage', { date: deposit.paidAt }),
        })
        await salaryDepositRepository.remove(deposit.id)
        await refreshLedger()
      } catch (error) {
        if (error !== 'cancel') showToast(error.message)
      }
    }

    async function refreshLedger() {
      const identity = authToken.value
      let entriesFailed = false
      const [nextTrips, nextExpenses, nextDeposits, nextEntries] = await Promise.all([
        tripRepository.list(),
        expenseRepository.list(),
        salaryDepositRepository.list(),
        financialEntryRepository.list().catch(() => {
          entriesFailed = true
          return []
        }),
      ])
      if (identity !== authToken.value) return
      budgetPartial.value = entriesFailed
      trips.value = nextTrips
      expenses.value = nextExpenses
      salaryDeposits.value = nextDeposits
      entries.value = nextEntries || []
    }
    // 同時有多個讀取時，只採用最新一次的結果（快速切頁、登出、切帳號時舊回應不覆蓋）
    let dashboardLoadSeq = 0
    async function refreshDashboardData() {
      const identity = authToken.value
      const current = ++dashboardLoadSeq
      let settings
      try {
        await refreshLedger()
        settings = await dashboardSettingsRepository.getSettings()
      } catch (error) {
        if (identity === authToken.value && current === dashboardLoadSeq)
          budgetRefreshFailed.value = true
        throw error
      }
      if (identity === authToken.value && current === dashboardLoadSeq) {
        weeklyBudgetCents.value = settings.weeklyBudgetCents ?? null
        budgetLoaded.value = true
        budgetRefreshFailed.value = false
      }
      if (identity === authToken.value) {
        savingGoal.value = settings.savingGoal
        workDayTarget.value = settings.workDayTarget
        // 首頁自訂正在儲存時不覆蓋，避免畫面跳回舊設定
        if (!layoutSaving) savedLayout.value = settings.dashboardLayout
      }
    }

    // --- 首頁自訂（模式、模組顯示與順序）---
    const savedLayout = ref(/** @type {unknown} */ (null))
    const customizeOpen = ref(false)
    let layoutSaving = 0
    // 集簽：選了「目前不集簽」才不顯示；還沒設定時仍顯示設定入口
    const layoutContext = computed(() => ({ hasVisa: props.visaJourney?.goal !== 'NONE' }))
    const layout = computed(() => normalizeLayout(savedLayout.value))
    // 全新訪客（沒登入、還沒完成工作設定、也沒有任何班表）：首頁改成雙滑桿快速試算，只留每日小語
    // 一旦開始設定或建立班表，就回到一般首頁，顯示自己的資料
    const guestWelcome = computed(
      () => !authToken.value && !props.setup.ready && props.workRecords.length === 0,
    )
    // 訪客下一步：費率已確認（手動或薪資單）但還沒有班表時，主要行動是「算這一班能賺多少」。
    // 只看 payReady，不看包含排班完整度的 setup.ready。
    const guestNextStep = computed(() =>
      getGuestNextStep({
        isGuest: !authToken.value,
        payReady: props.setup.payReady,
        scheduleReady: Boolean(props.setup.scheduleReady),
        recordCount: props.workRecords.length,
      }),
    )
    // --- 3.0 Life Dashboard：首頁狀態、旅程、最近生活時間軸 ---
    const hasLedger = computed(
      () =>
        expenses.value.length > 0 ||
        entries.value.length > 0 ||
        trips.value.length > 0 ||
        (salaryDeposits.value?.length ?? 0) > 0,
    )
    /** null＝尚未載入或載入失敗 */
    const lifeSummary = ref(
      /** @type {null | { recordDays: number, recent: Array<{ date: string, mood: string | null, excerpt: string }> }} */ (
        null
      ),
    )
    const lifeLoading = ref(false)
    const lifeFailed = ref(false)
    const homeState = computed(() =>
      getHomeState({
        isMember: Boolean(authToken.value),
        personalized: guestDraftStore.personalized.value,
        payReady: props.setup.payReady,
        recordCount: props.workRecords.length,
        hasLedger: hasLedger.value,
        hasLifeRecords: (lifeSummary.value?.recordDays ?? 0) > 0,
      }),
    )
    // 新會員還沒有資料時，數字型的模組（結餘、車資、稅務、進階統計）先不顯示，改用起步清單。
    // 週薪主卡保留：新會員沒有班表時它只會顯示「先完成工作設定」等引導，不會出現虛構數字
    const NEW_MEMBER_HIDDEN = ['weekly-balance', 'pending-fares', 'tax-progress', 'advanced']
    const memberJourney = ref(memberJourneyStore.load(authEmail.value))
    watch(
      [authEmail, journeyVersion],
      ([email]) => (memberJourney.value = memberJourneyStore.load(email)),
    )
    const journeySheetOpen = ref(false)
    function saveMemberJourney(/** @type {any} */ journey) {
      memberJourney.value = memberJourneyStore.save(authEmail.value, journey)
      journeySheetOpen.value = false
      if (journey) track('journey_configured')
      showToast(t('life.journey.savedOnDevice'))
    }
    const timelineDays = computed(() =>
      buildTimelinePreview({
        journals: lifeSummary.value?.recent ?? [],
        income: transactions.value.income,
        outgoings: transactions.value.outgoings,
        workRecords: props.workRecords,
        arrivalDate: memberJourney.value?.arrivalDate ?? null,
        today: liveToday.value,
      }),
    )
    let lifeLoadSeq = 0
    // 首頁其他區塊不等這個請求；失敗只影響生活紀錄天數與時間軸
    async function loadLifeSummary() {
      if (!authToken.value || !FEATURES.TIMELINE_ENABLED) {
        lifeSummary.value = null
        return
      }
      const identity = authToken.value
      const current = ++lifeLoadSeq
      lifeLoading.value = true
      try {
        const result = await todayRepository.recentJournals(3)
        if (identity === authToken.value && current === lifeLoadSeq) {
          lifeSummary.value = result
          lifeFailed.value = false
        }
      } catch {
        if (identity === authToken.value && current === lifeLoadSeq) lifeFailed.value = true
      } finally {
        if (current === lifeLoadSeq) lifeLoading.value = false
      }
    }
    async function writeFirstDiary() {
      // 薪資優先的預設版面沒有「心情與備註」：使用者按下這個起步行動時才打開它
      if (!show('mood-journal')) {
        await updateLayout({
          ...layout.value,
          modules: layout.value.modules.map((module) =>
            module.id === 'mood-journal' ? { ...module, visible: true } : module,
          ),
        })
        await nextTick()
      }
      const section = document.getElementById('today-mood-title')?.closest('section')
      if (!section) {
        showToast(t('life.start.diaryHidden'))
        return
      }
      section.scrollIntoView({ behavior: 'smooth', block: 'start' })
      section.querySelector('textarea')?.focus({ preventScroll: true })
    }
    // 第一次完成薪資費率（訪客）：首頁頂端顯示一次柔性註冊提示（不是彈窗）；略過後本次不再出現
    const softPromptVisible = ref(false)
    watch(
      () => props.setup.payReady,
      (ready, previous) => {
        if (!ready || previous || authToken.value || !FEATURES.GUEST_CONVERSION_ENABLED) return
        track('pay_rate_completed')
        if (!guestConversion.canShowPayPrompt()) return
        softPromptVisible.value = true
        guestConversion.markPromptShown('PAY_RATE_COMPLETED')
        track('signup_prompt_shown', { source: 'PAY_RATE_COMPLETED' })
      },
    )
    watch(authToken, (token) => {
      if (token) softPromptVisible.value = false
    })
    function dismissSoftPrompt() {
      softPromptVisible.value = false
      guestConversion.dismiss()
      track('signup_prompt_dismissed', { source: 'PAY_RATE_COMPLETED' })
    }
    function softPromptRegister() {
      softPromptVisible.value = false
      track('signup_cta_clicked', { source: 'PAY_RATE_COMPLETED' })
      emit('signup', 'PAY_RATE_COMPLETED')
    }
    function softPromptLogin() {
      softPromptVisible.value = false
      emit('login')
    }

    // 一般首頁的訪客仍可展開成本試算（輸入值保留在本次開啟的記憶體）
    const guestEstimatorOpen = ref(false)
    function startFirstShift() {
      emit('adjust-shift', liveToday.value, { focus: true })
    }
    // --- 本週生活費預算 ---
    /** null＝尚未設定或已停用 */
    const weeklyBudgetCents = ref(/** @type {number | null} */ (null))
    const budgetLoaded = ref(false)
    const budgetRefreshFailed = ref(false)
    const budgetPartial = ref(false)
    const budgetRange = computed(() => getWeekRange(liveToday.value))
    const budgetData = computed(() =>
      getBudgetLines({
        expenses: expenses.value,
        entries: entries.value,
        range: budgetRange.value,
      }),
    )
    const budgetSummary = computed(() =>
      weeklyBudgetCents.value === null || !budgetRange.value
        ? null
        : summarizeWeeklyBudget({
            budgetCents: weeklyBudgetCents.value,
            lines: budgetData.value.lines,
            today: liveToday.value,
            range: budgetRange.value,
          }),
    )
    // 會員一律顯示（尚未設定時顯示設定入口）；訪客啟用預算後才顯示
    const budgetCardEligible = computed(
      () => Boolean(authToken.value) || weeklyBudgetCents.value !== null,
    )
    async function saveWeeklyBudget(/** @type {number | null} */ cents) {
      const identity = authToken.value
      try {
        const saved = await dashboardSettingsRepository.saveWeeklyBudget(cents)
        if (identity !== authToken.value) return saved
        weeklyBudgetCents.value = saved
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
    function retryBudget() {
      refreshDashboardData().catch((error) => showToast(error.message))
    }
    function openBudgetLine(/** @type {import('../domain/weeklyBudget.js').BudgetLine} */ line) {
      if (line.sourceType === 'FINANCIAL_ENTRY') {
        const entry = entries.value.find((item) => String(item.id) === line.sourceId)
        if (entry) emit('open-entry', entry)
      } else emit('open-expense', line.sourceId)
    }
    // 訪客試算的「用這個金額開始記帳」：只有按下才套用到預算；已有不同預算時先確認新舊金額
    async function useLivingBudget(/** @type {number} */ cents) {
      const audText = (/** @type {number} */ value) =>
        `A$${(value / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      if (weeklyBudgetCents.value !== null && weeklyBudgetCents.value !== cents) {
        try {
          await showConfirmDialog({
            title: t('weeklyBudget.replaceTitle'),
            message: t('weeklyBudget.replaceMessage', {
              old: audText(weeklyBudgetCents.value),
              next: audText(cents),
            }),
          })
        } catch {
          return
        }
      }
      if (weeklyBudgetCents.value !== cents) {
        try {
          await saveWeeklyBudget(cents)
        } catch {
          return
        }
      }
      emit('add-expense', liveToday.value)
    }
    // 訪客記下第一筆支出後邀請建立帳號（只在本次訪客期間、第一次觸發）
    const signupHandoff = useSignupHandoff()
    watch(
      () => expenses.value.length,
      (count, previous) => {
        if (!authToken.value && count > 0 && previous === 0) signupHandoff.trigger('expense')
      },
    )
    // Apple Pay 捷徑從 App 外寫入：回到前景時節流重讀（最多每 30 秒一次）
    let lastForegroundRefresh = 0
    function onVisibilityChange() {
      if (document.visibilityState !== 'visible' || !props.active) return
      if (Date.now() - lastForegroundRefresh < 30_000) return
      lastForegroundRefresh = Date.now()
      refreshDashboardData().catch(() => {})
    }

    // A Today shortcut reveals just this card for the current visit. Never save it into dashboardLayout.
    const shortcut = computed(() => {
      const id = props.focusModule
      return DASHBOARD_MODULES.some((row) => row.id === id) &&
        isModuleAvailable(id, layoutContext.value)
        ? id
        : ''
    })
    const visibleModuleIds = computed(() => {
      if (guestWelcome.value)
        return [...(weeklyBudgetCents.value !== null ? ['weekly-budget'] : []), 'daily-quote']
      const ids = getVisibleModuleIds(layout.value, layoutContext.value)
      return homeState.value === 'C' ? ids.filter((id) => !NEW_MEMBER_HIDDEN.includes(id)) : ids
    })
    const show = (/** @type {string} */ id) =>
      id === 'advanced' || id === shortcut.value || visibleModuleIds.value.includes(id)
    // 今天有班（不含請假）時，今日班表排到最前面；只影響畫面順序，不改儲存的版面
    const hasShiftToday = computed(() =>
      props.workRecords.some(
        (record) => record.workDate === liveToday.value && record.shiftType !== 'leave',
      ),
    )
    const displayIds = computed(() =>
      getDisplayOrder(visibleModuleIds.value, { hasShiftToday: hasShiftToday.value }),
    )
    // 以 10 為間隔，留位置給固定的提示卡（薪資單入口、下一步）：放在一般模組之後、進階統計之前
    const orderStyle = (/** @type {string} */ id) => ({
      order: id === shortcut.value ? -100 : displayIds.value.indexOf(id) * 10,
    })
    const visaRosterDays = computed(() => countRosterWorkDays(props.visaProgress?.counts))
    const promptOrder = computed(() => getPromptOrder(displayIds.value))
    const todayParts = computed(() => {
      const part = (/** @type {string} */ id) => ({ visible: show(id), ...orderStyle(id) })
      return { tasks: part('today-tasks'), quote: part('daily-quote'), mood: part('mood-journal') }
    })
    async function updateLayout(
      /** @type {import('../domain/dashboardLayout.js').DashboardLayout} */ next,
    ) {
      const identity = authToken.value
      const previous = savedLayout.value
      savedLayout.value = next
      layoutSaving += 1
      try {
        await dashboardSettingsRepository.saveDashboardLayout(next)
      } catch (error) {
        // 儲存失敗：回到原本的設定並告知，不假裝已儲存
        if (identity === authToken.value && savedLayout.value === next) savedLayout.value = previous
        showToast(
          t('dashboard.layoutNotSaved', {
            reason: error instanceof Error ? error.message : t('dashboard.tryLater'),
          }),
        )
      } finally {
        layoutSaving -= 1
      }
    }

    function focusReport() {
      const target = document.querySelector(
        '[data-report="' + (shortcut.value || 'advanced') + '"]',
      )
      if (!target) return
      if (shortcut.value) {
        target.setAttribute('tabindex', '-1')
        target.focus({ preventScroll: true })
      }
      target.scrollIntoView({ block: 'start' })
    }
    watch(shortcut, () => nextTick(focusReport))
    let unsubscribe = null
    onMounted(() => {
      clockTimer = setInterval(() => (now.value = new Date()), 60_000)
      unsubscribe = subscribeToLedgerChanges(() =>
        refreshDashboardData().catch((error) => showToast(error.message)),
      )
      refreshDashboardData().catch((error) => showToast(error.message))
      loadLifeSummary()
      document.addEventListener('visibilitychange', onVisibilityChange)
      // 從「報表與工具」進來時，直接看到進階統計；之後仍依自訂首頁的順序排
      nextTick(focusReport)
    })
    // 回到首頁時重讀最近生活紀錄（日記可能在別處更新）
    watch(
      () => props.active,
      (active) => {
        if (active) loadLifeSummary()
      },
    )
    onUnmounted(() => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      unsubscribe?.()
      clearInterval(clockTimer)
    })
    watch(authToken, async () => {
      // 換帳號：先清掉上一個帳號的首頁設定，不外洩
      savedLayout.value = null
      customizeOpen.value = false
      trips.value = []
      expenses.value = []
      salaryDeposits.value = null
      entries.value = []
      savingGoal.value = null
      workDayTarget.value = null
      // 登出／換帳號：立即清掉畫面上的預算金額
      weeklyBudgetCents.value = null
      budgetLoaded.value = false
      budgetRefreshFailed.value = false
      budgetPartial.value = false
      lifeSummary.value = null
      lifeFailed.value = false
      loadLifeSummary()
      try {
        await refreshDashboardData()
      } catch (error) {
        showToast(error.message)
      }
    })

    watch(
      () => [
        range.value?.start,
        summary.value.hasActualIncomeInRange,
        summary.value.hasEstimatedWorkInRange,
        summary.value.hasActualIncomeRecords,
        summary.value.hasEstimatedWorkRecords,
      ],
      () => {
        incomeMode.value = getPreferredIncomeMode(summary.value) || 'actual'
      },
      { immediate: true },
    )
    watch([period, anchor, incomeMode, summary], () => {
      selectedIncomePoint.value = null
      selectedExpenseGroup.value = null
    })

    function runOnboardingAction(action) {
      if (action === 'goal') openGoalEditor()
      else if (action === 'salary') openSalaryEditor()
      else if (action === 'work-setup') emit('work-setup')
      else emit('navigate', action)
    }

    function openGoalEditor() {
      goalForm.value = savingGoal.value
        ? {
            name: savingGoal.value.name,
            target: formatCentsInput(savingGoal.value.targetCents),
            initial: formatCentsInput(savingGoal.value.initialCents),
            startDate: savingGoal.value.startDate,
            endDate: savingGoal.value.endDate || '',
          }
        : { name: '', target: '', initial: '0.00', startDate: today, endDate: '' }
      showGoalForm.value = true
    }

    async function saveGoal() {
      try {
        const goal = validateSavingGoal({
          name: goalForm.value.name,
          targetCents: dollarsToCents(goalForm.value.target),
          initialCents: signedDollarsToCents(goalForm.value.initial),
          startDate: goalForm.value.startDate,
          endDate: goalForm.value.endDate || null,
        })
        savingGoal.value = await dashboardSettingsRepository.saveSavingGoal(goal)
        showGoalForm.value = false
        showToast(authToken.value ? t('dashboard.goalSaved') : t('dashboard.goalSavedTemp'))
      } catch (error) {
        showToast(error.message)
      }
    }

    function openTargetEditor() {
      targetForm.value = workDayTarget.value === null ? '' : String(workDayTarget.value)
      showTargetForm.value = true
    }

    async function saveTarget() {
      const value = Number(targetForm.value)
      if (!Number.isSafeInteger(value) || value <= 0) {
        showToast(t('dashboard.targetInvalid'))
        return
      }
      workDayTarget.value = await dashboardSettingsRepository.saveWorkDayTarget(value)
      showTargetForm.value = false
      showToast(authToken.value ? t('dashboard.targetSaved') : t('dashboard.targetSavedTemp'))
    }

    return () => (
      <main className="dashboard-page app-page">
        <header className="home-header">
          <div className="home-header__titles">
            <span className="home-header__eyebrow">{liveDateLabel.value}</span>
            <h1>{t('dashboard.reportsTitle')}</h1>
          </div>
          {Boolean(!guestWelcome.value && authToken.value) && (
            <button
              type="button"
              aria-label={
                amountsHidden.value ? t('dashboard.showAmounts') : t('dashboard.hideAmounts')
              }
              aria-pressed={amountsHidden.value}
              onClick={toggleAmountsHidden}
              className="home-header__privacy"
            >
              <Icon name={amountsHidden.value ? 'closed-eye' : 'eye-o'} aria-hidden="true" />
            </button>
          )}
          {!guestWelcome.value && (
            <button
              type="button"
              aria-label={t('dashboard.customize')}
              onClick={() => {
                customizeOpen.value = true
              }}
              className="home-header__customize"
            >
              <Icon name="apps-o" aria-hidden="true" />
              <span className="home-header__customize-text">{t('dashboard.customize')}</span>
            </button>
          )}
          {!authToken.value && (
            <div className="home-header__language">
              <LanguageSwitcher />
            </div>
          )}
          <button
            type="button"
            aria-label={
              authToken.value
                ? t('dashboard.accountAria', { email: authEmail.value })
                : t('dashboard.guestAccountAria')
            }
            onClick={() => emit('open-account')}
            className="home-header__account"
          >
            {accountInitial.value ? <span>{accountInitial.value}</span> : <Icon name="user-o" />}
            {!authToken.value && <i aria-hidden="true" className="home-header__dot" />}
          </button>
        </header>
        {props.displayCurrency.code !== 'AUD' ? (
          <p className="currency-note">
            {t('dashboard.currencyConverted', { currency: props.displayCurrency.code })}
          </p>
        ) : props.displayCurrency.fallback ? (
          <p className="currency-note">
            {t('dashboard.currencyFallback', { currency: props.displayCurrency.requested })}
          </p>
        ) : null}
        <div className="reports-extra">
          {guestNextStep.value === 'first-shift' ? (
            <section aria-labelledby="guest-next-step-title" className="guest-next-step">
              <h2 id="guest-next-step-title">{t('guest.firstShiftTitle')}</h2>
              <p>{t('guest.firstShiftBody')}</p>
              <Button type="primary" block round icon="clock-o" onClick={startFirstShift}>
                {t('guest.firstShiftCta')}
              </Button>
            </section>
          ) : guestNextStep.value === 'apply-week' ? (
            <section aria-labelledby="guest-apply-week-title" className="guest-next-step">
              <h2 id="guest-apply-week-title">{t('guest.applyWeekTitle')}</h2>
              <p>{t('guest.applyWeekBody')}</p>
              <Button
                type="primary"
                block
                round
                icon="calendar-o"
                onClick={() => emit('quick-action', 'fill-week')}
              >
                {t('guest.applyWeekCta')}
              </Button>
            </section>
          ) : null}
          {softPromptVisible.value && !authToken.value ? (
            <SoftSignupPrompt
              onRegister={softPromptRegister}
              onLogin={softPromptLogin}
              onDismiss={dismissSoftPrompt}
            />
          ) : (
            <SignupInvite onCreate={() => emit('signup')} />
          )}
          {Boolean(guestWelcome.value) && (
            <GuestHome
              state={homeState.value}
              payReady={props.setup.payReady}
              today={liveToday.value}
              onUseLivingBudget={useLivingBudget}
              onStart={() => emit('work-setup', props.setup.payReady ? 2 : 1)}
              onImportPayslip={() => emit('import-payslip')}
              onLogin={() => emit('login')}
              onSignup={(event) => emit('signup', event)}
              onCleared={() => emit('guest-cleared')}
              onApplePay={() => emit('enable-apple-pay')}
            />
          )}
          {Boolean(authToken.value && FEATURES.LIFE_DASHBOARD_ENABLED) && (
            <>
              <LifeJourneyCard
                journey={memberJourney.value}
                today={liveToday.value}
                recordDays={lifeSummary.value?.recordDays ?? null}
                savingGoal={savingGoal.value}
                saving={saving.value}
                money={money}
                onEditJourney={() => {
                  journeySheetOpen.value = true
                }}
                onEditGoal={openGoalEditor}
              />
              {homeState.value === 'C' && (
                <NewMemberStart
                  onFirstShift={() => emit('quick-action', 'shift')}
                  onFirstExpense={() => emit('quick-action', 'expense')}
                  onFirstDiary={writeFirstDiary}
                />
              )}
            </>
          )}
          {Boolean(!authToken.value && !guestWelcome.value) && (
            <button type="button" onClick={() => emit('open-account')} className="guest-banner">
              <Icon name="info-o" aria-hidden="true" />
              <span>{t('dashboard.guestBanner')}</span>
              <strong>{t('dashboard.loginToSave')}</strong>
            </button>
          )}
          {Boolean(!authToken.value && !guestWelcome.value) && (
            <>
              <button
                type="button"
                aria-expanded={guestEstimatorOpen.value}
                aria-controls="guest-cost-estimator"
                onClick={() => {
                  guestEstimatorOpen.value = !guestEstimatorOpen.value
                }}
                className="guest-estimate-toggle"
              >
                <Icon name="balance-o" aria-hidden="true" />
                <span>
                  {guestEstimatorOpen.value
                    ? t('guest.closeCostEstimate')
                    : t('guest.openCostEstimate')}
                </span>
                <Icon
                  name={guestEstimatorOpen.value ? 'arrow-up' : 'arrow-down'}
                  aria-hidden="true"
                />
              </button>
              {Boolean(guestEstimatorOpen.value) && (
                <QuickPayEstimator
                  id="guest-cost-estimator"
                  embedded
                  onUseLivingBudget={useLivingBudget}
                />
              )}
            </>
          )}
        </div>
        {/* 報表本體在前；訪客引導與舊首頁卡片收在後面，避免一進來看到的是我的／歡迎頁 */}
        <div className="home-modules">
          {!visibleModuleIds.value.length && (
            <EmptyState
              icon="apps-o"
              title={t('dashboard.noWidgets')}
              actionLabel={t('dashboard.customize')}
              onAction={() => {
                customizeOpen.value = true
              }}
              className="home-modules__empty"
            />
          )}
          {Boolean(
            show('weekly-budget') &&
            (budgetCardEligible.value || shortcut.value === 'weekly-budget'),
          ) && (
            <div
              data-report="weekly-budget"
              className="home-module"
              style={orderStyle('weekly-budget')}
            >
              <WeeklyBudgetCard
                budgetCents={weeklyBudgetCents.value}
                loaded={budgetLoaded.value}
                loadFailed={budgetRefreshFailed.value && !budgetLoaded.value}
                stale={budgetRefreshFailed.value && budgetLoaded.value}
                partial={budgetPartial.value}
                summary={budgetSummary.value}
                lines={budgetData.value.lines}
                missingConversionCount={budgetData.value.missingConversionCount}
                range={budgetRange.value}
                saveBudget={saveWeeklyBudget}
                onAddExpense={() => emit('add-expense', liveToday.value)}
                onOpenLine={openBudgetLine}
                onRetry={retryBudget}
              />
            </div>
          )}
          {Boolean(show('today-shift')) && (
            <div
              data-report="today-shift"
              className="home-module"
              style={orderStyle('today-shift')}
            >
              <TodayShiftCard
                records={props.workRecords}
                now={now.value}
                payReady={props.setup.payReady}
                money={money}
                currency={props.displayCurrency.code}
                workplace={props.workplace}
                onSaveWorkplace={(event) => emit('save-workplace', event)}
                onOpenPayroll={() => emit('navigate', 'payroll')}
                onImportPayslip={() => emit('import-payslip')}
                onWorkSetup={() => emit('work-setup', 1)}
                onAddShift={() => emit('quick-action', 'shift')}
                onAdjustShift={(event) => emit('adjust-shift', event)}
              />
            </div>
          )}
          {Boolean(show('fuel-prices')) && (
            <div
              data-report="fuel-prices"
              className="home-module"
              style={orderStyle('fuel-prices')}
            >
              <FuelPriceCard now={now.value} hidden={amountsHidden.value} />
            </div>
          )}
          <TodaySection today={liveToday.value} parts={todayParts.value} />
          {Boolean(show('weekly-pay')) && (
            <div data-report="weekly-pay" className="home-module" style={orderStyle('weekly-pay')}>
              <HeroCard
                label={heroLabel.value}
                amount={money(weeklyPay.value.netCents)}
                unit={props.displayCurrency.code}
                meta={heroMeta.value}
                items={heroItems.value}
                empty={heroEmpty.value !== null}
                emptyTitle={heroEmpty.value?.title}
                emptyDescription={heroEmpty.value?.description}
                emptyActionLabel={heroEmpty.value?.action}
                emptyActionIcon={heroEmpty.value?.icon}
                onOpen={() => emit('navigate', 'payroll')}
                onAction={onHeroAction}
                slots={{
                  corner: () => (
                    <button
                      type="button"
                      aria-label={t('dashboard.currencyAria', {
                        currency: props.displayCurrency.code,
                      })}
                      onClick={() => emit('change-currency')}
                      className="hero-currency"
                    >
                      {props.displayCurrency.flag} {props.displayCurrency.code}{' '}
                      <Icon name="arrow-down" aria-hidden="true" />
                    </button>
                  ),
                  foot: heroNotes.value.length
                    ? () => (
                        <button type="button" onClick={openHeroNotes} className="hero-notes">
                          <Icon name="info-o" aria-hidden="true" />
                          {t('dashboard.payNotesChip')}
                        </button>
                      )
                    : undefined,
                }}
              />
            </div>
          )}
          {Boolean(show('latest-payslip') && props.latestPayslip) && (
            <div
              data-report="latest-payslip"
              className="home-module"
              style={orderStyle('latest-payslip')}
            >
              <LatestPayslipCard
                format={money}
                payslip={props.latestPayslip}
                scheduleReady={props.setup.scheduleReady}
                isMember={Boolean(authToken.value)}
                onSetupSchedule={() => emit('work-setup', 2)}
                onOpenPayroll={() => emit('navigate', 'payroll')}
                onImportPayslip={() => emit('import-payslip')}
                className="home-block"
              />
            </div>
          )}
          {Boolean(show('weekly-balance')) && (
            <div
              data-report="weekly-balance"
              className="home-module"
              style={orderStyle('weekly-balance')}
            >
              <StatCard
                label={t('dashboard.estimatedWeeklyBalance')}
                badge={t('dashboard.estimate')}
                value={money(weekBalance.value.balanceCents)}
                hint={t('dashboard.expensesDeducted', {
                  amount: money(weekBalance.value.expenseCents),
                })}
                tone={weekBalance.value.balanceCents < 0 ? 'expense' : 'income'}
                clickable
                onClick={() => emit('navigate', 'expenses')}
              />
            </div>
          )}
          {Boolean(show('pending-fares')) && (
            <div
              data-report="pending-fares"
              className="home-module"
              style={orderStyle('pending-fares')}
            >
              <StatCard
                label={t('dashboard.pendingFares')}
                value={money(pendingFares.value.pendingCents)}
                hint={
                  pendingFares.value.chargeCount > 0
                    ? t('dashboard.pendingChargeCount', { count: pendingFares.value.chargeCount })
                    : t('dashboard.noPendingCharges')
                }
                tone={pendingFares.value.chargeCount > 0 ? 'pending' : 'default'}
                clickable
                onClick={() => emit('navigate', 'trips')}
              />
            </div>
          )}
          {Boolean(show('quick-actions')) && (
            <div
              data-report="quick-actions"
              className="home-module"
              style={orderStyle('quick-actions')}
            >
              <QuickActions
                actions={quickActions.value}
                onSelect={(event) => emit('quick-action', event)}
                className="home-block"
              />
            </div>
          )}
          {Boolean(!props.latestPayslip && !guestWelcome.value) && (
            <button
              type="button"
              onClick={() => emit('import-payslip')}
              className="payslip-cta home-block app-page__card"
              style={{ order: promptOrder.value }}
            >
              <span aria-hidden="true" className="payslip-cta__icon">
                <Icon name="description-o" />
              </span>
              <span className="payslip-cta__text">
                <strong>{t('dashboard.payslipPromptTitle')}</strong>
                <small>{t('dashboard.payslipPromptText')}</small>
              </span>
              <Icon name="arrow" aria-hidden="true" className="payslip-cta__arrow" />
            </button>
          )}
          {/* 開始使用：只顯示下一步。工作設定還沒完成時，上方主卡與薪資單入口已經在引導，不再重複 */}
          {Boolean(
            nextOnboardingStep.value &&
            props.setup.ready &&
            !onboardingDismissed.value &&
            !guestWelcome.value,
          ) && (
            <section
              aria-labelledby="onboarding-title"
              className="onboarding-card app-page__card home-block"
              style={{ order: promptOrder.value + 1 }}
            >
              <div className="onboarding-card__head">
                <div>
                  <h2 id="onboarding-title">
                    {t('dashboard.nextStep', {
                      title: t(`onboarding.${nextOnboardingStep.value.id}.title`),
                    })}
                  </h2>
                  <p>{t(`onboarding.${nextOnboardingStep.value.id}.description`)}</p>
                </div>
                <button
                  type="button"
                  aria-label={t('dashboard.hideNextStep')}
                  onClick={() => {
                    onboardingDismissed.value = true
                  }}
                  className="onboarding-card__close"
                >
                  <Icon name="cross" />
                </button>
              </div>
              <div className="onboarding-card__foot">
                <span className="onboarding-card__count">
                  {t('dashboard.stepsDone', {
                    done: onboarding.value.doneCount,
                    total: onboarding.value.total,
                  })}
                </span>
                <Button
                  size="small"
                  type="primary"
                  onClick={() => runOnboardingAction(nextOnboardingStep.value.action)}
                >
                  {t(`onboarding.${nextOnboardingStep.value.id}.action`)}
                </Button>
              </div>
            </section>
          )}
          {Boolean(show('savings-goal')) && (
            <div
              data-report="savings-goal"
              className="home-module"
              style={orderStyle('savings-goal')}
            >
              {/* 還沒有目標：只佔一行入口，不放整張空卡 */}
              {!savingGoal.value ? (
                <button type="button" onClick={openGoalEditor} className="home-row-cta">
                  <Icon name="gold-coin-o" aria-hidden="true" className="home-row-cta__icon" />
                  <span>{t('dashboard.setSavingGoal')}</span>
                  <Icon name="plus" aria-hidden="true" />
                </button>
              ) : (
                <ProgressCard
                  title={t('dashboard.savingChallenge')}
                  subtitle={
                    savingGoal.value
                      ? t('dashboard.savingSubtitle', { name: savingGoal.value.name })
                      : ''
                  }
                  current={money(saving.value?.currentCents ?? 0)}
                  target={savingGoal.value ? money(savingGoal.value.targetCents) : ''}
                  percent={saving.value?.progressPercent ?? 0}
                  footLeft={t('dashboard.percentDone', { percent: saving.value?.percent ?? 0 })}
                  footRight={
                    (saving.value?.excessCents ?? 0) > 0
                      ? t('dashboard.exceeded', { amount: money(saving.value?.excessCents ?? 0) })
                      : t('dashboard.remaining', {
                          amount: money(saving.value?.remainingCents ?? 0),
                        })
                  }
                  tone="income"
                  className="home-block"
                  slots={{
                    action: () =>
                      Boolean(savingGoal.value) && (
                        <button
                          type="button"
                          aria-label={t('dashboard.editGoal')}
                          onClick={openGoalEditor}
                          className="icon-button"
                        >
                          <Icon name="setting-o" />
                        </button>
                      ),
                  }}
                >
                  {Boolean(
                    savingGoal.value && saving.value && !saving.value.hasActualTransactions,
                  ) && <p className="home-card-note">{t('dashboard.noTransactions')}</p>}
                </ProgressCard>
              )}
            </div>
          )}
          {/* 集簽：只有設定過集簽（且不是「目前不集簽」）才會出現；歷史班表照常保留 */}
          {Boolean(show('visa-progress')) && (
            <div
              data-report="visa-progress"
              className="home-module"
              style={orderStyle('visa-progress')}
            >
              <VisaJourneyCard
                settings={props.visaJourney}
                progress={props.visaProgress}
                onSetup={() => emit('visa-setup')}
                onImportHistory={() => emit('import-history')}
                className="home-block"
              />
            </div>
          )}
          {Boolean(show('tax-progress') && incomeYearProgress.value) && (
            <div
              data-report="tax-progress"
              className="home-module"
              style={orderStyle('tax-progress')}
            >
              <ProgressCard
                title={t('dashboard.taxTracker')}
                badge={
                  {
                    payslip: t('dashboard.basisPayslip'),
                    actual: t('dashboard.basisActual'),
                    estimated: t('dashboard.estimate'),
                  }[incomeYearProgress.value.basis]
                }
                subtitle={t('dashboard.taxSubtitle', {
                  year: incomeYearProgress.value.incomeYear.label,
                })}
                current={money(incomeYearProgress.value.ytdGrossCents)}
                target={money(incomeYearProgress.value.limitCents)}
                percent={incomeYearProgress.value.percent}
                footLeft={t('dashboard.percentReached', {
                  percent: Math.round(incomeYearProgress.value.percent),
                })}
                footRight={
                  incomeYearProgress.value.crossed
                    ? t('dashboard.firstBracketCrossed')
                    : t('dashboard.firstBracketRemaining', {
                        amount: money(incomeYearProgress.value.remainingCents),
                      })
                }
                tone={incomeYearProgress.value.percent >= 85 ? 'warning' : 'primary'}
                className="home-block"
              >
                <p className="home-card-note">{taxProgressHint.value}</p>
                <p className="home-card-fine">
                  {
                    {
                      payslip: t('dashboard.basisPayslipNote', {
                        date: props.employerYtd?.payDate ?? '',
                      }),
                      actual: t('dashboard.basisActualNote'),
                      estimated: t('dashboard.basisEstimatedNote'),
                    }[incomeYearProgress.value.basis]
                  }
                  {t('dashboard.atoNote')}
                </p>
              </ProgressCard>
            </div>
          )}
          {Boolean(show('advanced')) && (
            <div data-report="advanced" className="home-module" style={orderStyle('advanced')}>
              <section aria-labelledby="advanced-title" className="advanced home-block">
                <button
                  type="button"
                  aria-expanded={advancedOpen.value}
                  aria-controls="advanced-panel"
                  onClick={() => {
                    advancedOpen.value = !advancedOpen.value
                  }}
                  className="advanced__toggle app-page__card"
                >
                  <span className="advanced__text">
                    <strong id="advanced-title">{t('dashboard.advanced')}</strong>
                    <small>
                      {authToken.value
                        ? t('dashboard.advancedSummaryMember')
                        : t('dashboard.advancedSummary')}
                    </small>
                  </span>
                  <Icon name={advancedOpen.value ? 'arrow-up' : 'arrow-down'} aria-hidden="true" />
                </button>
                {Boolean(advancedOpen.value) && (
                  <div id="advanced-panel" className="advanced__panel">
                    <PeriodSwitcher
                      period={period.value}
                      rangeLabel={`${range.value?.start ?? ''} – ${range.value?.end ?? ''}`}
                      isCurrent={isCurrentPeriod.value}
                      onUpdatePeriod={setPeriod}
                      onMove={movePeriod}
                      onReset={() => {
                        anchor.value = unref(today)
                      }}
                      className="home-period"
                    />
                    <section aria-label={t('dashboard.periodSummaryAria')} className="summary-grid">
                      <div className="summary-tile app-page__card">
                        <span>{t('dashboard.recordedIncome')}</span>
                        <strong>
                          {summary.value.hasActualIncomeInRange
                            ? money(summary.value.actualIncomeCents)
                            : t('dashboard.noIncomeInPeriod')}
                        </strong>
                        <small>{t('dashboard.recordedIncomeNote')}</small>
                      </div>
                      <div className="summary-tile app-page__card">
                        <span>{t('dashboard.paidExpenses')}</span>
                        <strong>{money(summary.value.paidExpenseCents)}</strong>
                        <small>{t('dashboard.paidExpensesNote')}</small>
                      </div>
                      <div className="summary-tile summary-tile--net app-page__card">
                        <span>{t('dashboard.recordedNet')}</span>
                        <strong>
                          {summary.value.hasActualTransactions
                            ? money(summary.value.netCents)
                            : t('dashboard.noActualTransactions')}
                        </strong>
                        <small>{t('dashboard.recordedNetNote')}</small>
                      </div>
                    </section>
                    <p className="source-note">
                      {hasSalaryDeposits.value
                        ? t('dashboard.salaryByDeposit')
                        : authToken.value
                          ? t('dashboard.noSalaryYet')
                          : t('dashboard.guestNoSalary')}
                      {summary.value.pendingFareCents > 0
                        ? t('dashboard.pendingFareNote', {
                            amount: money(summary.value.pendingFareCents),
                          })
                        : ''}
                    </p>
                    {Boolean(authToken.value) && (
                      <section
                        aria-label={t('dashboard.salaryRecordsAria')}
                        className="dashboard-section salary-card app-page__card"
                      >
                        <div className="section-head salary-card__head">
                          <div>
                            <h2>{t('dashboard.salaryDeposits')}</h2>
                            <p>{t('dashboard.salaryDepositsHint')}</p>
                          </div>
                          <Button
                            size="small"
                            plain
                            type="primary"
                            icon="plus"
                            onClick={() => openSalaryEditor()}
                          >
                            {t('dashboard.addDeposit')}
                          </Button>
                        </div>
                        {salaryDeposits.value === null ? (
                          <p className="salary-card__state">{t('dashboard.loadingDeposits')}</p>
                        ) : !hasSalaryDeposits.value ? (
                          <div className="salary-card__empty">
                            <span aria-hidden="true" className="salary-card__empty-icon">
                              <Icon name="balance-pay" />
                            </span>
                            <div>
                              <strong>{t('dashboard.noDepositsTitle')}</strong>
                              <p>{t('dashboard.noDepositsText')}</p>
                            </div>
                          </div>
                        ) : (
                          <div className="salary-list">
                            {each(sortedSalaryDeposits.value, (deposit) => (
                              <article key={deposit.id} className="salary-entry">
                                <div className="salary-entry__main">
                                  <div className="salary-entry__when">
                                    <strong>{deposit.paidAt}</strong>
                                    {Boolean(deposit.periodStart || deposit.periodEnd) && (
                                      <small>
                                        {t('dashboard.payPeriod', {
                                          start:
                                            deposit.periodStart || t('dashboard.noPeriodStart'),
                                          end: deposit.periodEnd || t('dashboard.noPeriodEnd'),
                                        })}
                                      </small>
                                    )}
                                  </div>
                                  <div className="salary-entry__amount">
                                    <small>{t('dashboard.netDeposit')}</small>
                                    <strong>{money(deposit.amountCents)}</strong>
                                  </div>
                                </div>
                                {Boolean(
                                  deposit.grossCents != null || deposit.taxCents != null,
                                ) && (
                                  <p className="salary-entry__extra">
                                    {deposit.grossCents != null && (
                                      <span>
                                        {t('dashboard.grossAmount', {
                                          amount: money(deposit.grossCents),
                                        })}
                                      </span>
                                    )}
                                    {deposit.taxCents != null && (
                                      <span>
                                        {t('dashboard.taxAmount', {
                                          amount: money(deposit.taxCents),
                                        })}
                                      </span>
                                    )}
                                  </p>
                                )}
                                <div className="salary-entry__actions">
                                  <Button
                                    size="small"
                                    plain
                                    type="primary"
                                    onClick={() => openSalaryEditor(deposit)}
                                  >
                                    {t('common.edit')}
                                  </Button>
                                  <Button
                                    size="small"
                                    plain
                                    type="danger"
                                    onClick={() => removeSalary(deposit)}
                                  >
                                    {t('common.delete')}
                                  </Button>
                                </div>
                              </article>
                            ))}
                          </div>
                        )}
                      </section>
                    )}
                    <div className="analytics-grid">
                      <section
                        aria-labelledby="trend-title"
                        className="dashboard-section chart-card app-page__card"
                      >
                        <div className="section-head">
                          <h2 id="trend-title">{t('dashboard.incomeTrend')}</h2>
                        </div>
                        {Boolean(
                          summary.value.hasActualIncomeRecords ||
                          summary.value.hasEstimatedWorkRecords,
                        ) && (
                          <div aria-label={t('dashboard.incomeBasisAria')} className="mode-switch">
                            <button
                              type="button"
                              disabled={!summary.value.hasActualIncomeRecords}
                              onClick={() => {
                                incomeMode.value = 'actual'
                              }}
                              className={cx({ selected: incomeMode.value === 'actual' })}
                            >
                              {t('dashboard.actualIncome')}
                            </button>
                            <button
                              type="button"
                              disabled={!summary.value.hasEstimatedWorkRecords}
                              onClick={() => {
                                incomeMode.value = 'estimated'
                              }}
                              className={cx({ selected: incomeMode.value === 'estimated' })}
                            >
                              {t('dashboard.estimatedWorkIncome')}
                            </button>
                          </div>
                        )}
                        <p className="scope-note">
                          {incomeMode.value === 'actual'
                            ? hasSalaryDeposits.value
                              ? t('dashboard.trendActualWithSalary')
                              : t('dashboard.trendActualFaresOnly')
                            : t('dashboard.trendEstimated')}
                        </p>
                        {summary.value.hasActualIncomeRecords ||
                        summary.value.hasEstimatedWorkRecords ? (
                          <IncomeTrendChart
                            format={money}
                            points={summary.value.days}
                            mode={incomeMode.value}
                            active={props.active}
                            onSelect={(event) => {
                              selectedIncomePoint.value = event
                            }}
                          />
                        ) : (
                          <p className="empty-copy">{t('dashboard.noIncome')}</p>
                        )}
                        {Boolean(selectedIncomePoint.value) && (
                          <p className="chart-selection">
                            {selectedIncomePoint.value.date} ·{' '}
                            {incomeMode.value === 'actual'
                              ? money(selectedIncomePoint.value.actualCents)
                              : money(selectedIncomePoint.value.estimatedCents)}
                            （
                            {incomeMode.value === 'actual'
                              ? t('dashboard.faresReceived', {
                                  amount: money(selectedIncomePoint.value.tripCents),
                                }) +
                                (hasSalaryDeposits.value
                                  ? t('format.listSeparator') +
                                    t('dashboard.salaryDepositAmount', {
                                      amount: money(selectedIncomePoint.value.salaryCents),
                                    })
                                  : '')
                              : t('dashboard.workEstimate')}
                            ）
                          </p>
                        )}
                        {Boolean(
                          summary.value.hasActualIncomeRecords ||
                          summary.value.hasEstimatedWorkRecords,
                        ) && (
                          <Collapse
                            modelValue={incomeDetailsOpen.value}
                            onUpdateModelValue={(value) => {
                              incomeDetailsOpen.value = value
                            }}
                            className="daily-collapse"
                          >
                            {(group) => (
                              <>
                                <CollapseItem
                                  group={group}
                                  name="daily"
                                  title={t('dashboard.viewDaily')}
                                >
                                  {each(summary.value.days, (point) => (
                                    <button
                                      key={point.date}
                                      type="button"
                                      onClick={() => {
                                        selectedIncomePoint.value = point
                                      }}
                                      className="daily-row"
                                    >
                                      <span>{point.date}</span>
                                      <strong>
                                        {money(
                                          incomeMode.value === 'actual'
                                            ? point.actualCents
                                            : point.estimatedCents,
                                        )}
                                      </strong>
                                    </button>
                                  ))}
                                </CollapseItem>
                              </>
                            )}
                          </Collapse>
                        )}
                        {Boolean(
                          summary.value.hasActualIncomeRecords ||
                          summary.value.hasEstimatedWorkRecords,
                        ) && <p className="chart-hint">{t('dashboard.tapLine')}</p>}
                      </section>
                      <section
                        aria-labelledby="expense-title"
                        className="dashboard-section chart-card app-page__card"
                      >
                        <div className="section-head">
                          <h2 id="expense-title">{t('dashboard.expenseBreakdown')}</h2>
                        </div>
                        <p className="scope-note">{t('dashboard.expenseBreakdownNote')}</p>
                        {summary.value.distribution.totalCents > 0 ? (
                          <ExpenseDonutChart
                            format={money}
                            distribution={localizedDistribution.value}
                            active={props.active}
                            onSelect={(event) => {
                              selectedExpenseGroup.value = event
                            }}
                          />
                        ) : (
                          <p className="empty-copy">{t('dashboard.noPaidExpenses')}</p>
                        )}
                        {Boolean(selectedExpenseGroup.value) && (
                          <p className="chart-selection">
                            {expenseGroupLabel(
                              selectedExpenseGroup.value.id,
                              selectedExpenseGroup.value.label,
                            )}{' '}
                            · {money(selectedExpenseGroup.value.amountCents)}
                          </p>
                        )}
                        {Boolean(summary.value.distribution.detail.length) && (
                          <div className="category-list">
                            {each(summary.value.distribution.detail, (entry) => (
                              <button
                                key={entry.id}
                                type="button"
                                onClick={() => {
                                  selectedExpenseGroup.value = entry
                                }}
                              >
                                <span className="category-name">
                                  <i style={{ background: entry.color }} />
                                  {expenseGroupLabel(entry.id, entry.label)}
                                </span>
                                <span>
                                  {money(entry.amountCents)} · {entry.percent}%
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </section>
                    </div>
                    <section
                      aria-labelledby="work-title"
                      className="dashboard-section work-card app-page__card"
                    >
                      <div className="section-head">
                        <h2 id="work-title">{t('dashboard.designatedWork')}</h2>
                        <Button size="small" plain type="primary" onClick={openTargetEditor}>
                          {workDayTarget.value === null
                            ? t('dashboard.setTarget')
                            : t('dashboard.editTarget')}
                        </Button>
                      </div>
                      <p className="scope-note">
                        {t('dashboard.allMarkedDays')}{' '}
                        {visaRosterDays.value !== null && (
                          <>{t('dashboard.visaRosterDays', { count: visaRosterDays.value })}</>
                        )}
                      </p>
                      <div className="work-count">
                        <strong>{workProgress.value.count}</strong>
                        <span>
                          {t('dashboard.markedDays')}
                          {workDayTarget.value === null
                            ? ''
                            : t('dashboard.targetDays', { count: workDayTarget.value })}
                        </span>
                      </div>
                      {workDayTarget.value !== null ? (
                        <>
                          <Progress
                            percentage={workProgress.value.progressPercent}
                            showPivot={false}
                            color="#1989fa"
                            trackColor="#e6edf5"
                          />
                          <p className="goal-result">
                            {t('dashboard.daysToGo', { count: workProgress.value.remaining })}
                          </p>
                        </>
                      ) : (
                        <p className="empty-copy">{t('dashboard.noTarget')}</p>
                      )}
                      {eligibleDates.value.length ? (
                        <Collapse
                          modelValue={workDetailsOpen.value}
                          onUpdateModelValue={(value) => {
                            workDetailsOpen.value = value
                          }}
                          className="work-collapse"
                        >
                          {(group) => (
                            <>
                              <CollapseItem
                                group={group}
                                name="dates"
                                title={t('dashboard.manageMarks')}
                              >
                                {each(eligibleDates.value, (date) => (
                                  <div key={date} className="work-date">
                                    <span>{date}</span>
                                    <Switch
                                      modelValue={workProgress.value.dates.includes(date)}
                                      size="22px"
                                      aria-label={t('dashboard.markAria', { date })}
                                      onUpdateModelValue={(event) =>
                                        emit('mark-work-date', { date, marked: event })
                                      }
                                    />
                                  </div>
                                ))}
                              </CollapseItem>
                            </>
                          )}
                        </Collapse>
                      ) : (
                        <Button
                          size="small"
                          plain
                          type="primary"
                          onClick={() => emit('navigate', 'payroll')}
                        >
                          {t('dashboard.goAddWork')}
                        </Button>
                      )}
                      <p className="disclaimer">{t('dashboard.personalRecordOnly')}</p>
                    </section>
                  </div>
                )}
              </section>
            </div>
          )}
          {/* 最近生活時間軸：放在進階統計之前 */}
          {Boolean(authToken.value && FEATURES.TIMELINE_ENABLED && homeState.value === 'D') && (
            <div
              className="home-module"
              style={{ order: show('advanced') ? orderStyle('advanced').order - 5 : 9999 }}
            >
              <TimelinePreview
                days={timelineDays.value}
                money={money}
                loading={lifeLoading.value}
                failed={lifeFailed.value}
                onWriteFirst={writeFirstDiary}
                onRetry={loadLifeSummary}
                className="home-block"
              />
            </div>
          )}
        </div>
        <Popup
          show={journeySheetOpen.value}
          onUpdateShow={(value) => {
            journeySheetOpen.value = value
          }}
          position="bottom"
          round
          closeable
          safeAreaInsetBottom
          aria-label={t('life.journey.title')}
          className="journey-sheet"
        >
          <div className="journey-sheet__body">
            <h2>{t('life.journey.title')}</h2>
            <p>{t('life.journey.deviceOnly')}</p>
            {Boolean(journeySheetOpen.value) && (
              <JourneyForm
                initial={memberJourney.value}
                onSave={saveMemberJourney}
                onCancel={() => {
                  journeySheetOpen.value = false
                }}
              />
            )}
          </div>
        </Popup>
        <DashboardCustomizeSheet
          show={customizeOpen.value}
          onUpdateShow={(value) => {
            customizeOpen.value = value
          }}
          layout={layout.value}
          context={layoutContext.value}
          onChange={updateLayout}
        />
        <Popup
          show={showGoalForm.value}
          onUpdateShow={(value) => {
            showGoalForm.value = value
          }}
          position="bottom"
          round
          safeAreaInsetBottom
        >
          <form onSubmit={prevent(saveGoal)} className="edit-sheet">
            <h2>{t('dashboard.savingsGoalTitle')}</h2>
            <Field
              modelValue={goalForm.value.name}
              onUpdateModelValue={(value) => {
                goalForm.value.name = value
              }}
              label={t('dashboard.goalName')}
              placeholder={t('dashboard.goalNamePlaceholder')}
              maxlength="40"
            />
            <Field
              modelValue={goalForm.value.target}
              onUpdateModelValue={(value) => {
                goalForm.value.target = value
              }}
              label={t('dashboard.goalTarget')}
              type="number"
              placeholder={t('dashboard.greaterThanZero')}
            />
            <Field
              modelValue={goalForm.value.initial}
              onUpdateModelValue={(value) => {
                goalForm.value.initial = value
              }}
              label={t('dashboard.initialSaving')}
              type="number"
              placeholder={t('dashboard.canBeNegative')}
            />
            <Field
              modelValue={goalForm.value.startDate}
              onUpdateModelValue={(value) => {
                goalForm.value.startDate = value
              }}
              label={t('dashboard.startDate')}
              type="date"
            />
            <Field
              modelValue={goalForm.value.endDate}
              onUpdateModelValue={(value) => {
                goalForm.value.endDate = value
              }}
              label={t('dashboard.endDate')}
              type="date"
            />
            <p className="scope-note">
              {t('dashboard.initialSavingNote')}
              {authToken.value
                ? t('dashboard.goalSavedToAccount')
                : t('dashboard.goalGuestNotKept')}
            </p>
            <Button block type="primary" nativeType="submit" className="app-page__action">
              {t('dashboard.saveGoal')}
            </Button>
          </form>
        </Popup>
        <Popup
          show={showSalaryForm.value}
          onUpdateShow={(value) => {
            showSalaryForm.value = value
          }}
          position="bottom"
          round
          safeAreaInsetBottom
        >
          <form onSubmit={prevent(saveSalary)} className="edit-sheet salary-sheet">
            <h2>{editingSalaryId.value ? t('dashboard.editSalary') : t('dashboard.newSalary')}</h2>
            <p className="scope-note">{t('dashboard.salaryFormNote')}</p>
            <Field
              modelValue={salaryForm.value.paidAt}
              onUpdateModelValue={(value) => {
                salaryForm.value.paidAt = value
              }}
              label={t('dashboard.depositDate')}
              type="date"
              required
            />
            <Field
              modelValue={salaryForm.value.amount}
              onUpdateModelValue={(value) => {
                salaryForm.value.amount = value
              }}
              label={t('dashboard.netDepositAud')}
              type="number"
              required
            />
            <Field
              modelValue={salaryForm.value.gross}
              onUpdateModelValue={(value) => {
                salaryForm.value.gross = value
              }}
              label={t('dashboard.grossAudOptional')}
              type="number"
            />
            <Field
              modelValue={salaryForm.value.tax}
              onUpdateModelValue={(value) => {
                salaryForm.value.tax = value
              }}
              label={t('dashboard.taxAudOptional')}
              type="number"
            />
            <Field
              modelValue={salaryForm.value.periodStart}
              onUpdateModelValue={(value) => {
                salaryForm.value.periodStart = value
              }}
              label={t('dashboard.periodStart')}
              type="date"
            />
            <Field
              modelValue={salaryForm.value.periodEnd}
              onUpdateModelValue={(value) => {
                salaryForm.value.periodEnd = value
              }}
              label={t('dashboard.periodEnd')}
              type="date"
            />
            <Button block type="primary" nativeType="submit" className="app-page__action">
              {t('dashboard.saveDeposit')}
            </Button>
          </form>
        </Popup>
        <Popup
          show={showTargetForm.value}
          onUpdateShow={(value) => {
            showTargetForm.value = value
          }}
          position="bottom"
          round
          safeAreaInsetBottom
        >
          <form onSubmit={prevent(saveTarget)} className="edit-sheet">
            <h2>{t('dashboard.targetTitle')}</h2>
            <Field
              modelValue={targetForm.value}
              onUpdateModelValue={(value) => {
                targetForm.value = value
              }}
              label={t('dashboard.targetDaysLabel')}
              type="digit"
              placeholder={t('dashboard.targetDaysPlaceholder')}
            />
            <p className="scope-note">{t('dashboard.targetNote')}</p>
            <Button block type="primary" nativeType="submit" className="app-page__action">
              {t('dashboard.saveTarget')}
            </Button>
          </form>
        </Popup>
      </main>
    )
  },
  {
    name: 'DashboardPage',
    props: {
      focusModule: undefined,
      workRecords: undefined,
      active: false,
      payrollRates: { ppeAllowance: 0, withholdingTaxRate: 0 },
      employerYtd: null,
      latestPayslip: null,
      setup: { payReady: false, scheduleReady: false, ready: false },
      taxSource: null,
      visaJourney: null,
      visaProgress: null,
      displayCurrency: { code: 'AUD', rate: 1, flag: '🇦🇺', fallback: false },
      workplace: null,
    },
  },
)
