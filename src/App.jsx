import { bind, component, cx, each, lazyComponent, onMounted, shown } from './lib/component.js'
import { computed, nextTick, ref, unref, watch } from './lib/state.js'
import {
  ActionSheet,
  Button,
  Calendar,
  Cell,
  CellGroup,
  Collapse,
  CollapseItem,
  Field,
  Icon,
  Loading,
  Picker,
  Popup,
  Radio,
  RadioGroup,
  Stepper,
  Switch,
  Tag,
  TimePicker,
  showConfirmDialog,
  showToast,
} from './ui/index.js'
import { applyAccountLocale } from './services/localePreference.js'
import { joinList, weekdayShort } from './i18n/format.js'
import {
  incomeCategoryLabel,
  leaveTypeLabel,
  leaveTypeShortLabel,
  rateFlagLabels,
  shiftNameLabel,
} from './i18n/labels.js'
import { TripTracker } from './components/TripTracker.jsx'
import { ExpenseTracker } from './components/ExpenseTracker.jsx'
import { LifeHub } from './components/life/v22/LifeHub.jsx'
import { BottomNav } from './components/life/v22/BottomNav.jsx'
import { w } from './components/life/v22/words.js'
import { clearGuestData } from './services/guestData.js'
import { forgetTodayLayout } from './composables/useTodayLayout.js'
import { loadPreferences, timeZone, today, now } from './services/lifePreferences.js'
import { confirmedWork, intervalFor, overlaps } from './domain/shiftClock.js'
import { AuthPanel } from './components/AuthPanel.jsx'
import { useQuickEntryWizard } from './composables/useQuickEntryWizard.js'
import { accountRepository } from './repositories/accountRepository.js'
import { ensureBackGuard, registerPageBack } from './services/backNavigation.js'
import {
  userSeq,
  authToken,
  signOut,
  clearSession,
  apiRequest,
  restoreSavedSession,
  restoreUnavailable,
  sessionExpired,
  reportEvent,
  isSuperAdmin,
} from './services/authSession.js'
import { startPerfPhase } from './services/perfTrace.js'
import { useHomeWidgetSync } from './services/widgetBridge.js'
import { useWorkRecordsPersistence } from './composables/useWorkRecordsPersistence.js'
import { notifyLedgerChanged, salaryDepositRepository } from './repositories/appRepositories.js'
import { resetGuestDashboardSettings } from './repositories/inMemoryDashboardSettingsRepository.js'
import { guestDraftStore } from './services/guestDraftStore.js'
import { guestConversion } from './services/guestConversion.js'
import { track } from './services/analytics.js'
import { countUse, startUsage } from './services/usage.js'
import { isSafeReturnTab } from './domain/guestConversion.js'
import {
  leaveBlackoutRepository,
  getGuestLeaveBlackouts,
} from './repositories/leaveBlackoutRepository.js'
import { notifyShoppingChanged } from './repositories/shoppingRepository.js'
import {
  getNoticesForDate,
  legacyBlackoutToNotice,
  removeLeaveBlackout,
  upsertBlackoutNotice,
} from './domain/leaveBlackouts.js'
import {
  blackoutNoticeRepository,
  getGuestBlackoutNotices,
} from './repositories/blackoutNoticeRepository.js'
import { visaJourneyRepository, getGuestVisaJourney } from './repositories/visaJourneyRepository.js'
import { getVisaJourneyProgress } from './domain/visaJourney.js'
import {
  formatCentsIn,
  readCachedRates,
  readSavedDisplayCurrency,
  resolveDisplayCurrency,
  saveCachedRates,
  saveDisplayCurrency,
} from './domain/displayCurrency.js'
import { applyBatchLeave, getLeaveLabel } from './domain/leaveTypes.js'
import {
  formatDailyNet,
  getDayMoneyPreview,
  getEstimatedDailyNet,
  hasDailyNetActivity,
} from './domain/dailyNet.js'
import { useLedgerSnapshot } from './composables/useLedgerSnapshot.js'
import { DayLifeCard } from './components/DayLifeCard.jsx'
import {
  formatLocalDate,
  getCalendarDateRange,
  getMonthRange,
  getWeekRange,
} from './domain/date.js'
import { centsToDollars } from './domain/money.js'
import { getWeeklyPaySummary } from './domain/weeklyPay.js'
import { RATE_FIELDS } from './domain/payslip/rates.js'
import { WorkSetupGate } from './components/WorkSetupGate.jsx'
import { TimeTextField } from './components/TimeTextField.jsx'
import { timePickerFilter } from './domain/timeInput.js'
import { isDayEditorDirty, snapshotDayEditor } from './domain/dayEditor.js'
import { useWorkSetup } from './composables/useWorkSetup.js'
import {
  getGuestWorkSetup,
  resetGuestWorkSetup,
  workProfileRepository,
} from './repositories/workSetupRepositories.js'
import {
  PAY_STATUS,
  describeSmoko,
  describeWeekPlan,
  getPlannedShift,
  getRateFlags,
  getSmokoInputs,
  planFill,
  summarizeFillPreview,
  getTemplateTimes,
  matchShiftTemplate,
  shiftTimeBy,
  toggleCleaningTimes,
} from './domain/workProfile.js'
import { useShiftCalculator } from './composables/useShiftCalculator.js'
import { applyPrepTime, PREP_MINUTES } from './domain/prepTime.js'
import { formatHours, formatRate, roundTo } from './utils/number.js'
import { isValidTime } from './utils/time.js'
import { getNswPublicHolidayLabel, getNswPublicHolidayShortLabel } from './utils/holidays.js'
import { createWorkRecord } from './utils/workRecord.js'
import {
  clearRecordsInMonth,
  ensureUniqueRecordIds,
  nextRecordId,
  recordsInMonth,
  upsertRecordForDate,
} from './utils/scheduleRecords.js'
import { SignupInvite } from './components/SignupInvite.jsx'
import { useSignupHandoff } from './composables/useSignupHandoff.js'
import { t } from './i18n/index.js'
import { amountsHidden, privateText } from './services/amountPrivacy.js'
import './App.scoped.css'

const ShoppingList = lazyComponent(() =>
  import('./components/ShoppingList.jsx').then((module) => module.ShoppingList),
)
const DashboardPage = lazyComponent(() =>
  import('./components/DashboardPage.jsx').then((module) => module.DashboardPage),
)
const AdminPage = lazyComponent(() =>
  import('./components/AdminPage.jsx').then((module) => module.AdminPage),
)
const AccountPage = lazyComponent(() =>
  import('./components/AccountPage.jsx').then((module) => module.AccountPage),
)
const VerifyEmailPage = lazyComponent(() =>
  import('./components/email/VerifyEmailPage.jsx').then((module) => module.VerifyEmailPage),
)
const LegalPage = lazyComponent(() =>
  import('./components/life/v22/LegalPage.jsx').then((module) => module.LegalPage),
)
const VisaJourneySetup = lazyComponent(() =>
  import('./components/VisaJourneySetup.jsx').then((module) => module.VisaJourneySetup),
)
const HistoryImportWizard = lazyComponent(() =>
  import('./components/HistoryImportWizard.jsx').then((module) => module.HistoryImportWizard),
)
const BatchLeaveSheet = lazyComponent(() =>
  import('./components/BatchLeaveSheet.jsx').then((module) => module.BatchLeaveSheet),
)
const BlackoutNoticeSheet = lazyComponent(() =>
  import('./components/BlackoutNoticeSheet.jsx').then((module) => module.BlackoutNoticeSheet),
)
const FinancialEntrySheet = lazyComponent(() =>
  import('./components/FinancialEntrySheet.jsx').then((module) => module.FinancialEntrySheet),
)
const FinancesPage = lazyComponent(() =>
  import('./components/FinancesPage.jsx').then((module) => module.FinancesPage),
)
const PayslipImport = lazyComponent(() =>
  import('./components/PayslipImport.jsx').then((module) => module.PayslipImport),
)
const WorkSetupWizard = lazyComponent(() =>
  import('./components/WorkSetupWizard.jsx').then((module) => module.WorkSetupWizard),
)
const FillPreviewSheet = lazyComponent(() =>
  import('./components/FillPreviewSheet.jsx').then((module) => module.FillPreviewSheet),
)

export const App = component(
  (props) => {
    const hub = ref(null)
    const standalonePage = ['privacy', 'terms', 'verify'].includes(props.entryView)
    const hubPages = ['dashboard', 'finances', 'journey', 'more']
    const bootFailed = ref(false)
    const sessionKey = ref(0)
    const memberSettings = ref(null)
    const pendingSync = ref(false)
    const ledgerFailed = ref(false)
    function finishVerification({ changed, retryVerification }) {
      window.location.replace(
        changed ? '/login' : retryVerification ? '/login?returnTo=more' : '/app?view=more',
      )
    }

    // --- 幣別格式化工具 ---

    // 1. 給明細列表用的（自動拔掉台幣/越南盾的小數點，並加上千分位）
    const formatDisplayMoney = (amount) => {
      const val = Number(amount)
      if (isNaN(val)) return '0.00'
      if (amountsHidden.value) return '•••'
      // 判斷當前幣別是否為「不需要小數點」的國家
      const noDecimals = ['TWD', 'VND', 'KRW', 'JPY', 'THB'].includes(currentCurrency.value)
      return val.toLocaleString('en-US', {
        minimumFractionDigits: noDecimals ? 0 : 2,
        maximumFractionDigits: noDecimals ? 0 : 2,
      })
    }

    // --- 狀態切換與清潔日 ---
    const shiftType = ref('normal') // normal: 正常, leave: 請假
    const isCleaningDay = ref(false)
    const remark = ref('') // ✨ 新增：當日自訂備註狀態

    // --- 控制時間選擇器彈出視窗的開關 ---
    const showStartTimePicker = ref(false)
    const showEndTimePicker = ref(false)

    // --- 滾輪分鐘只列 5 的倍數；手動輸入的其他分鐘（例如 17:07）也保留，打開時才不會錯位 ---
    const startPickerFilter = computed(() => timePickerFilter(startTime.value))
    const endPickerFilter = computed(() => timePickerFilter(endTime.value))
    // 手動輸入的時間格式錯誤時不能儲存
    const timeInputInvalid = ref({ start: false, end: false })
    const hasInvalidTimeInput = computed(
      () => timeInputInvalid.value.start || timeInputInvalid.value.end,
    )

    const onStartTimeConfirm = ({ selectedValues }) => {
      startTime.value = selectedValues.join(':')
      showStartTimePicker.value = false
    }

    const onEndTimeConfirm = ({ selectedValues }) => {
      endTime.value = selectedValues.join(':')
      showEndTimePicker.value = false
    }

    // --- 幣別與匯率相關狀態 ---
    // 先讀這台裝置上次的選擇與匯率，避免首頁先畫 AUD 再跳成 TWD
    const savedDisplayCurrency = readSavedDisplayCurrency() || 'AUD'
    const currentCurrency = ref(savedDisplayCurrency)
    const showCurrencyPicker = ref(false)
    const cachedRates = readCachedRates()
    const exchangeRates = ref(cachedRates || { AUD: 1 })
    /** idle：還沒抓匯率；cached／ready：可以用；failed：確認失敗才退回 AUD */
    const ratesState = ref(
      savedDisplayCurrency === 'AUD' || Number(cachedRates?.[savedDisplayCurrency]) > 0
        ? 'cached'
        : 'idle',
    )

    const currencyColumns = computed(() =>
      ['AUD', 'TWD', 'NZD', 'CNY', 'KRW', 'THB', 'VND', 'USD', 'CAD'].map((value) => ({
        text: t(`currencyNames.${value}`),
        value,
      })),
    )

    const currencySymbol = computed(() => {
      const symbols = {
        AUD: '$',
        NZD: 'NZ$',
        TWD: 'NT$',
        CNY: '¥',
        KRW: '₩',
        THB: '฿',
        VND: '₫',
        USD: 'US$',
        CAD: 'CA$',
      }
      return symbols[currentCurrency.value] || '$'
    })

    const currencyFlag = computed(() => {
      const flags = {
        AUD: '🇦🇺',
        NZD: '🇳🇿',
        TWD: '🇹🇼',
        CNY: '🇨🇳',
        KRW: '🇰🇷',
        THB: '🇹🇭',
        VND: '🇻🇳',
        USD: '🇺🇸',
        CAD: '🇨🇦',
      }
      return flags[currentCurrency.value] || '🪙'
    })

    const currentExchangeRate = computed(() => {
      return exchangeRates.value[currentCurrency.value] || 1
    })
    const hasDisplayRate = (currency) =>
      currency === 'AUD' || Number(exchangeRates.value[currency]) > 0
    // 首頁用：匯率還沒回來時維持所選幣別，不要先畫成 AUD
    const dashboardCurrency = computed(() =>
      resolveDisplayCurrency(currentCurrency.value, exchangeRates.value, {
        pending: !hasDisplayRate(currentCurrency.value) && ratesState.value !== 'failed',
      }),
    )

    const fetchExchangeRates = async () => {
      if (ratesState.value !== 'cached' && ratesState.value !== 'ready')
        ratesState.value = 'loading'
      try {
        const res = await fetch('https://open.er-api.com/v6/latest/AUD', {
          referrerPolicy: 'no-referrer',
        })
        const data = await res.json()
        if (data && data.rates) {
          exchangeRates.value = data.rates
          saveCachedRates(data.rates)
          ratesState.value = 'ready'
          return
        }
      } catch {
        /* 沿用快取；完全沒有匯率時才標成失敗 */
      }
      ratesState.value = hasDisplayRate(currentCurrency.value) ? 'ready' : 'failed'
    }

    // 訪客無需等 API。會員無法連線時保留憑證，不混入訪客紀錄。
    const appReady = ref(false)
    const bootSlow = ref(false)
    let booting = false
    async function bootstrap() {
      if (booting || standalonePage) return
      booting = true
      bootFailed.value = false
      bootSlow.value = false
      const slowTimer = setTimeout(() => (bootSlow.value = true), 4000)
      try {
        const restored = authToken.value || (await restoreSavedSession())
        if (restoreUnavailable.value) throw Error('OFFLINE')
        if (restored) await handleSignedIn()
        else await enterGuest()
        if (!appReady.value) return
        await nextTick()
        const view = props.entryView
        if (view === 'admin' && !authToken.value) {
          signup.handoff.value = { tab: 'more', next: 'admin' }
          authPanelOpen.value = true
        } else if (view === 'login' || view === 'register') {
          if (authToken.value) hub.value?.action(props.returnView || 'dashboard')
          else {
            signup.handoff.value = { tab: 'dashboard', next: props.returnView }
            if (['/signup', '/register', '/login'].includes(location.pathname.replace(/\/$/, '')))
              history.replaceState(history.state, '', '/' + location.search)
            authPanelMode.value = view
            authPanelOpen.value = true
          }
        } else if (view !== 'guest') hub.value?.action(view === 'settings' ? 'more' : view)
        if (sessionExpired.value) showToast(t('app.sessionExpired'))
      } catch {
        bootFailed.value = true
      } finally {
        clearTimeout(slowTimer)
        booting = false
      }
    }
    onMounted(() => {
      if (currentCurrency.value !== 'AUD') void fetchExchangeRates()
      bootstrap()
    })

    const onCurrencyConfirm = ({ selectedOptions }) => {
      currentCurrency.value = selectedOptions[0].value
      showCurrencyPicker.value = false
    }

    // --- 日期與時間基礎變數 ---
    const workDate = ref(today.value)
    // 不預設任何人的上下班時間：有排班範本時由範本帶入，否則讓使用者自己選
    const startTime = ref('')
    const endTime = ref('')
    const dataManagementSections = ref([])
    const scheduleSections = ref([])
    const expandedRecordId = ref('')
    const workInputSection = ref(null)
    const records = ref([])
    // iPhone 主畫面小工具：班表變動時同步（只在 iOS App 內執行）
    useHomeWidgetSync(records)
    const leaveBlackouts = ref([])
    const blackoutNotices = ref([])
    const showBlackoutEditor = ref(false)
    // 集簽追蹤（設定由使用者輸入；進度依班表即時估算）
    const visaJourney = ref(null)
    const visaSetupOpen = ref(false)
    const historyWizardOpen = ref(false)
    const batchLeaveOpen = ref(false)
    const authPanelOpen = ref(false)
    const accountSheetOpen = ref(false)
    const guideGoogleLink = ref(false)
    watch(accountSheetOpen, (open) => {
      if (!open) guideGoogleLink.value = false
    })
    const accountNickname = ref('')
    const payslipImportOpen = ref(false)
    const payslipDeposits = ref(null)

    watch(payslipImportOpen, async (open) => {
      if (!open) return
      payslipDeposits.value = null
      if (!authToken.value) return
      try {
        payslipDeposits.value = await salaryDepositRepository.list()
      } catch {
        payslipDeposits.value = []
      }
    })

    // 薪資單確認後：保存薪資單（會員同時可記錄入帳）、更新費率為「已確認」。
    // 還沒設定班別時，直接接著打開設定精靈的 Step 2，不讓使用者自己找下一步。
    async function applyPayslipImport({ rates, payslip, recordDeposit }) {
      const saved = await workSetup.applyPayslip({ rates, payslip, recordDeposit })
      if (!saved) return
      payslipImportOpen.value = false
      const parts = [
        t('app.payslipSaved'),
        Object.keys(rates).length
          ? t('app.ratesConfirmed', { count: Object.keys(rates).length })
          : '',
      ]
      if (recordDeposit) parts.push(t('app.depositRecorded'))
      showToast(joinList(parts.filter(Boolean)))
      if (!workSetup.setup.value.scheduleReady) {
        openWorkSetup(2)
      } else if (workSetup.pendingAction.value) {
        continuePendingAction(workSetup.pendingAction.value)
      }
    }

    const wizardManual = ref(false)
    function openWorkSetup(step, { manual = false } = {}) {
      wizardManual.value = manual
      payslipImportOpen.value = false
      workSetup.openWizard(step)
    }
    function openManualRates() {
      openWorkSetup(1, { manual: true })
    }
    function openPayslipFromSetup() {
      workSetup.gate.value = { ...workSetup.gate.value, show: false }
      workSetup.wizard.value = { ...workSetup.wizard.value, show: false }
      payslipImportOpen.value = true
    }

    const legal = ref('')
    const reportSection = ref('')
    async function navigate(target, payload, date = today.value) {
      if (target === 'add') {
        hub.value?.action('add')
        return
      }
      if (target === 'privacy' || target === 'terms') legal.value = target
      else if (target === 'register') openSignupFromInvite('MANUAL_SIGNUP')
      else if (target === 'login') openLoginFromHome()
      else if (target === 'payslip') payslipImportOpen.value = true
      else if (target === 'work-setup') openWorkSetup()
      else if (target === 'rates') openManualRates()
      else if (target === 'visa') visaSetupOpen.value = true
      else if (target === 'change-currency') showCurrencyPicker.value = true
      else if (target === 'admin') openAdmin()
      else if (target === 'account') openAccount()
      else if (target === 'autopay') openApplePaySetup()
      else if (target === 'expense') expenseTrackerRef.value?.openForm(undefined, { date })
      else if (target === 'income') openEntrySheet('INCOME', null, date)
      else if (target === 'trip') tripTrackerRef.value?.openTripForm(null, null, { date })
      else if (target === 'item') {
        if (payload.sourceType === 'EXPENSE')
          expenseTrackerRef.value?.openForm({ sourceId: payload.sourceId, date: payload.date })
        else if (payload.sourceType === 'FINANCIAL_ENTRY') openHomeEntry(payload.detail?.entry)
        else if (payload.sourceType === 'TRIP_CHARGE') await openDayTrip(payload.sourceId)
        else activeTab.value = 'ledger'
      } else if (target === 'clear') await clearGuestLocalData()
      else if (target === 'imported') {
        if (!payload.skipped) resetLocalDraft()
        notifyLedgerChanged()
        notifyShoppingChanged()
        await handleSignedIn()
      } else if (target === 'refresh-ledger') await ledger.refresh()
      else if (target === 'retry-sync') await flushRecords()
      else if (target === 'fill-week') {
        workDate.value = date
        visibleMonth.value = date.slice(0, 7)
        loadSelectedDate()
        fillCurrentWeek()
      } else if (target === 'advanced-day') await openDayEditorFromHome(date)
      else if (hubPages.includes(target) || Object.hasOwn(SUB_PAGE_PARENT, target)) {
        if (!(await beforeTabChange(target))) return
        if (target === 'payroll' && activeTab.value !== 'payroll') {
          workDate.value = date
          visibleMonth.value = date.slice(0, 7)
          loadSelectedDate()
          payrollView.value = 'schedule'
        }
        if (target === 'stats') reportSection.value = typeof payload === 'string' ? payload : ''
        activeTab.value = target
      }
    }
    async function flushRecords() {
      const token = authToken.value
      await nextTick()
      try {
        await workPersistence.flush()
      } catch {
        /* Pending rows remain queued for retry. */
      }
      if (token === authToken.value) pendingSync.value = workPersistence.hasPendingChanges()
      return !pendingSync.value && token === authToken.value
    }
    async function replaceRecords(next) {
      records.value = next
      if (!daySheetOpen.value) loadSelectedDate()
      return flushRecords()
    }
    const expenseTrackerRef = ref(null)
    const tripTrackerRef = ref(null)
    // 通用手動交易（一般收入、外幣支出、資金移轉）表單
    const entrySheet = ref({ show: false, entry: null, type: 'INCOME', date: '' })
    function openEntrySheet(type = 'INCOME', entry = null, date = '') {
      entrySheet.value = { show: true, entry, type, date }
    }

    // 首頁快捷操作：切到對應頁面，支出與車資直接打開新增表單
    async function handleQuickAction(action) {
      if (action === 'shift') {
        activeTab.value = 'payroll'
        return
      }
      if (action === 'income') {
        openEntrySheet('INCOME')
        return
      }
      if (action === 'fill-week') {
        activeTab.value = 'payroll'
        workDate.value = today.value
        visibleMonth.value = workDate.value.slice(0, 7)
        loadSelectedDate()
        fillCurrentWeek()
        return
      }
      activeTab.value = action === 'expense' ? 'expenses' : 'trips'
      await nextTick()
      if (action === 'expense') expenseTrackerRef.value?.openForm()
      else tripTrackerRef.value?.openTripForm()
    }

    // 首頁週預算明細點到外幣等手動交易：開原本的交易表單（不切換分頁）
    function openHomeEntry(entry) {
      if (entry) openEntrySheet(entry.type, entry)
    }

    // --- 訪客轉會員：註冊邀請與返回原畫面 ---
    const signup = useSignupHandoff()
    const authPanelMode = ref('login')
    /**
     * 建立帳號並保留資料。source：註冊來源（轉換事件用，例如 PAY_RATE_COMPLETED）；
     * 從 SignupInvite 進來時沒有來源，依邀請類型推斷。
     * @param {string} [source]
     */
    function openSignupFromInvite(source) {
      const conversionSource =
        typeof source === 'string'
          ? source
          : signup.invite.value?.source === 'expense'
            ? 'EXPENSE_SAVE'
            : 'SCHEDULE_SAVE'
      signup.handoff.value = {
        source: signup.invite.value?.source || 'shift',
        tab: activeTab.value,
        date: workDate.value,
      }
      guestConversion.setSource(conversionSource)
      track('signup_started', { source: conversionSource })
      authPanelMode.value = 'register'
      authPanelOpen.value = true
    }
    // 首頁「已有帳號？登入」：同樣記下返回畫面，登入後回到原處（一般登入仍會詢問是否匯入訪客資料）
    function openLoginFromHome() {
      signup.handoff.value = { source: 'shift', tab: activeTab.value, date: workDate.value }
      authPanelMode.value = 'login'
      authPanelOpen.value = true
    }
    // Apple Pay 自動記帳設定精靈：訪客先登入或註冊（保留訪客資料），登入成功後直接回到設定精靈；會員直接打開
    const quickEntryWizard = useQuickEntryWizard()
    // 精靈是全頁畫面：打開時收起帳號頁，不疊多層 popup
    watch(quickEntryWizard.isOpen, (open) => {
      if (open) {
        accountSheetOpen.value = false
        quickEntryWizard.close()
        if (authToken.value) activeTab.value = 'autopay'
      }
    })
    function openApplePaySetup() {
      if (authToken.value) {
        quickEntryWizard.open()
        return
      }
      signup.handoff.value = {
        source: 'expense',
        tab: activeTab.value,
        date: workDate.value,
        next: 'quick-entry',
      }
      guestConversion.setSource('AUTO_EXPENSE_SETUP')
      track('login_required', { source: 'AUTO_EXPENSE_SETUP' })
      authPanelMode.value = 'register'
      authPanelOpen.value = true
    }
    function returnToHandoff(target) {
      // 只回到站內分頁白名單（App 沒有 URL 路由，不接受任何網址）
      activeTab.value = isSafeReturnTab(target.tab) ? target.tab : 'dashboard'
      if (target.next === 'quick-entry') quickEntryWizard.open()
      else if (target.next) nextTick(() => hub.value?.action(target.next))
      if (target.tab === 'payroll' && target.date) {
        workDate.value = target.date
        visibleMonth.value = target.date.slice(0, 7)
        payrollCalendar.value?.reset(parseWorkDate(target.date))
        loadSelectedDate()
      }
    }
    // 關閉登入面板但沒登入（取消、驗證碼失敗後放棄）：留在原畫面繼續當訪客
    watch(authPanelOpen, (open) => {
      if (open) return
      authPanelMode.value = 'login'
      if (!authToken.value) signup.handoff.value = null
    })
    function openAccount() {
      if (authToken.value) accountSheetOpen.value = true
      else authPanelOpen.value = true
    }
    const workPersistence = useWorkRecordsPersistence(records, (error) => showToast(error.message))
    let switchingAccount = false
    let rateWritePaused = false
    // 訪客沒有任何預設費率：未設定就是 0，並由工作設定擋下試算
    let guestRates = {
      baseRate: 0,
      ppeAllowance: 0,
      withholdingTaxRate: 0,
      confirmedLoadingRates: {},
    }
    let guestCurrency = readSavedDisplayCurrency() || 'AUD'
    async function restoreGuestSettings() {
      rateWritePaused = true
      baseRate.value = guestRates.baseRate
      confirmedLoadingRates.value = { ...(guestRates.confirmedLoadingRates || {}) }
      ppeAllowance.value = guestRates.ppeAllowance
      withholdingTaxRate.value = guestRates.withholdingTaxRate
      currentCurrency.value = guestCurrency
      workSetup.restoreGuest(getGuestWorkSetup())
      await nextTick()
      rateWritePaused = false
      loadSelectedDate()
    }

    // 3.0：訪客本機草稿裡的費率與工作設定（工作設定由 workSetupRepositories 在載入時讀回）
    async function hydrateGuestFromDraft() {
      const paySetup = guestDraftStore.draft.value?.paySetup
      if (!paySetup) return restoreGuestSettings()
      const rates = paySetup.rates || {}
      guestRates = {
        baseRate: Number(rates.baseRate) || 0,
        ppeAllowance: Number(rates.ppeAllowance) || 0,
        withholdingTaxRate: Number(rates.withholdingTaxRate) || 0,
        confirmedLoadingRates:
          rates.confirmedLoadingRates && typeof rates.confirmedLoadingRates === 'object'
            ? { ...rates.confirmedLoadingRates }
            : {},
      }
      await restoreGuestSettings()
    }
    function resetLocalDraft() {
      guestDraftStore.clear()
      if (!authToken.value) {
        records.value = []
        leaveBlackouts.value = []
        blackoutNotices.value = []
        visaJourney.value = null
      }
      resetGuestDashboardSettings()
      resetGuestWorkSetup()
      clearGuestData()
      guestRates = {
        baseRate: 0,
        ppeAllowance: 0,
        withholdingTaxRate: 0,
        confirmedLoadingRates: {},
      }
      guestCurrency = 'AUD'
      saveDisplayCurrency('AUD')
      try {
        localStorage.removeItem('et.guest.entered')
      } catch {
        /* memory only */
      }
    }
    async function clearGuestLocalData() {
      if (authToken.value) return
      forgetTodayLayout(0)
      resetLocalDraft()
      await enterGuest()
      showToast(t('life.guest.cleared'))
    }
    function resetViews() {
      for (const flag of [
        authPanelOpen,
        accountSheetOpen,
        showBlackoutEditor,
        visaSetupOpen,
        historyWizardOpen,
        batchLeaveOpen,
        payslipImportOpen,
        daySheetOpen,
        showCurrencyPicker,
        fillPreviewOpen,
        monthMenuOpen,
        showStartTimePicker,
        showEndTimePicker,
      ]) {
        flag.value = false
      }
      entrySheet.value = { show: false, entry: null, type: 'INCOME', date: '' }
      workSetup.pendingAction.value = null
      workSetup.wizard.value.show = false
      workSetup.gate.value.show = false
      payslipDeposits.value = null
      pendingSync.value = false
      ledgerFailed.value = false
      memberSettings.value = null
      reportSection.value = ''
      accountNickname.value = ''
      sessionKey.value++
    }
    async function enterGuest() {
      if (authToken.value) return
      appReady.value = false
      resetViews()
      switchingAccount = true
      try {
        await workPersistence.restoreGuestRecords()
        if (authToken.value) return
        workDate.value = today.value
        leaveBlackouts.value = getGuestLeaveBlackouts()
        blackoutNotices.value = getGuestBlackoutNotices()
        visaJourney.value = getGuestVisaJourney()
        await hydrateGuestFromDraft()
        void loadPreferences()
        activeTab.value = 'dashboard'
        ledger.ensureLoaded()
        appReady.value = true
        bootFailed.value = false
      } finally {
        switchingAccount = false
      }
    }
    async function handleSignedIn({ kind = '', linkGoogle = false } = {}) {
      const token = authToken.value
      if (!token) return
      if (kind === 'register') countUse('funnel', 'signup_completed')
      const endPhase = startPerfPhase('登入後載入資料')
      const handoff = signup.handoff.value
      appReady.value = false
      bootFailed.value = false
      resetViews()
      switchingAccount = true
      rateWritePaused = true
      try {
        const [ready, memberWork, rates, settings, profile, blackouts, notices, visa] =
          await Promise.all([
            loadPreferences(),
            apiRequest('/work-records'),
            apiRequest('/salary-rates'),
            apiRequest('/dashboard-settings'),
            workProfileRepository.load(),
            leaveBlackoutRepository.list(),
            blackoutNoticeRepository.list(),
            visaJourneyRepository.load(),
          ])
        if (token !== authToken.value || !ready) throw Error('MEMBER_LOAD')
        await Promise.all([
          workPersistence.loadMemberRecords(memberWork),
          workSetup.loadMember(rates, { profile }),
        ])
        if (token !== authToken.value) throw Error('SESSION_CHANGED')
        memberSettings.value = settings
        leaveBlackouts.value = blackouts || []
        blackoutNotices.value = notices || []
        visaJourney.value = visa || null
        baseRate.value = Number(rates?.baseRate ?? 0)
        ppeAllowance.value = Number(rates?.ppeAllowance ?? 0)
        withholdingTaxRate.value = Number(rates?.withholdingTaxRate ?? 0)
        workDate.value = today.value
        loadSelectedDate()
        currentCurrency.value = settings.displayCurrency || readSavedDisplayCurrency() || 'AUD'
        saveDisplayCurrency(currentCurrency.value)
        applyAccountLocale(settings.language)
        ledger.ensureLoaded()
        signup.handoff.value = null
        appReady.value = true
        if (handoff) returnToHandoff(handoff)
        if (linkGoogle) {
          await nextTick()
          if (token !== authToken.value) return
          guideGoogleLink.value = true
          openAccount()
        }
        accountRepository
          .get()
          .then((account) => {
            if (token === authToken.value) accountNickname.value = account.nickname || ''
          })
          .catch(() => {})
      } catch {
        if (!authToken.value) await enterGuest()
        else if (authToken.value === token) bootFailed.value = true
      } finally {
        await nextTick()
        rateWritePaused = false
        switchingAccount = false
        endPhase()
      }
    }

    async function handleSignOut() {
      switchingAccount = true
      try {
        if (!(await flushRecords())) {
          try {
            await showConfirmDialog({
              message: w('leavePending'),
              confirmButtonText: w('signOut'),
              cancelButtonText: w('cancel'),
            })
          } catch {
            return
          }
        }
        appReady.value = false
        try {
          await signOut()
        } catch {
          showToast(t('app.signOutFailed'))
        }
        await enterGuest()
      } finally {
        switchingAccount = false
      }
    }

    function handleAccountDeleted() {
      if (userSeq.value) forgetTodayLayout(userSeq.value)
      clearSession()
      showToast(t('app.accountDeleted'))
    }

    watch(
      authToken,
      (token) => {
        if (!token) {
          appReady.value = false
          if (!switchingAccount) void enterGuest()
        }
      },
      { flush: 'sync' },
    )
    const activeTab = ref('dashboard')
    // 薪資頁分成三段：班表（日曆）、本週（結算與明細）、設定（費率、班別、匯出）
    const PAYROLL_VIEWS = [{ id: 'schedule' }, { id: 'week' }, { id: 'settings' }]
    const payrollView = ref('schedule')
    // 點日曆日期時打開的當天面板
    const daySheetOpen = ref(false)
    // 3.0：點日期先看當日摘要（工作、收支、生活、操作）；按「編輯班表」才進入時間編輯
    // 當天面板只用來編輯班表；當日摘要在月曆下方（Phase 4）
    const daySheetMode = ref('edit')
    const monthMenuOpen = ref(false)
    const SUB_PAGE_PARENT = Object.freeze({
      shopping: 'more',
      admin: 'more',
      expenses: 'finances',
      trips: 'finances',
      ledger: 'finances',
      stats: 'more',
      autopay: 'more',
      payroll: 'journey',
    })
    const tabbarActive = computed(() => SUB_PAGE_PARENT[activeTab.value] ?? activeTab.value)

    // --- 管理後台：網址 #/admin（靜態網站沒有伺服器轉址，所以用 hash）；權限由後端驗證 ---
    const ADMIN_HASH = '#/admin'
    function openAdmin() {
      if (!isSuperAdmin.value) return
      activeTab.value = 'admin'
    }
    startUsage()
    watch(activeTab, (tab) => countUse('page', tab), { immediate: true })
    // 只算使用者這次真的存下的資料；開啟或登入時載入既有資料期間 appReady 是 false
    watch(
      () => records.value.length,
      (count, before) => count > before && appReady.value && countUse('funnel', 'shift_saved'),
    )
    watch(payslipImportOpen, (open) => open && countUse('tool', 'payslip-import'))
    watch(visaSetupOpen, (open) => open && countUse('tool', 'visa-setup'))
    watch(activeTab, (tab) => {
      // 保留 history.state，不清掉返回鍵的守門紀錄
      if (tab === 'admin' && window.location.hash !== ADMIN_HASH)
        window.history.replaceState(window.history.state, '', ADMIN_HASH)
      if (tab !== 'admin' && window.location.hash === ADMIN_HASH)
        window.history.replaceState(
          window.history.state,
          '',
          window.location.pathname + window.location.search,
        )
    })
    // 登出或失去管理員權限時離開管理後台
    watch(isSuperAdmin, (admin) => {
      if (!admin && activeTab.value === 'admin') activeTab.value = 'more'
      if (admin && window.location.hash === ADMIN_HASH) activeTab.value = 'admin'
    })
    // 返回鍵：子頁面回上一層、其他分頁回首頁；首頁再按返回才離開 App
    // 薪資頁有未儲存的單日修改時先提醒，取消就留在原地
    registerPageBack({
      canGoBack: () => activeTab.value !== 'dashboard',
      back: () => {
        const target = SUB_PAGE_PARENT[activeTab.value] ?? 'dashboard'
        if (activeTab.value === 'dashboard') return false
        if (activeTab.value === 'payroll') {
          confirmLeaveDayEditor().then((proceed) => {
            if (proceed) activeTab.value = target
          })
          return true
        }
        activeTab.value = target
        return true
      },
    })
    watch(activeTab, () => {
      window.scrollTo(0, 0)
      nextTick(ensureBackGuard)
    })
    const payBreakdownOpen = ref([])
    const advancedRatesOpen = ref([])
    const visibleMonth = ref(workDate.value.slice(0, 7))
    const scheduleMonth = ref(visibleMonth.value)
    const displayedMonthRange = computed(() => getMonthRange(visibleMonth.value))
    const displayedMonthRecords = computed(() => recordsInMonth(records.value, visibleMonth.value))
    const monthlyScheduleRecords = computed(() =>
      recordsInMonth(records.value, scheduleMonth.value).sort((a, b) =>
        a.workDate === b.workDate
          ? a.startTime.localeCompare(b.startTime)
          : a.workDate.localeCompare(b.workDate),
      ),
    )
    watch(visibleMonth, (month) => {
      scheduleMonth.value = month
    })

    const onCalendarPanelChange = ({ date }) => {
      visibleMonth.value = formatLocalDate(date).slice(0, 7)
    }

    const moveScheduleMonth = (direction) => {
      const [year, month] = scheduleMonth.value.split('-').map(Number)
      scheduleMonth.value = formatLocalDate(new Date(year, month - 1 + direction, 1)).slice(0, 7)
    }

    const parseWorkDate = (dateText) => {
      const [year, month, day] = dateText.split('-').map(Number)
      return new Date(year, month - 1, day)
    }

    const calendarDefaultDate = computed(() => parseWorkDate(workDate.value))
    // 日曆範圍隨今天往後滾動，並涵蓋目前選取日期與所有班表日期（不再固定停在 2027 年底）
    const calendarRange = computed(() =>
      getCalendarDateRange({
        dates: [workDate.value, ...records.value.map((record) => record.workDate)],
      }),
    )
    // 只在年份變動時產生新的 Date，避免每次編輯班表都觸發 van-calendar 重設
    const calendarMinYear = computed(() => calendarRange.value.minDate.getFullYear())
    const calendarMaxYear = computed(() => calendarRange.value.maxDate.getFullYear())
    const calendarMinDate = computed(() => new Date(calendarMinYear.value, 0, 1))
    const calendarMaxDate = computed(() => new Date(calendarMaxYear.value, 11, 31))
    const selectedRecord = computed(() =>
      records.value.find((record) => record.workDate === workDate.value),
    )
    // 禁休公告：新的期間公告＋舊版單日禁休一起顯示。只是提醒，不影響班表、薪資或集簽。
    const allBlackoutNotices = computed(() => [
      ...blackoutNotices.value,
      ...leaveBlackouts.value.map(legacyBlackoutToNotice),
    ])
    const selectedNotices = computed(() =>
      getNoticesForDate(allBlackoutNotices.value, workDate.value),
    )

    const openBlackoutEditor = () => {
      showBlackoutEditor.value = true
    }

    async function saveBlackoutNotice(notice, previous) {
      const saved = await blackoutNoticeRepository.save(notice)
      blackoutNotices.value = upsertBlackoutNotice(blackoutNotices.value, saved)
      // 舊版單日禁休編輯後已轉存成新公告，移除舊的那一筆
      if (previous?.legacyDate) {
        await leaveBlackoutRepository.remove(previous.legacyDate)
        leaveBlackouts.value = removeLeaveBlackout(leaveBlackouts.value, previous.legacyDate)
      }
    }

    async function removeBlackoutNotice(notice) {
      if (notice.legacyDate) {
        await leaveBlackoutRepository.remove(notice.legacyDate)
        leaveBlackouts.value = removeLeaveBlackout(leaveBlackouts.value, notice.legacyDate)
        return
      }
      await blackoutNoticeRepository.remove(notice.id)
      blackoutNotices.value = blackoutNotices.value.filter((item) => item.id !== notice.id)
    }

    // 這天依使用者的每週排班應該上什麼班（沒有設定就是 null，不再用任何人的固定班表）
    const plannedShiftFor = (date) => getPlannedShift(workSetup.profile.value, date)
    const selectedPlannedShift = computed(() => {
      const plan = plannedShiftFor(workDate.value)
      return plan && plan.shiftType !== 'leave' ? plan : null
    })
    const selectedDateHasDefaultShift = computed(() => Boolean(selectedPlannedShift.value))

    // --- 未儲存提醒：載入某天時記下基準值，目前的值和基準值不同就是有未儲存修改 ---
    // 初始值＝空白編輯器（訪客一開始不會呼叫 loadSelectedDate）
    const dayEditorBaseline = ref(snapshotDayEditor({}))
    const timeFieldKey = ref(0)
    const currentDayEditorState = () =>
      snapshotDayEditor({
        startTime: startTime.value,
        endTime: endTime.value,
        shiftType: shiftType.value,
        isCleaningDay: isCleaningDay.value,
        remark: remark.value,
        smokoCountOverride: smokoCountOverride.value,
      })
    const markDayEditorClean = () => {
      dayEditorBaseline.value = currentDayEditorState()
    }
    const dayEditorDirty = computed(() =>
      isDayEditorDirty(dayEditorBaseline.value, currentDayEditorState()),
    )

    const loadSelectedDate = () => {
      const existingRecord = selectedRecord.value
      smokoCountOverride.value = null
      // 重新建立時間欄位，清掉沒通過驗證的輸入
      timeFieldKey.value += 1

      if (existingRecord) {
        startTime.value = existingRecord.startTime
        endTime.value = existingRecord.endTime
        shiftType.value = existingRecord.shiftType || 'normal'
        isCleaningDay.value = existingRecord.isCleaningDay || false
        remark.value = existingRecord.remark || ''
      } else {
        const planned = selectedPlannedShift.value
        startTime.value = planned?.startTime ?? ''
        endTime.value = planned?.endTime ?? ''
        shiftType.value = 'normal'
        isCleaningDay.value = planned?.isCleaningDay ?? false
        remark.value = ''
      }
      markDayEditorClean()
    }

    // 有未儲存修改時先問：儲存（成功才繼續）／不儲存（丟棄後繼續）／取消（留在原地）
    const unsavedPrompt = ref({ show: false, date: '' })
    let resolveUnsavedPrompt = null
    const unsavedActions = computed(() => [
      { name: t('common.save'), value: 'save', color: '#1989fa' },
      { name: t('payrollPage.dontSave'), value: 'discard', color: '#ee0a24' },
    ])
    // 當天面板的生活紀錄（日記）也算在同一個未儲存提醒裡
    const dayLifeCard = ref(null)
    const daySheetDirty = computed(() => dayEditorDirty.value || Boolean(dayLifeCard.value?.dirty))
    function confirmLeaveDayEditor() {
      if (!daySheetDirty.value) return Promise.resolve(true)
      resolveUnsavedPrompt?.(false)
      unsavedPrompt.value = { show: true, date: workDate.value }
      return new Promise((resolve) => {
        resolveUnsavedPrompt = resolve
      })
    }
    function finishUnsavedPrompt(proceed) {
      const resolve = resolveUnsavedPrompt
      resolveUnsavedPrompt = null
      unsavedPrompt.value = { ...unsavedPrompt.value, show: false }
      resolve?.(proceed)
    }
    async function onUnsavedAction(action) {
      if (action.value === 'save') {
        const shiftSaved = dayEditorDirty.value ? addTodayRecordToList() : true
        const lifeSaved =
          shiftSaved && dayLifeCard.value ? await dayLifeCard.value.save() : shiftSaved
        finishUnsavedPrompt(Boolean(lifeSaved))
        return
      }
      loadSelectedDate()
      dayLifeCard.value?.reset()
      finishUnsavedPrompt(true)
    }
    // 點遮罩、取消、手機返回都當作「取消」（選項不自動關閉，由 onUnsavedAction 關，避免先被當成取消）
    function onUnsavedPromptShow(show) {
      if (!show && resolveUnsavedPrompt) finishUnsavedPrompt(false)
    }

    // 離開薪資頁前檢查
    const beforeTabChange = (tab) =>
      activeTab.value === 'payroll' && tab !== 'payroll' ? confirmLeaveDayEditor() : true

    // 點擊日曆上的某一天
    const payrollCalendar = ref(null)
    const onDateSelect = async (date) => {
      const year = date.getFullYear()
      const month = String(date.getMonth() + 1).padStart(2, '0')
      const day = String(date.getDate()).padStart(2, '0')
      const nextDate = `${year}-${month}-${day}`
      if (nextDate === workDate.value) {
        // 同一天：只更新選取與月曆下方的摘要；有未儲存修改就保留
        if (!dayEditorDirty.value) loadSelectedDate()
        return
      }
      if (!(await confirmLeaveDayEditor())) {
        // 留在原本那天：日曆的選取也退回去
        payrollCalendar.value?.reset(parseWorkDate(workDate.value))
        return
      }
      showBlackoutEditor.value = false
      workDate.value = nextDate
      visibleMonth.value = `${year}-${month}`
      loadSelectedDate()
      // 點日期不開彈窗：月曆下方的摘要跟著換日；展開的明細收起
      dayMoneyOpen.value = false
      dayMoreOpen.value = false
    }

    // 首頁今日班表的「工作地點」：存進工作設定（會員寫回帳號，訪客只在這次開啟期間）
    async function saveWorkplace(workplace) {
      const saved = await workSetup.saveProfile({ ...workSetup.profile.value, workplace })
      showToast(saved.workplace ? t('common.saved') : t('shiftCard.workplaceCleared'))
    }

    // 首頁「調整上下班時間」：不切換分頁，直接打開那天的當天面板並捲到時間欄位
    // （同一個面板、同一套薪資計算與未儲存提醒）
    async function openDayEditorFromHome(date, { focus = false } = {}) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return
      if (date !== workDate.value) {
        if (!(await confirmLeaveDayEditor())) return
        showBlackoutEditor.value = false
        workDate.value = date
        visibleMonth.value = date.slice(0, 7)
        payrollCalendar.value?.reset(parseWorkDate(date))
        loadSelectedDate()
      } else if (!dayEditorDirty.value) {
        loadSelectedDate()
      }
      ledger.ensureLoaded()
      daySheetMode.value = 'edit'
      daySheetOpen.value = true
      // 等面板滑出後再捲動，避免動畫中捲動位置被重設
      setTimeout(() => {
        workInputSection.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        // 訪客「算這一班能賺多少」：把焦點帶到上班時間欄位
        if (focus)
          workInputSection.value
            ?.querySelector('.time-text-field input')
            ?.focus({ preventScroll: true })
      }, 320)
    }

    // 關閉當天面板（×、點遮罩）前，有未儲存修改就先提醒；取消就留在面板
    const beforeDaySheetClose = () => confirmLeaveDayEditor()
    async function closeDaySheet() {
      if (await confirmLeaveDayEditor()) daySheetOpen.value = false
    }

    // 月曆下方摘要的展開狀態（同一時間最多一個編輯遮罩：摘要本身不是彈窗）
    const dayMoneyOpen = ref(false)
    const dayMoreOpen = ref(false)
    const dayLifeOpen = ref(false)
    // 生活紀錄第一次展開才載入；之後收起只隱藏，保留未儲存的草稿
    const dayLifeMounted = ref(false)
    function toggleDayLife() {
      dayLifeMounted.value = true
      dayLifeOpen.value = !dayLifeOpen.value
    }
    const dayMoneyPreview = computed(() => getDayMoneyPreview(selectedDailyNet.value))

    // 打開其他表單：班表編輯面板開著時先確認未儲存修改並收起，不疊兩層彈窗；
    // 從月曆下方摘要打開時直接開（表單關閉後回到同一月份、同一日期）
    async function openFromDaySheet(open) {
      if (daySheetOpen.value) {
        if (!(await confirmLeaveDayEditor())) return
        daySheetOpen.value = false
      }
      open()
    }
    // 編輯班表時遇到「尚未設定費率」：收起面板（保留草稿）再開設定精靈，不疊兩層
    function openSetupFromDayEditor() {
      daySheetOpen.value = false
      openWorkSetup(1)
    }

    // 日期明細的財務項目：連到原本的支出／車資編輯流程；工作項目捲到下方的班表編輯
    async function openDayExpense(sourceId) {
      // 不切到收支分頁：表單蓋在日曆上，完成或取消都回到原日期
      await openFromDaySheet(() => expenseTrackerRef.value?.openForm({ sourceId }))
    }
    async function openDayEntry(entryId) {
      const entry = ledger.entries.value.find((item) => item.id === entryId)
      if (!entry) return
      await openFromDaySheet(() => openEntrySheet(entry.type, entry))
    }
    async function openDayTrip(tripId) {
      const trip = ledger.trips.value.find((item) => item.id === tripId)
      if (!trip) return
      await openFromDaySheet(() => tripTrackerRef.value?.openTripForm(trip))
    }
    async function scrollToWorkInput() {
      startDayEdit()
      await nextTick()
      workInputSection.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
    // 當日摘要的操作：班表編輯是單一面板；新增支出／收入／車資預設這一天
    function startDayEdit() {
      if (!dayEditorDirty.value) loadSelectedDate()
      ledger.ensureLoaded()
      daySheetMode.value = 'edit'
      daySheetOpen.value = true
    }
    async function addOnDay(kind) {
      const date = workDate.value
      await openFromDaySheet(async () => {
        if (kind === 'income') {
          openEntrySheet('INCOME', null, date)
          return
        }
        if (kind === 'expense') expenseTrackerRef.value?.openForm(undefined, { date })
        else tripTrackerRef.value?.openTripForm(null, null, { date })
      })
    }

    // 切換班表／本週／設定前也檢查
    async function switchPayrollView(view) {
      if (view === payrollView.value) return
      if (await confirmLeaveDayEditor()) payrollView.value = view
    }

    function saveDayFromSheet() {
      const saved = addTodayRecordToList()
      // 存進去就收起面板；被設定閘門擋下時也收起，讓閘門不疊在面板上（修改仍保留，下次打開還在）
      if (saved || workSetup.gate.value.show) daySheetOpen.value = false
    }

    // --- 填滿本週／本月：先檢查設定 → 預覽 → 使用者確認後才寫入 ---
    const fillPreviewOpen = ref(false)
    const fillPreview = ref(null)

    const datesBetween = (start, end) => {
      const dates = []
      const cursor = parseWorkDate(start)
      const last = parseWorkDate(end)
      while (cursor <= last) {
        dates.push(formatLocalDate(cursor))
        cursor.setDate(cursor.getDate() + 1)
      }
      return dates
    }

    /**
     * 依工作設定產生區間內的班表（不寫入）。已有紀錄的日期一律略過。
     * 跨午夜的班仍記在上班當天，薪資由計算引擎依實際時段切分（含跨月、跨週）。
     */
    function buildPlannedRecords(profile, dates, existing = records.value) {
      const { plan, skippedExisting, offDays } = planFill(existing, profile, dates)
      const smoko = getSmokoInputs(profile.smoko)
      let nextId = nextRecordId(records.value)
      const built = []
      for (const item of plan) {
        const record = buildWorkRecordFromInputs({
          id: nextId++,
          workDate: item.date,
          startTime: item.startTime,
          endTime: item.endTime,
          shiftType: item.shiftType,
          isCleaningDay: item.isCleaningDay,
          remark: '',
          prepMinutes: currentPrepMinutes.value,
          smokoCountOverride: smoko.smokoCountOverride,
          smokoMinutes: smoko.deductMinutesPerBreak,
        })
        if (record)
          built.push({ ...record, shiftName: item.shiftType === 'leave' ? '' : item.name })
      }
      return { records: built, skippedExisting, offDays }
    }

    function openFillPreview({ start, end, title }) {
      const result = buildPlannedRecords(workSetup.profile.value, datesBetween(start, end))
      const short = (date) => date.slice(5).replace('-', '/')
      fillPreview.value = {
        title,
        rangeLabel: `${short(start)} – ${short(end)}`,
        ...result,
        summary: summarizeFillPreview(result.records),
      }
      fillPreviewOpen.value = true
    }

    function confirmFillPreview() {
      const preview = fillPreview.value
      if (!preview?.records.length) return
      // 寫入前再確認一次：預覽打開期間若新增了紀錄，那些日期不覆蓋
      const taken = new Set(records.value.map((record) => record.workDate))
      const additions = preview.records
        .filter((record) => !taken.has(record.workDate))
        .map((row) => {
          const record = { ...row }
          delete record.shiftName
          return record
        })
      records.value = ensureUniqueRecordIds([...records.value, ...additions])
      fillPreviewOpen.value = false
      loadSelectedDate()
      showToast(t('payrollPage.addedRecords', { count: additions.length }))
      reportEvent('FILL_MONTH_COMPLETED', { details: { count: additions.length } })
    }

    function runFillAction(action) {
      if (!workSetup.requireSetup(action)) return
      openFillPreview(action.payload)
    }

    const fillCurrentWeek = () => {
      const range = getWeekRange(workDate.value)
      if (!range) return
      runFillAction({
        type: 'FILL_WEEK',
        label: t('payrollPage.fillWeek'),
        payload: { ...range, title: t('payrollPage.fillWeek') },
      })
    }

    const fillCurrentMonth = () => {
      const range = displayedMonthRange.value
      if (!range) return
      const month = Number(visibleMonth.value.slice(5))
      runFillAction({
        type: 'FILL_MONTH',
        label: t('payrollPage.fillMonthLabel', { month }),
        payload: {
          ...range,
          title: t('payrollPage.fillMonthTitle', { year: visibleMonth.value.slice(0, 4), month }),
        },
      })
    }

    // 設定完成後回到使用者原本的操作
    function continuePendingAction(action) {
      workSetup.wizard.value = { ...workSetup.wizard.value, show: false }
      workSetup.pendingAction.value = null
      if (!action) {
        activeTab.value = 'payroll'
        return
      }
      if (action.type === 'HISTORY_IMPORT') {
        historyWizardOpen.value = true
        return
      }
      activeTab.value = 'payroll'
      if (action.type === 'ADD_SHIFT') {
        addTodayRecordToList()
        return
      }
      openFillPreview(action.payload)
    }

    // 精靈 Step 3 的「以本週為例」預覽：用草稿設定試算，不寫入
    function previewSetupWeek(draftProfile) {
      const range = getWeekRange(today.value)
      if (!range) return null
      const dates = datesBetween(range.start, range.end)
      const { records: built } = buildPlannedRecords(draftProfile, dates, [])
      const byDate = new Map(built.map((record) => [record.workDate, record]))
      const days = dates.map((date) => {
        const record = byDate.get(date)
        const worked = record && record.shiftType !== 'leave'
        return {
          date,
          weekday: weekdayShort(parseWorkDate(date)),
          name: worked ? record.shiftName : '',
          leave: record?.shiftType === 'leave',
          time: worked
            ? `${record.startTime}–${record.endTime}${record.endTime <= record.startTime ? t('payrollPage.nextDayShort') : ''}`
            : '',
          paidMinutes: worked ? record.paidMinutes : 0,
          grossCents: worked ? Math.round(record.grossPay * 100) : 0,
        }
      })
      return { days, summary: summarizeFillPreview(built) }
    }

    const clearCurrentMonth = async () => {
      const count = displayedMonthRecords.value.length
      if (!count) return showToast(t('payrollPage.nothingToClear', { month: visibleMonth.value }))
      const markedCount = displayedMonthRecords.value.filter(
        (record) => record.designatedWork,
      ).length
      try {
        await showConfirmDialog({
          title: t('payrollPage.clearTitle', { month: visibleMonth.value }),
          message: t('payrollPage.clearMessage', {
            start: displayedMonthRange.value.start,
            end: displayedMonthRange.value.end,
            count,
            marked: markedCount,
          }),
          confirmButtonText: t('payrollPage.clearConfirm'),
          confirmButtonColor: '#ee0a24',
        })
        records.value = clearRecordsInMonth(records.value, visibleMonth.value)
        if (workDate.value.startsWith(visibleMonth.value)) loadSelectedDate()
        showToast(t('payrollPage.cleared', { count }))
      } catch {
        // The user cancelled the destructive action.
      }
    }

    const selectedHolidayLabel = computed(() => {
      if (!workDate.value) return ''
      return getNswPublicHolidayLabel(parseWorkDate(workDate.value))
    })

    // --- 生活日曆：每日預估淨收支（計算在 domain/dailyNet.js） ---
    const ledger = useLedgerSnapshot(
      () => (ledgerFailed.value = true),
      () => (ledgerFailed.value = false),
    )
    const lifeSource = computed(() => ({
      workRecords: records.value,
      trips: ledger.trips.value,
      expenses: ledger.expenses.value,
      entries: ledger.entries.value,
      salaryDeposits: ledger.salaryDeposits.value || [],
      passengerNames: passengerNames.value,
    }))
    watch(
      activeTab,
      (tab) => {
        if (tab === 'payroll') ledger.ensureLoaded()
      },
      { immediate: true },
    )
    const passengerNames = computed(() =>
      Object.fromEntries(
        ledger.passengers.value.map((passenger) => [passenger.id, passenger.name]),
      ),
    )
    const dailyNetByDate = computed(() =>
      getEstimatedDailyNet({
        range: {
          start: formatLocalDate(calendarMinDate.value),
          end: formatLocalDate(calendarMaxDate.value),
        },
        workRecords: records.value,
        trips: ledger.trips.value,
        expenses: ledger.expenses.value,
        salaryDeposits: ledger.salaryDeposits.value,
        entries: ledger.entries.value,
        passengerNames: passengerNames.value,
      }),
    )
    const selectedDailyNet = computed(() => dailyNetByDate.value.get(workDate.value) ?? null)
    const calendarMoney = (/** @type {number} */ cents) =>
      privateText(formatCentsIn(cents, dashboardCurrency.value))
    const signedCalendarMoney = (/** @type {number} */ cents) =>
      `${cents > 0 ? '+' : cents < 0 ? '−' : ''}${calendarMoney(Math.abs(cents))}`

    // ✨ 日曆格式化：上方放假日/清潔日/假別，下方放每日預估淨額
    const holidayCalendarFormatter = (day) => {
      if (!day.date) return day

      const year = day.date.getFullYear()
      const month = String(day.date.getMonth() + 1).padStart(2, '0')
      const dayNum = String(day.date.getDate()).padStart(2, '0')
      const dateStr = `${year}-${month}-${dayNum}`

      const holidayLabel = getNswPublicHolidayShortLabel(day.date)
      const isBlackout = getNoticesForDate(allBlackoutNotices.value, dateStr).length > 0
      const record = records.value.find((r) => r.workDate === dateStr)
      // 清潔班只依使用者自己的班表或排班設定標示，不再固定星期二
      const isCleaning = record
        ? record.isCleaningDay === true
        : plannedShiftFor(dateStr)?.isCleaningDay === true

      // 1. 處理上方標籤 (國定假日 / 清潔日)
      if (holidayLabel) {
        day.topInfo = holidayLabel
        day.className = `${day.className || ''} holiday-day`.trim()
      } else if (isBlackout) {
        day.topInfo = t('payrollPage.blackoutTag')
      } else if (isCleaning) {
        day.topInfo = t('payrollPage.cleaningTag')
        day.className = `${day.className || ''} cleaning-day`.trim()
      }
      if (isBlackout) day.className = `${day.className || ''} leave-blackout-day`.trim()

      // 請假：沒有假日／禁休／清潔班標籤時，把假別放上方（下方留給淨額）
      if (record?.shiftType === 'leave' && !holidayLabel && !isBlackout) {
        day.topInfo = record.leaveType
          ? leaveTypeShortLabel(record.leaveType, getLeaveLabel(record).slice(0, 2))
          : t('payrollPage.leaveTag')
      }

      // 2. 下方：每日預估淨額（工作收入＋車資應收－生活支出）；沒有任何紀錄就留白
      let classNames = []
      const net = dailyNetByDate.value.get(dateStr)
      if (hasDailyNetActivity(net)) {
        const formatted = formatDailyNet(net.netCents, dashboardCurrency.value.rate)
        day.bottomInfo = amountsHidden.value ? '•••' : formatted.text
        classNames.push(`net-${formatted.sign}`)
      }

      if (record) {
        classNames.push(record.shiftType === 'leave' ? 'record-leave-day' : 'record-work-day')

        if (record.remark && record.remark.trim() !== '') {
          classNames.push('has-remark-day')
        }
      }

      day.className = `${day.className || ''} ${classNames.join(' ')}`.trim()
      return day
    }

    // --- 費率設定 ---
    // 每位使用者自己的費率：未設定就是 0，並由「工作設定」擋下試算；不再有任何人的預設時薪或稅率。
    const baseRate = ref(0)
    const ppeAllowance = ref(0)
    // 本期實際預扣比例（PAYG withholding）＝薪資單 Tax ÷ Gross，或使用者手動輸入；與年度應繳稅額分開
    const withholdingTaxRate = ref(0)
    // 已由薪資單或使用者確認的加成費率（未確認的不在這裡）
    const confirmedLoadingRates = ref({})

    const workSetup = useWorkSetup({
      baseRate,
      ppeAllowance,
      withholdingTaxRate,
      confirmedLoadingRates,
    })
    watch(
      () => workSetup.setup.value.payReady,
      (ready) => ready && appReady.value && countUse('funnel', 'rates_saved'),
    )

    // --- 當天快速調整：選班別、標記清潔日、提早／延後 ---
    // 主管每天在群組公布當天時間（常差 5–30 分鐘），清潔日也是前一天才知道，所以都在當天調整，不改每週排班
    const dayShiftTemplates = computed(() => workSetup.profile.value.shiftTemplates)
    const selectedShiftTemplate = computed(() =>
      matchShiftTemplate(dayShiftTemplates.value, startTime.value, isCleaningDay.value),
    )
    const applyShiftTemplate = (template) => {
      const times = getTemplateTimes(template, isCleaningDay.value)
      startTime.value = times.startTime
      endTime.value = times.endTime
    }
    const setCleaningDay = (value) => {
      const next = toggleCleaningTimes(
        dayShiftTemplates.value,
        { startTime: startTime.value, endTime: endTime.value },
        value,
      )
      isCleaningDay.value = value
      startTime.value = next.startTime
      endTime.value = next.endTime
    }
    const nudgeTime = (field, minutes) => {
      const target = field === 'start' ? startTime : endTime
      if (!isValidTime(target.value)) return
      target.value = shiftTimeBy(target.value, minutes)
    }
    const TIME_NUDGES = [-15, -5, 5, 15]
    // 剛完成或修改工作設定時，選取中的日期若還沒有班表也還沒填時間，直接帶入排班時間
    watch(
      () => workSetup.profile.value,
      () => {
        if (!selectedRecord.value && !startTime.value && !endTime.value) loadSelectedDate()
      },
    )
    const setupState = workSetup.setup
    // 班表段的設定摘要：最多列兩個班別名稱
    const setupShiftNames = computed(() => {
      const names = workSetup.profile.value.shiftTemplates
        .map((template) => shiftNameLabel(template.name, template.preset))
        .filter(Boolean)
      return names.length > 2
        ? t('payrollPage.moreShifts', { names: joinList(names.slice(0, 2)), count: names.length })
        : joinList(names)
    })

    // 計算用的加成費率：已確認＝實際值；未確認＝使用者同意暫估時用預設倍率，否則不計入（並在畫面標示）。
    // 舊班表的金額在儲存當下已固定，費率變更不會改變歷史班表。
    const effectiveRate = (key) => computed(() => workSetup.effective.value.rates[key] ?? 0)
    const casualLoadingRate = effectiveRate('casualLoadingRate')
    const shiftLoadingRate = effectiveRate('shiftLoadingRate')
    const saturdayOrdLoadingRate = effectiveRate('saturdayOrdLoadingRate')
    const timeHalfRate = effectiveRate('timeHalfRate')
    const doubleRate = effectiveRate('doubleRate')
    const sundayLoadingRate = effectiveRate('sundayLoadingRate')
    const rateStatus = computed(() => workSetup.effective.value.status)
    // 匯入薪資單時比對用：已確認的視為「來自薪資單」，其他視為預設
    const rateSources = computed(() =>
      Object.fromEntries(
        RATE_FIELDS.map(({ key }) => [
          key,
          workSetup.profile.value.confirmedRateKeys.includes(key) ? 'payslip' : 'default',
        ]),
      ),
    )
    // 加班 1.5／2 倍是完整時薪：未確認時先以基本時薪計，其他加給未確認就不計入
    const isOvertimeKey = (key) => key === 'timeHalfRate' || key === 'doubleRate'
    const hidesRate = (key) => rateStatus.value[key] === 'EXCLUDED' && !isOvertimeKey(key)
    const rateSourceLabel = (key) => {
      const status = rateStatus.value[key]
      if (status === 'EXCLUDED')
        return isOvertimeKey(key)
          ? t('payrollPage.rateNotConfirmedOvertime')
          : t('payrollPage.rateNotConfirmed')
      return (
        {
          CONFIRMED: t('payrollPage.rateConfirmed'),
          PROVISIONAL: t('payrollPage.rateProvisional'),
        }[status] ?? ''
      )
    }
    const currentRateValues = computed(() => ({
      baseRate: baseRate.value,
      casualLoadingRate: casualLoadingRate.value,
      shiftLoadingRate: shiftLoadingRate.value,
      saturdayOrdLoadingRate: saturdayOrdLoadingRate.value,
      sundayLoadingRate: sundayLoadingRate.value,
      timeHalfRate: timeHalfRate.value,
      doubleRate: doubleRate.value,
      ppeAllowance: ppeAllowance.value,
      withholdingTaxRate: withholdingTaxRate.value,
    }))

    const ratePreviewItems = computed(() => [
      {
        key: 'baseRate',
        label: t('payrollPage.rates.baseRate'),
        value: baseRate.value,
        unit: t('payrollPage.perHourLong'),
      },
      {
        key: 'casualLoadingRate',
        label: t('payrollPage.rates.casualLoadingRate'),
        value: casualLoadingRate.value,
        unit: t('payrollPage.perHourLong'),
      },
      {
        key: 'shiftLoadingRate',
        label: t('payrollPage.rates.shiftLoadingRate'),
        value: shiftLoadingRate.value,
        unit: t('payrollPage.perHourLong'),
      },
      {
        key: 'saturdayOrdLoadingRate',
        label: t('payrollPage.rates.saturdayOrdLoadingRate'),
        value: saturdayOrdLoadingRate.value,
        unit: t('payrollPage.perHourLong'),
      },
      {
        key: 'timeHalfRate',
        label: t('payrollPage.rates.timeHalfRate'),
        value: timeHalfRate.value,
        unit: t('payrollPage.perHourLong'),
      },
      {
        key: 'doubleRate',
        label: t('payrollPage.rates.doubleRate'),
        value: doubleRate.value,
        unit: t('payrollPage.perHourLong'),
      },
      {
        key: 'sundayLoadingRate',
        label: t('payrollPage.rates.sundayLoadingRate'),
        value: sundayLoadingRate.value,
        unit: t('payrollPage.perHourLong'),
      },
      {
        key: 'ppeAllowance',
        label: t('payrollPage.rates.ppeAllowance'),
        value: ppeAllowance.value,
        unit: t('payrollPage.perWeek'),
      },
    ])
    const hasCurrentExchangeRate = computed(
      () =>
        currentCurrency.value === 'AUD' ||
        Number.isFinite(exchangeRates.value[currentCurrency.value]),
    )

    // Smoko：全域規則來自工作設定；當天的次數可另外覆寫，不會改到全域設定
    const profileSmoko = computed(() => getSmokoInputs(workSetup.profile.value.smoko))
    const smokoMinutesPerBreak = computed(() => profileSmoko.value.deductMinutesPerBreak)
    const smokoCountOverride = ref(null)
    const effectiveSmokoCountOverride = computed(() =>
      smokoCountOverride.value !== null
        ? smokoCountOverride.value
        : profileSmoko.value.smokoCountOverride,
    )

    watch(currentCurrency, async (currency) => {
      saveDisplayCurrency(currency)
      if (currency !== 'AUD' && !hasDisplayRate(currency)) void fetchExchangeRates()
      if (!authToken.value) guestCurrency = currency
      if (!authToken.value || rateWritePaused) return
      try {
        await apiRequest('/dashboard-settings/display-currency', {
          method: 'PUT',
          body: { currency },
        })
      } catch (error) {
        showToast(error.message)
      }
    })
    watch([baseRate, ppeAllowance, withholdingTaxRate, confirmedLoadingRates], async () => {
      // 還沒完成薪資設定時不寫入，避免把 0 當成會員的費率
      if (
        !authToken.value ||
        rateWritePaused ||
        workSetup.profile.value.payStatus === PAY_STATUS.NOT_CONFIGURED
      )
        return
      try {
        await apiRequest('/salary-rates', {
          method: 'PUT',
          body: {
            ...confirmedLoadingRates.value,
            baseRate: baseRate.value,
            ppeAllowance: ppeAllowance.value,
            withholdingTaxRate: withholdingTaxRate.value,
          },
        })
      } catch (error) {
        showToast(error.message)
      }
    })

    // 3.0：訪客完成薪資設定後，費率存進這台裝置的本機草稿（重新整理後不需重設）
    // 也監看工作設定：費率可能比 payStatus 早一步寫入
    watch(
      [
        baseRate,
        ppeAllowance,
        withholdingTaxRate,
        confirmedLoadingRates,
        () => workSetup.profile.value,
      ],
      () => {
        if (authToken.value || rateWritePaused || switchingAccount) return
        if (workSetup.profile.value.payStatus === PAY_STATUS.NOT_CONFIGURED) return
        guestDraftStore.update({
          paySetup: {
            rates: {
              baseRate: baseRate.value,
              ppeAllowance: ppeAllowance.value,
              withholdingTaxRate: withholdingTaxRate.value,
              confirmedLoadingRates: { ...confirmedLoadingRates.value },
            },
            profile: guestDraftStore.draft.value?.paySetup?.profile ?? null,
          },
        })
      },
      { deep: true },
    )

    watch([workDate, startTime, endTime, shiftType], () => {
      smokoCountOverride.value = null
    })

    const displayedSmokoCount = computed(() => {
      if (smokoCountOverride.value !== null) return smokoCountOverride.value
      return workSummary.value?.smokoCount ?? 0
    })

    // --- 5. 新增：提早換裝 5 分鐘打卡開關 ---
    const enablePrepTime = ref(true) // 預設開啟

    // 換裝時間計薪：預覽與儲存都使用同一個實際計薪起點（見 src/domain/prepTime.js）
    const currentPrepMinutes = computed(() => (enablePrepTime.value ? PREP_MINUTES : 0))
    const effectiveShiftStart = computed(() => {
      if (shiftType.value === 'leave') return { workDate: workDate.value, startTime: '00:00' }
      return (
        applyPrepTime(workDate.value, startTime.value, currentPrepMinutes.value) ?? {
          workDate: workDate.value,
          startTime: startTime.value,
        }
      )
    })
    const effectiveWorkDate = computed(() => effectiveShiftStart.value.workDate)
    const effectiveStartTime = computed(() => effectiveShiftStart.value.startTime)

    // 原本的 effectiveEndTime 維持不變
    const effectiveEndTime = computed(() => (shiftType.value === 'leave' ? '00:00' : endTime.value))

    const { workSummary, isNightShift, payBreakdown } = useShiftCalculator({
      timeZone,
      workDate: effectiveWorkDate,
      startTime: effectiveStartTime,
      endTime: effectiveEndTime,
      smokoMinutesPerBreak,
      smokoCountOverride: effectiveSmokoCountOverride,
      baseRate,
      casualLoadingRate,
      shiftLoadingRate,
      saturdayOrdLoadingRate,
      timeHalfRate,
      doubleRate,
      sundayLoadingRate,
    })

    // 這天的試算用到哪些未確認的費率（畫面標示「含未確認費率，僅供參考」或「未含」）
    const todayRateFlags = computed(() => getRateFlags(payBreakdown.value, rateStatus.value))

    // 🐛 BUG 完美修復：當狀態為請假時，100% 寫死生成 0 元數據，斬草除根
    const buildWorkRecordFromInputs = ({
      id,
      workDate: inputWorkDate,
      startTime: inputStartTime,
      endTime: inputEndTime,
      smokoCountOverride: inputSmokoCountOverride = null,
      shiftType: inputShiftType = 'normal',
      isCleaningDay: inputIsCleaningDay = false,
      remark: inputRemark = '',
      designatedWork: inputDesignatedWork = false,
      prepMinutes: inputPrepMinutes = 0,
      // 沒有指定時沿用工作設定的 Smoko 規則（自動或固定次數、每次分鐘數、是否計薪）
      smokoMinutes: inputSmokoMinutes = smokoMinutesPerBreak.value,
      // 補登時使用者把某天改成「自動」：不套用工作設定的固定次數
      forceAutoSmoko = false,
      timeZone: zone = timeZone.value,
      secondStart = false,
      secondEnd = false,
    }) => {
      if (inputShiftType === 'leave') {
        const record = createWorkRecord({
          id,
          workDate: inputWorkDate,
          startTime: '00:00',
          endTime: '00:00',
          workSummary: {
            totalMinutes: 0,
            paidMinutes: 0,
            smokoCount: 0,
            crossesMidnight: false,
            smokoDeductMinutes: 0,
          },
          paidSegmentedMinutes: {
            weekdayPaidMinutes: 0,
            sundayPaidMinutes: 0,
            saturdayPaidMinutes: 0,
            holidayPaidMinutes: 0,
          },
          saturdayRuleBreakdown: { satOrdMinutes: 0, timeHalfMinutes: 0, doubleMinutes: 0 },
          payBreakdown: {
            basePay: 0,
            casualPay: 0,
            shiftPay: 0,
            holidayPenaltyPay: 0,
            satOrdPay: 0,
            timeHalfPay: 0,
            doublePay: 0,
            sunOrdPay: 0,
            grossPay: 0,
            holidayPenaltyRate: 0,
          },
        })
        record.shiftType = 'leave'
        record.isCleaningDay = false
        record.remark = inputRemark
        record.designatedWork = false
        record.prepMinutes = 0
        return record
      }

      // 薪資用套用換裝時間後的起點計算；紀錄仍保存使用者輸入的上班時間
      const paidStart = applyPrepTime(inputWorkDate, inputStartTime, inputPrepMinutes) ?? {
        workDate: inputWorkDate,
        startTime: inputStartTime,
      }
      const tempWorkDate = ref(paidStart.workDate)
      const tempStartTime = ref(paidStart.startTime)
      const tempEndTime = ref(inputEndTime)
      const tempSmokoCountOverride = ref(
        forceAutoSmoko ? null : (inputSmokoCountOverride ?? profileSmoko.value.smokoCountOverride),
      )
      const tempSmokoMinutes = ref(inputSmokoMinutes)

      const {
        workSummary: tempWorkSummary,
        paidSegmentedMinutes: tempPaidSegmentedMinutes,
        saturdayRuleBreakdown: tempSaturdayRuleBreakdown,
        payBreakdown: tempPayBreakdown,
      } = useShiftCalculator({
        timeZone: ref(zone),
        secondStart: ref(secondStart),
        secondEnd: ref(secondEnd),
        workDate: tempWorkDate,
        startTime: tempStartTime,
        endTime: tempEndTime,
        smokoMinutesPerBreak: tempSmokoMinutes,
        smokoCountOverride: tempSmokoCountOverride,
        baseRate,
        casualLoadingRate,
        shiftLoadingRate,
        saturdayOrdLoadingRate,
        timeHalfRate,
        doubleRate,
        sundayLoadingRate,
      })

      if (!tempWorkSummary.value || !tempPayBreakdown.value) return null

      const record = createWorkRecord({
        id,
        workDate: inputWorkDate,
        startTime: inputStartTime,
        endTime: inputEndTime,
        workSummary: tempWorkSummary.value,
        paidSegmentedMinutes: tempPaidSegmentedMinutes.value,
        saturdayRuleBreakdown: tempSaturdayRuleBreakdown.value,
        payBreakdown: tempPayBreakdown.value,
      })

      record.shiftType = inputShiftType
      record.isCleaningDay = inputIsCleaningDay
      record.remark = inputRemark
      record.designatedWork = inputDesignatedWork
      record.prepMinutes = paidStart.startTime === inputStartTime ? 0 : inputPrepMinutes
      // 記下這一班用到哪些未確認費率；之後費率變更不會改寫這筆紀錄的金額
      record.rateFlags = getRateFlags(tempPayBreakdown.value, rateStatus.value)
      return record
    }

    // --- 集簽：進度、首次設定、補登歷史班表 ---
    const visaProgress = computed(() =>
      getVisaJourneyProgress({
        settings: visaJourney.value,
        records: records.value,
        payslips: workSetup.payslips.value,
        profile: workSetup.profile.value,
        today: today.value,
      }),
    )

    async function saveVisaJourney(settings) {
      const saved = await visaJourneyRepository.save(settings)
      visaJourney.value = saved
      visaSetupOpen.value = false
      if (saved.goal === 'NONE') return showToast(t('payrollPage.visaNone'))
      showToast(t('payrollPage.visaStarted'))
      if (!saved.started || visaProgress.value?.hasHistory) return
      try {
        await showConfirmDialog({
          title: t('payrollPage.historyPromptTitle'),
          message: t('payrollPage.historyPromptMessage'),
          confirmButtonText: t('payrollPage.historyPromptConfirm'),
          cancelButtonText: t('payrollPage.later'),
        })
        openHistoryWizard()
      } catch {
        // 稍後再補登：首頁卡片會保留入口
      }
    }

    // 「⋯」選單：不常用或有風險的月份操作
    const monthMenuActions = computed(() => [
      { name: t('payrollPage.fillWeek'), run: () => fillCurrentWeek() },
      { name: t('payrollPage.addHistory'), run: () => openHistoryWizard() },
      {
        name: t('payrollPage.clearMonth'),
        color: '#ee0a24',
        disabled: displayedMonthRecords.value.length === 0,
        run: () => clearCurrentMonth(),
      },
    ])

    function openHistoryWizard() {
      // 補登要依使用者自己的班別與排班；還沒設定就先完成工作設定
      if (!workSetup.requireSetup({ type: 'HISTORY_IMPORT', label: t('payrollPage.historyLabel') }))
        return
      historyWizardOpen.value = true
    }

    /** 補登精靈用：依草稿用既有薪資計算建立一筆上班紀錄 */
    function buildHistoryWork(draft, id) {
      return buildWorkRecordFromInputs({
        id,
        workDate: draft.date,
        startTime: draft.startTime,
        endTime: draft.endTime,
        shiftType: 'normal',
        isCleaningDay: draft.isCleaningDay,
        remark: '',
        designatedWork: true,
        prepMinutes: currentPrepMinutes.value,
        smokoCountOverride: draft.smokoMode === 'MANUAL' ? draft.smokoCount : null,
        forceAutoSmoko: draft.smokoMode === 'AUTO',
      })
    }

    let historyIdCursor = 0
    function nextHistoryId() {
      historyIdCursor = Math.max(historyIdCursor + 1, nextRecordId(records.value))
      return historyIdCursor
    }

    async function saveHistoryRecords(newRecords) {
      const taken = new Set(records.value.map((record) => record.workDate))
      const additions = newRecords.filter((record) => !taken.has(record.workDate))
      records.value = ensureUniqueRecordIds([...records.value, ...additions])
      await nextTick()
      // 會員：等同步完成才回報成功，確保重新登入後資料還在
      if (authToken.value) {
        await workPersistence.flush()
        if (workPersistence.hasPendingChanges()) throw new Error(t('payrollPage.pendingNotSaved'))
      }
      loadSelectedDate()
      return additions.length
    }

    function viewVisaProgress() {
      historyWizardOpen.value = false
      reportSection.value = 'visa-progress'
      activeTab.value = 'stats'
    }

    // --- 請假（單日或批次） ---
    function applyLeave({ dates, leaveType, conflictMode }) {
      let cursor = nextRecordId(records.value)
      records.value = applyBatchLeave(records.value, dates, {
        leaveType,
        conflictMode,
        nextId: () => cursor++,
      })
      batchLeaveOpen.value = false
      loadSelectedDate()
      showToast(
        dates.length === 1
          ? t('payrollPage.leaveSetOne', { date: dates[0] })
          : t('payrollPage.leaveSetMany', { count: dates.length }),
      )
    }

    /** 批次請假時改成請假的工作日，可以恢復原本的時間 */
    function restoreReplacedWork() {
      const previous = selectedRecord.value?.replacedWork
      if (!previous) return
      const record = buildWorkRecordFromInputs({
        id: selectedRecord.value.id,
        workDate: workDate.value,
        startTime: previous.startTime,
        endTime: previous.endTime,
        shiftType: 'normal',
        isCleaningDay: previous.isCleaningDay,
        remark: selectedRecord.value.remark || '',
        designatedWork: previous.designatedWork === true,
        prepMinutes: currentPrepMinutes.value,
        smokoCountOverride: Number.isInteger(previous.smokoCount) ? previous.smokoCount : null,
      })
      if (!record) return showToast(t('payrollPage.restoreFailed'))
      if (selectedRecord.value.source) record.source = selectedRecord.value.source
      records.value = upsertRecordForDate(records.value, record)
      loadSelectedDate()
      showToast(t('payrollPage.restored', { start: previous.startTime, end: previous.endTime }))
    }

    const restoreSelectedDateShift = () => {
      const defaults = selectedPlannedShift.value
      if (!defaults) {
        shiftType.value = 'normal'
        startTime.value = ''
        endTime.value = ''
        openSelectedDateEditor()
        showToast(t('payrollPage.chooseTimes'))
        return
      }
      if (
        !workSetup.requireSetup({ type: 'ADD_SHIFT', label: t('payrollPage.addShiftLabel') }, 'pay')
      )
        return
      // 恢復出勤使用使用者自己的每週排班；休假紀錄不保存先前的工時。
      const record = buildWorkRecordFromInputs({
        id: selectedRecord.value?.id ?? nextRecordId(records.value),
        workDate: workDate.value,
        startTime: defaults.startTime,
        endTime: defaults.endTime,
        shiftType: 'normal',
        isCleaningDay: defaults.isCleaningDay,
        remark: selectedRecord.value?.remark || '',
        prepMinutes: currentPrepMinutes.value,
      })
      if (!record) return
      records.value = upsertRecordForDate(records.value, record)
      loadSelectedDate()
      showToast(t('payrollPage.defaultRestored', { date: workDate.value }))
    }

    const openSelectedDateEditor = () => {
      daySheetMode.value = 'edit'
      daySheetOpen.value = true
    }

    // --- 本週總結加總：只計算目前選取日期所在的週（週一至週日）---
    const weeklyPaySummary = computed(() =>
      getWeeklyPaySummary(records.value, workDate.value, {
        ppeAllowance: ppeAllowance.value,
        withholdingTaxRate: withholdingTaxRate.value,
      }),
    )
    const weeklyRangeLabel = computed(() => {
      const range = weeklyPaySummary.value.range
      if (!range) return ''
      const short = (date) => date.slice(5).replace('-', '/')
      return `${short(range.start)}–${short(range.end)}`
    })
    const weeklySubtotal = computed(() => centsToDollars(weeklyPaySummary.value.shiftCents))
    const weeklyPPE = computed(() => centsToDollars(weeklyPaySummary.value.ppeCents))
    const weeklyTotal = computed(() => centsToDollars(weeklyPaySummary.value.grossCents))
    const weeklyTaxEstimate = computed(() => centsToDollars(weeklyPaySummary.value.taxCents))
    const weeklyNetTotal = computed(() => centsToDollars(weeklyPaySummary.value.netCents))
    const weeklyTaxRateLabel = computed(() => `${roundTo(withholdingTaxRate.value * 100, 2)}%`)
    const convertedNetTotal = computed(() =>
      roundTo(weeklyNetTotal.value * currentExchangeRate.value, 2),
    )

    const isEditingRecord = computed(() => Boolean(selectedRecord.value))

    // ======= 備份控制中心與 Excel 生成引擎 =======
    const exportTodayJson = () => {
      if (!workSummary.value || !payBreakdown.value) return
      const todayRecord = buildWorkRecordFromInputs({
        workDate: workDate.value,
        startTime: startTime.value,
        endTime: endTime.value,
        smokoCountOverride: smokoCountOverride.value,
        shiftType: shiftType.value,
        isCleaningDay: isCleaningDay.value,
        remark: remark.value,
        designatedWork: selectedRecord.value?.designatedWork === true,
        prepMinutes: currentPrepMinutes.value,
      })
      if (!todayRecord) return
      const blob = new Blob([JSON.stringify(todayRecord, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${workDate.value}.json`
      link.click()
      URL.revokeObjectURL(url)
    }

    const exportWeeklyJson = () => {
      if (records.value.length === 0) return
      const blob = new Blob([JSON.stringify(records.value, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'weekly-records.json'
      link.click()
      URL.revokeObjectURL(url)
    }

    const exportWeeklyXlsx = async () => {
      if (!records.value.length) return
      const identity = authToken.value
      try {
        const { weeklyWorkbook } = await import('./services/weeklyWorkbook.js')
        const blob = await weeklyWorkbook(records.value, document.documentElement.lang)
        if (authToken.value !== identity) return
        const link = document.createElement('a')
        link.href = URL.createObjectURL(blob)
        link.download = 'weekly-summary.xlsx'
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 1000)
      } catch {
        showToast(t('common.retry'))
      }
    }
    // =============================================================

    const getDayOfWeek = (dateStr) => {
      const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
      const [y, m, d] = dateStr.split('-').map(Number)
      return days[new Date(y, m - 1, d).getDay()]
    }

    /** 儲存目前編輯中的這天；成功回傳 true */
    const addTodayRecordToList = () => {
      if (shiftType.value !== 'leave') {
        if (hasInvalidTimeInput.value) {
          showToast(t('payrollPage.timeFormat'))
          return false
        }
        if (!isValidTime(startTime.value) || !isValidTime(endTime.value)) {
          showToast(t('payrollPage.chooseTimesFirst'))
          return false
        }
        // 需要計算薪資的班表：先確認費率（休假紀錄不需要）
        if (
          !workSetup.requireSetup(
            { type: 'ADD_SHIFT', label: t('payrollPage.saveDayLabel') },
            'pay',
          )
        )
          return false
      }

      const todayRecord = buildWorkRecordFromInputs({
        id: selectedRecord.value?.id ?? nextRecordId(records.value),
        workDate: workDate.value,
        startTime: startTime.value,
        endTime: endTime.value,
        smokoCountOverride: smokoCountOverride.value,
        shiftType: shiftType.value,
        isCleaningDay: isCleaningDay.value,
        remark: remark.value,
        designatedWork: selectedRecord.value?.designatedWork === true,
        prepMinutes: currentPrepMinutes.value,
      })

      if (!todayRecord) {
        showToast(w('invalidShift'))
        return false
      }
      if (
        selectedRecord.value?.flatRateCents ||
        records.value.filter((row) => row.workDate === workDate.value).length > 1
      ) {
        showToast(w('useQuickShift'))
        return false
      }
      if (overlaps(todayRecord, records.value, timeZone.value)) {
        showToast(w('overlap'))
        return false
      }
      todayRecord.confirmed =
        confirmedWork(selectedRecord.value || {}) &&
        intervalFor(todayRecord, timeZone.value)?.end <= now.value
      const wasExisting = Boolean(selectedRecord.value)
      records.value = upsertRecordForDate(records.value, todayRecord)
      if (!authToken.value && !wasExisting && todayRecord.shiftType !== 'leave')
        signup.trigger('shift')
      markDayEditorClean()
      showToast(wasExisting ? t('payrollPage.updatedDay') : t('payrollPage.addedDay'))
      return true
    }

    // 日曆卡片上一鍵標記／取消清潔日：換成該班別的清潔日時間並直接儲存（主管前一天公布時用）
    const selectedDayIsCleaning = computed(() => selectedRecord.value?.isCleaningDay === true)
    const canToggleCleaning = computed(() =>
      selectedRecord.value
        ? selectedRecord.value.shiftType !== 'leave' && !selectedRecord.value.flatRateCents
        : Boolean(selectedPlannedShift.value),
    )
    const toggleSelectedDateCleaning = () => {
      loadSelectedDate()
      if (
        shiftType.value === 'leave' ||
        !isValidTime(startTime.value) ||
        !isValidTime(endTime.value)
      ) {
        showToast(t('payrollPage.noShiftForCleaning'))
        return
      }
      setCleaningDay(!isCleaningDay.value)
      addTodayRecordToList()
      const saved = selectedRecord.value
      if (!saved) return
      showToast(
        t(saved.isCleaningDay ? 'payrollPage.cleaningSet' : 'payrollPage.cleaningUnset', {
          start: saved.startTime,
          end: saved.endTime,
        }),
      )
    }

    const editRecord = async (record) => {
      if (record.workDate !== workDate.value && !(await confirmLeaveDayEditor())) return
      workDate.value = record.workDate
      loadSelectedDate()
      scheduleSections.value = []
      expandedRecordId.value = ''
      daySheetMode.value = 'edit'
      daySheetOpen.value = true
    }

    const cancelEditingRecord = () => {
      loadSelectedDate()
      showToast(t('payrollPage.reverted'))
    }

    const deleteRecord = (recordId) => {
      records.value = records.value.filter((record) => record.id !== recordId)
      if (expandedRecordId.value === recordId) expandedRecordId.value = ''
      loadSelectedDate()
    }

    const markDesignatedWorkDate = ({ date, marked }) => {
      records.value = records.value.map((record) =>
        record.workDate === date && record.shiftType !== 'leave' && record.paidMinutes > 0
          ? { ...record, designatedWork: marked }
          : record,
      )
    }

    return () =>
      props.entryView === 'verify' ? (
        <VerifyEmailPage onDone={finishVerification} />
      ) : unref(standalonePage) ? (
        <LegalPage page={props.entryView} />
      ) : !appReady.value ? (
        <div role="status" aria-live="polite" className="boot-splash">
          <img src="/waypoint.svg" width="64" height="64" alt="Expense Tracker" />
          {bootFailed.value ? (
            <>
              <p>{w(restoreUnavailable.value ? 'offline' : 'loadFailed')}</p>
              <button onClick={bootstrap} className="et-primary">
                {w('retry')}
              </button>
              {Boolean(authToken.value) && (
                <button onClick={handleSignOut} className="et-secondary">
                  {w('signOut')}
                </button>
              )}
            </>
          ) : (
            <>
              <Loading size="28" color="var(--et-primary)" />
              <span className={cx({ 'visually-hidden': !bootSlow.value })}>
                {w(bootSlow.value ? 'slow' : 'loading')}
              </span>
            </>
          )}
        </div>
      ) : (
        <div key={sessionKey.value} className="page">
          {Boolean(
            ['trips', 'expenses', 'shopping', 'ledger', 'stats', 'payroll'].includes(
              activeTab.value,
            ),
          ) && (
            <div className="et-subhead">
              <button onClick={() => navigate(tabbarActive.value)}>
                <Icon name="arrow-left" /> {w(tabbarActive.value)}
              </button>
            </div>
          )}
          <LifeHub
            hasVisa={visaJourney.value?.goal !== 'NONE'}
            hasPayslip={Boolean(unref(workSetup).latestPayslip.value)}
            ref={bind(hub)}
            key={userSeq.value}
            view={activeTab.value}
            source={lifeSource.value}
            rates={{
              ppeAllowance: ppeAllowance.value,
              withholdingTaxRate: withholdingTaxRate.value,
            }}
            baseRate={baseRate.value}
            setup={unref(setupState)}
            currency={dashboardCurrency.value}
            settings={memberSettings.value}
            nickname={accountNickname.value}
            pendingSync={pendingSync.value}
            ledgerFailed={ledgerFailed.value}
            ready={unref(ledger).loaded.value}
            buildShift={buildWorkRecordFromInputs}
            replaceRecords={replaceRecords}
            plannedShift={plannedShiftFor}
            onNavigate={navigate}
            onChanged={notifyLedgerChanged}
          />
          <AuthPanel
            show={authPanelOpen.value}
            onUpdateShow={(value) => {
              authPanelOpen.value = value
            }}
            initialMode={authPanelMode.value}
            guestNote={Boolean(unref(signup).handoff.value)}
            onSignedIn={handleSignedIn}
            onOpenPrivacy={() => {
              legal.value = 'privacy'
            }}
          />
          <Popup
            show={!!legal.value}
            onUpdateShow={() => {
              legal.value = ''
            }}
            teleport="body"
            position="bottom"
            className="et-popup"
          >
            {Boolean(legal.value) && (
              <LegalPage
                page={legal.value}
                modal
                onClose={() => {
                  legal.value = ''
                }}
              />
            )}
          </Popup>
          {Boolean(visaSetupOpen.value) && (
            <VisaJourneySetup
              show={visaSetupOpen.value}
              onUpdateShow={(value) => {
                visaSetupOpen.value = value
              }}
              settings={visaJourney.value}
              today={today.value}
              submit={saveVisaJourney}
            />
          )}
          {Boolean(historyWizardOpen.value) && (
            <HistoryImportWizard
              show={historyWizardOpen.value}
              onUpdateShow={(value) => {
                historyWizardOpen.value = value
              }}
              records={records.value}
              profile={unref(workSetup).profile.value}
              buildWork={buildHistoryWork}
              nextId={nextHistoryId}
              defaultStart={visaJourney.value?.workStart || ''}
              today={today.value}
              submit={saveHistoryRecords}
              onViewProgress={viewVisaProgress}
            />
          )}
          {activeTab.value === 'stats' && (
            <DashboardPage
              focusModule={reportSection.value}
              workRecords={records.value}
              active={true}
              payrollRates={{
                ppeAllowance: ppeAllowance.value,
                withholdingTaxRate: withholdingTaxRate.value,
              }}
              employerYtd={unref(workSetup).employerYtd.value}
              latestPayslip={unref(workSetup).latestPayslip.value}
              setup={unref(setupState)}
              taxSource={unref(workSetup).profile.value.taxRateSource}
              visaJourney={visaJourney.value}
              visaProgress={visaProgress.value}
              displayCurrency={dashboardCurrency.value}
              workplace={unref(workSetup).profile.value.workplace}
              onSaveWorkplace={saveWorkplace}
              onChangeCurrency={() => {
                showCurrencyPicker.value = true
              }}
              onVisaSetup={() => {
                visaSetupOpen.value = true
              }}
              onImportHistory={openHistoryWizard}
              onMarkWorkDate={markDesignatedWorkDate}
              onNavigate={(event) => {
                activeTab.value = event
              }}
              onOpenAccount={openAccount}
              onQuickAction={handleQuickAction}
              onAdjustShift={openDayEditorFromHome}
              onAddExpense={(date) => expenseTrackerRef.value?.openForm(undefined, { date })}
              onOpenExpense={(sourceId) => expenseTrackerRef.value?.openForm({ sourceId })}
              onOpenEntry={openHomeEntry}
              onSignup={openSignupFromInvite}
              onLogin={openLoginFromHome}
              onGuestCleared={clearGuestLocalData}
              onImportPayslip={() => {
                payslipImportOpen.value = true
              }}
              onWorkSetup={(event) => openWorkSetup(event)}
              onEnableApplePay={openApplePaySetup}
            />
          )}
          {Boolean(payslipImportOpen.value) && (
            <PayslipImport
              show={payslipImportOpen.value}
              onUpdateShow={(value) => {
                payslipImportOpen.value = value
              }}
              currentRates={currentRateValues.value}
              rateSources={rateSources.value}
              isMember={Boolean(authToken.value)}
              existingDeposits={payslipDeposits.value}
              existingPayslips={unref(workSetup).payslips.value}
              firstTime={!unref(workSetup).latestPayslip.value}
              onApply={applyPayslipImport}
              onManual={openManualRates}
            />
          )}
          <WorkSetupGate
            show={unref(workSetup).gate.value.show}
            onUpdateShow={(value) => {
              workSetup.gate.value.show = value
            }}
            needs={unref(workSetup).gate.value.needs}
            pendingLabel={unref(workSetup).pendingAction.value?.label ?? ''}
            onUploadPayslip={openPayslipFromSetup}
            onManual={() => openWorkSetup(1, { manual: true })}
            onSchedule={() => openWorkSetup(2)}
          />
          {Boolean(unref(workSetup).wizard.value.show) && (
            <WorkSetupWizard
              show={unref(workSetup).wizard.value.show}
              onUpdateShow={(value) => {
                workSetup.wizard.value.show = value
              }}
              step={unref(workSetup).wizard.value.step}
              manual={wizardManual.value}
              profile={unref(workSetup).profile.value}
              pay={{
                baseRate: baseRate.value,
                ppeAllowance: ppeAllowance.value,
                withholdingTaxRate: withholdingTaxRate.value,
                loadings: confirmedLoadingRates.value,
              }}
              latestPayslip={unref(workSetup).latestPayslip.value}
              pendingAction={unref(workSetup).pendingAction.value}
              previewWeek={previewSetupWeek}
              savePay={unref(workSetup).applyManualPay}
              saveSchedule={unref(workSetup).saveSchedule}
              onUploadPayslip={openPayslipFromSetup}
              onContinue={continuePendingAction}
            />
          )}
          {Boolean(fillPreviewOpen.value) && (
            <FillPreviewSheet
              show={fillPreviewOpen.value}
              onUpdateShow={(value) => {
                fillPreviewOpen.value = value
              }}
              preview={fillPreview.value}
              onConfirm={confirmFillPreview}
              onEditSetup={() => {
                fillPreviewOpen.value = false
                openWorkSetup(2)
              }}
            />
          )}
          {Boolean(authToken.value && accountSheetOpen.value) && (
            <AccountPage
              show={accountSheetOpen.value}
              onUpdateShow={(value) => {
                accountSheetOpen.value = value
              }}
              focusGoogle={guideGoogleLink.value}
              onSignOut={handleSignOut}
              onAccountDeleted={handleAccountDeleted}
              onOpenPrivacy={() => {
                legal.value = 'privacy'
              }}
              onProfileUpdated={(event) => {
                accountNickname.value = event.nickname || ''
              }}
            />
          )}
          {activeTab.value === 'payroll' && (
            <section className="payroll-page app-page">
              <div className="header app-page__header">
                <div className="header-main">
                  <h1>{t('payrollPage.title')}</h1>
                  <Button
                    size="small"
                    plain
                    type="primary"
                    onClick={() => {
                      showCurrencyPicker.value = true
                    }}
                    className="global-currency-btn"
                  >
                    {currencyFlag.value} {currentCurrency.value}
                  </Button>
                </div>
              </div>
              <SignupInvite onCreate={openSignupFromInvite} className="payroll-invite" />
              <div role="tablist" aria-label={t('payrollPage.viewsAria')} className="payroll-views">
                {each(PAYROLL_VIEWS, (view) => (
                  <button
                    key={view.id}
                    type="button"
                    role="tab"
                    aria-selected={payrollView.value === view.id}
                    onClick={() => switchPayrollView(view.id)}
                    className={cx({ 'is-active': payrollView.value === view.id })}
                  >
                    {t(`payrollPage.views.${view.id}`)}
                  </button>
                ))}
              </div>
              {Boolean(payrollView.value === 'settings' || !unref(setupState).ready) && (
                <section
                  aria-labelledby="work-setup-title"
                  className={cx('work-setup-card', {
                    'work-setup-card--todo': !unref(setupState).ready,
                  })}
                >
                  <div className="work-setup-card__head">
                    <span aria-hidden="true" className="work-setup-card__icon">
                      <Icon name={unref(setupState).ready ? 'passed' : 'setting-o'} />
                    </span>
                    <div>
                      <h2 id="work-setup-title">{t('payroll.workSetup')}</h2>
                      {!unref(setupState).ready ? (
                        <p>{t('payrollPage.setupIntro')}</p>
                      ) : (
                        <p>{t('payrollPage.setupDone')}</p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openWorkSetup(1)}
                    className="work-setup-card__row"
                  >
                    <span className="work-setup-card__label">{t('payroll.payRates')}</span>
                    <span className="work-setup-card__value">
                      {unref(setupState).payReady ? (
                        <>
                          {privateText(`$${baseRate.value.toFixed(2)}`)}
                          {t('payrollPage.perHour')} ·{' '}
                          {unref(workSetup).profile.value.payStatus === PAY_STATUS.PAYSLIP_CONFIRMED
                            ? t('work.payslipConfirmed')
                            : t('work.manualRates')}
                        </>
                      ) : (
                        <em>{t('work.notConfigured')}</em>
                      )}
                    </span>
                    <Icon name="arrow" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openWorkSetup(2)}
                    className="work-setup-card__row"
                  >
                    <span className="work-setup-card__label">{t('payroll.shiftsAndDays')}</span>
                    <span className="work-setup-card__value">
                      {unref(setupState).scheduleReady ? (
                        <>
                          {each(describeWeekPlan(unref(workSetup).profile.value), (line) => (
                            <span key={line} className="work-setup-card__line">
                              {line}
                            </span>
                          ))}
                        </>
                      ) : (
                        <em>{t('work.notConfigured')}</em>
                      )}
                    </span>
                    <Icon name="arrow" aria-hidden="true" />
                  </button>
                  {Boolean(unref(setupState).scheduleReady) && (
                    <button
                      type="button"
                      onClick={() => openWorkSetup(3)}
                      className="work-setup-card__row"
                    >
                      <span className="work-setup-card__label">Smoko</span>
                      <span className="work-setup-card__value">
                        {describeSmoko(unref(workSetup).profile.value.smoko)}
                      </span>
                      <Icon name="arrow" aria-hidden="true" />
                    </button>
                  )}
                  {!unref(setupState).ready && (
                    <Button
                      type="primary"
                      block
                      onClick={() => openWorkSetup()}
                      className="work-setup-card__cta"
                    >
                      {unref(setupState).payReady
                        ? t('payrollPage.setShifts')
                        : t('payrollPage.startSetup')}
                    </Button>
                  )}
                </section>
              )}
              {/* 工作設定完成後，班表段只留一行摘要；點了到「設定」段看完整內容 */}
              {Boolean(payrollView.value === 'schedule' && unref(setupState).ready) && (
                <button
                  type="button"
                  onClick={() => switchPayrollView('settings')}
                  className="work-setup-summary"
                >
                  <span className="work-setup-summary__text">
                    <strong>
                      {privateText(`A$${baseRate.value.toFixed(2)}`)}
                      {t('payrollPage.perHour')}
                    </strong>
                    {Boolean(setupShiftNames.value) && <span> · {setupShiftNames.value}</span>} ·{' '}
                    {t('payrollPage.configured')}
                  </span>
                  <Icon name="arrow" aria-hidden="true" />
                </button>
              )}
              <div
                className="section calendar-section"
                style={shown(payrollView.value === 'schedule')}
              >
                <div className="calendar-intro">
                  <p className="calendar-help">{t('payrollPage.calendarHelp')}</p>
                  <p className="calendar-net-legend">
                    <span>{t('payrollPage.dailyNetFormula')}</span>
                    <strong>
                      {t('common.currencyUnit', { currency: dashboardCurrency.value.code })}
                    </strong>
                  </p>
                </div>
                <div className="calendar-month-actions">
                  <span>{t('payrollPage.showingMonth', { month: visibleMonth.value })}</span>
                  <Button size="small" type="primary" icon="calendar-o" onClick={fillCurrentMonth}>
                    {t('payroll.monthFill')}
                  </Button>
                  <Button
                    size="small"
                    plain
                    type="warning"
                    onClick={() => {
                      batchLeaveOpen.value = true
                    }}
                  >
                    {t('payroll.leaveRange')}
                  </Button>
                  <Button
                    size="small"
                    plain
                    icon="ellipsis"
                    aria-label={t('payrollPage.moreActions')}
                    onClick={() => {
                      monthMenuOpen.value = true
                    }}
                  />
                </div>
                <div className="calendar-wrapper">
                  <Calendar
                    ref={bind(payrollCalendar)}
                    poppable={false}
                    showConfirm={false}
                    defaultDate={calendarDefaultDate.value}
                    minDate={calendarMinDate.value}
                    maxDate={calendarMaxDate.value}
                    formatter={holidayCalendarFormatter}
                    switchMode="year-month"
                    onSelect={onDateSelect}
                    onPanelChange={onCalendarPanelChange}
                  />
                </div>
                {/* 月曆下方的當日摘要：點日期只換摘要，不開彈窗；班表與收支各自進入單一編輯畫面 */}
                <section
                  aria-labelledby="day-inline-title"
                  data-testid="day-inline-summary"
                  className="day-inline"
                >
                  <header className="day-inline__head">
                    <h2 id="day-inline-title">
                      {workDate.value} <small>{getDayOfWeek(workDate.value)}</small>
                    </h2>
                    {Boolean(hasDailyNetActivity(selectedDailyNet.value)) && (
                      <strong
                        className={cx(
                          'calendar-day-actions__pay',
                          `day-net--${selectedDailyNet.value.netCents > 0 ? 'positive' : selectedDailyNet.value.netCents < 0 ? 'negative' : 'zero'}`,
                        )}
                      >
                        <small>{t('payrollPage.estimatedNet')}</small>{' '}
                        {signedCalendarMoney(selectedDailyNet.value.netCents)}
                      </strong>
                    )}
                  </header>
                  <div className="day-inline__row">
                    <span className="day-inline__label">{t('calendar.shiftRow')}</span>
                    <div className="day-inline__value">
                      {selectedRecord.value?.shiftType === 'leave' ? (
                        <p>
                          {t('payrollPage.leaveUnpaid', {
                            label: leaveTypeLabel(
                              selectedRecord.value.leaveType,
                              getLeaveLabel(selectedRecord.value),
                            ),
                          })}
                        </p>
                      ) : selectedRecord.value ? (
                        <p>
                          {t('payrollPage.rostered', {
                            start: selectedRecord.value.startTime,
                            end: selectedRecord.value.endTime,
                          })}
                        </p>
                      ) : (
                        <p>{t('payrollPage.notRostered')}</p>
                      )}
                      {each(selectedNotices.value, (notice) => (
                        <button
                          key={notice.id}
                          type="button"
                          onClick={() => openFromDaySheet(openBlackoutEditor)}
                          className="calendar-day-actions__blackout"
                        >
                          {t('payrollPage.blackoutNotice')}
                          {notice.title ? `：${notice.title}` : ''}{' '}
                          <span>{t('payrollPage.view')}</span>
                        </button>
                      ))}
                      {selectedRecord.value?.source === 'HISTORICAL_USER_CONFIRMED' && (
                        <p className="calendar-day-actions__source">{t('payrollPage.userAdded')}</p>
                      )}
                    </div>
                    <div className="day-inline__actions">
                      <Button
                        size="small"
                        type="primary"
                        plain
                        data-testid="day-edit-shift"
                        onClick={startDayEdit}
                      >
                        {selectedRecord.value ? t('calendar.editShift') : t('calendar.addShift')}
                      </Button>
                      <button
                        type="button"
                        aria-expanded={dayMoreOpen.value}
                        aria-controls="day-inline-more"
                        onClick={() => {
                          dayMoreOpen.value = !dayMoreOpen.value
                        }}
                        className="day-inline__toggle day-inline__toggle-more"
                      >
                        {t('calendar.more')}{' '}
                        <Icon
                          name={dayMoreOpen.value ? 'arrow-up' : 'arrow-down'}
                          aria-hidden="true"
                        />
                      </button>
                    </div>
                  </div>
                  {Boolean(dayMoreOpen.value) && (
                    <div id="day-inline-more" className="day-inline__more">
                      <div className="calendar-day-actions__buttons">
                        {selectedRecord.value?.shiftType === 'leave' ? (
                          <Button block plain type="primary" onClick={restoreSelectedDateShift}>
                            {selectedDateHasDefaultShift.value
                              ? t('payrollPage.restoreShift', {
                                  name: shiftNameLabel(selectedPlannedShift.value.name),
                                })
                              : t('payrollPage.setWorkTime')}
                          </Button>
                        ) : (
                          <Button
                            block
                            plain
                            type="danger"
                            onClick={() => openFromDaySheet(() => (batchLeaveOpen.value = true))}
                          >
                            {t('payrollPage.leaveEllipsis')}
                          </Button>
                        )}
                        {Boolean(selectedRecord.value?.replacedWork) && (
                          <Button block plain type="primary" onClick={restoreReplacedWork}>
                            {t('payrollPage.restoreOriginal', {
                              start: selectedRecord.value.replacedWork.startTime,
                              end: selectedRecord.value.replacedWork.endTime,
                            })}
                          </Button>
                        )}
                        {Boolean(canToggleCleaning.value) && (
                          <Button block plain type="success" onClick={toggleSelectedDateCleaning}>
                            {selectedDayIsCleaning.value
                              ? t('payrollPage.unsetCleaning')
                              : t('payrollPage.setCleaning')}
                          </Button>
                        )}
                        <Button
                          block
                          plain
                          type="warning"
                          onClick={() => openFromDaySheet(openBlackoutEditor)}
                          className="calendar-day-actions__blackout-button"
                        >
                          {selectedNotices.value.length
                            ? t('payrollPage.viewBlackout')
                            : t('payrollPage.addBlackout')}
                        </Button>
                      </div>
                      {selectedRecord.value?.shiftType === 'leave' && (
                        <p className="calendar-day-actions__hint">
                          {selectedDateHasDefaultShift.value
                            ? t('payrollPage.restoreHint', {
                                start: selectedPlannedShift.value.startTime,
                                end: selectedPlannedShift.value.endTime,
                              })
                            : t('payrollPage.setTimesHint')}
                        </p>
                      )}
                      <p className="calendar-day-actions__hint">{t('payrollPage.reminderOnly')}</p>
                    </div>
                  )}
                  <div className="day-inline__row">
                    <span className="day-inline__label">{t('calendar.moneyRow')}</span>
                    <div className="day-inline__value">
                      {dayMoneyPreview.value.items.length ? (
                        <ul className="day-inline__preview">
                          {each(dayMoneyPreview.value.items, (item) => (
                            <li key={item.key}>
                              <span>
                                {item.title ||
                                  (item.kind === 'income'
                                    ? incomeCategoryLabel(item.category)
                                    : t('payrollPage.kindExpense'))}
                              </span>
                              <strong
                                className={cx(item.signedCents < 0 ? 'is-expense' : 'is-income')}
                              >
                                {signedCalendarMoney(item.signedCents)}
                              </strong>
                            </li>
                          ))}
                        </ul>
                      ) : !hasDailyNetActivity(selectedDailyNet.value) ? (
                        <p className="day-inline__empty">{t('calendar.noMoneyToday')}</p>
                      ) : (
                        <p className="day-inline__empty">{t('calendar.onlyWorkEstimate')}</p>
                      )}
                    </div>
                    <div className="day-inline__actions">
                      <Button
                        size="small"
                        type="primary"
                        plain
                        icon="plus"
                        onClick={() => addOnDay('expense')}
                      >
                        {t('calendar.addExpenseShort')}
                      </Button>
                      {Boolean(hasDailyNetActivity(selectedDailyNet.value)) && (
                        <button
                          type="button"
                          aria-expanded={dayMoneyOpen.value}
                          aria-controls="day-inline-money"
                          onClick={() => {
                            dayMoneyOpen.value = !dayMoneyOpen.value
                          }}
                          className="day-inline__toggle"
                        >
                          {dayMoneyOpen.value
                            ? t('calendar.hideDayMoney')
                            : t('calendar.viewDayMoney')}
                          {Boolean(!dayMoneyOpen.value && dayMoneyPreview.value.moreCount) && (
                            <>(+{dayMoneyPreview.value.moreCount})</>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                  {Boolean(dayMoneyOpen.value) && (
                    <div id="day-inline-money">
                      <section aria-labelledby="day-money-title" className="day-money">
                        <h2 id="day-money-title">
                          {t('payrollPage.dayMoney')}{' '}
                          <small>
                            {t('payrollPage.estimateUnit', {
                              currency: dashboardCurrency.value.code,
                            })}
                          </small>
                        </h2>
                        {!hasDailyNetActivity(selectedDailyNet.value) ? (
                          <p className="day-money__empty">{t('payrollPage.noDayMoney')}</p>
                        ) : (
                          <>
                            <dl className="day-money__summary">
                              <div>
                                <dt>{t('payrollPage.workIncomeGross')}</dt>
                                <dd>{calendarMoney(selectedDailyNet.value.workCents)}</dd>
                              </div>
                              <div>
                                <dt>{t('calendar.tripReceivable')}</dt>
                                <dd>{calendarMoney(selectedDailyNet.value.fareCents)}</dd>
                              </div>
                              <div>
                                <dt>{t('calendar.expenses')}</dt>
                                <dd>{signedCalendarMoney(-selectedDailyNet.value.expenseCents)}</dd>
                              </div>
                              {selectedDailyNet.value.incomeCents > 0 && (
                                <div>
                                  <dt>{t('calendar.otherIncome')}</dt>
                                  <dd>{signedCalendarMoney(selectedDailyNet.value.incomeCents)}</dd>
                                </div>
                              )}
                              {selectedDailyNet.value.investmentLossCents > 0 && (
                                <div>
                                  <dt>{t('payrollPage.investmentLoss')}</dt>
                                  <dd>
                                    {signedCalendarMoney(
                                      -selectedDailyNet.value.investmentLossCents,
                                    )}
                                  </dd>
                                </div>
                              )}
                              {selectedDailyNet.value.investmentGainCents > 0 && (
                                <div>
                                  <dt>{t('calendar.investmentGain')}</dt>
                                  <dd>
                                    {signedCalendarMoney(
                                      selectedDailyNet.value.investmentGainCents,
                                    )}
                                  </dd>
                                </div>
                              )}
                              <div
                                className={cx(
                                  'day-money__net',
                                  `day-net--${selectedDailyNet.value.netCents > 0 ? 'positive' : selectedDailyNet.value.netCents < 0 ? 'negative' : 'zero'}`,
                                )}
                              >
                                <dt>{t('payrollPage.estimatedNet')}</dt>
                                <dd>{signedCalendarMoney(selectedDailyNet.value.netCents)}</dd>
                              </div>
                            </dl>
                            <ul className="day-money__items">
                              {each(selectedDailyNet.value.workItems, (item) => (
                                <li key={`work-${item.id}`}>
                                  <button type="button" onClick={scrollToWorkInput}>
                                    <span className="day-money__kind day-money__kind--work">
                                      {t('payrollPage.kindWork')}
                                    </span>
                                    <span className="day-money__label">
                                      {t('payrollPage.rosterEstimate', {
                                        start: item.startTime,
                                        end: item.endTime,
                                      })}
                                    </span>
                                    <strong className="is-income">
                                      +{calendarMoney(item.grossCents)}
                                    </strong>
                                  </button>
                                </li>
                              ))}
                              {each(selectedDailyNet.value.fareItems, (item, index) => (
                                <li key={`fare-${item.tripId}-${item.passengerId}-${index}`}>
                                  <button type="button" onClick={() => openDayTrip(item.tripId)}>
                                    <span className="day-money__kind day-money__kind--fare">
                                      {t('payrollPage.kindFare')}
                                    </span>
                                    <span className="day-money__label">
                                      {item.passengerName || t('payrollPage.passenger')}{' '}
                                      <small>
                                        {item.receivedCents >= item.amountCents
                                          ? t('payrollPage.fullyReceived')
                                          : item.receivedCents > 0
                                            ? t('payrollPage.partlyReceived', {
                                                amount: calendarMoney(item.receivedCents),
                                              })
                                            : t('payrollPage.toCollect')}
                                      </small>
                                    </span>
                                    <strong className="is-income">
                                      +{calendarMoney(item.amountCents)}
                                    </strong>
                                  </button>
                                </li>
                              ))}
                              {each(selectedDailyNet.value.expenseItems, (item) => (
                                <li key={`expense-${item.occurrenceId}`}>
                                  <button
                                    type="button"
                                    onClick={() => openDayExpense(item.sourceId)}
                                  >
                                    <span className="day-money__kind day-money__kind--expense">
                                      {t('payrollPage.kindExpense')}
                                    </span>
                                    <span className="day-money__label">
                                      {item.title}{' '}
                                      <small>
                                        {item.status === 'PAID'
                                          ? t('payrollPage.paid')
                                          : t('payrollPage.toPay')}
                                      </small>
                                    </span>
                                    <strong className="is-expense">
                                      −{calendarMoney(item.amountCents)}
                                    </strong>
                                  </button>
                                </li>
                              ))}
                              {each(selectedDailyNet.value.investmentLossItems, (item) => (
                                <li key={`loss-${item.occurrenceId}`}>
                                  <button
                                    type="button"
                                    onClick={() => openDayExpense(item.sourceId)}
                                  >
                                    <span className="day-money__kind day-money__kind--loss">
                                      {t('payrollPage.investmentLoss')}
                                    </span>
                                    <span className="day-money__label">{item.title}</span>
                                    <strong className="is-expense">
                                      −{calendarMoney(item.amountCents)}
                                    </strong>
                                  </button>
                                </li>
                              ))}
                              {each(selectedDailyNet.value.incomeItems, (item) => (
                                <li key={`income-${item.entryId}`}>
                                  <button type="button" onClick={() => openDayEntry(item.entryId)}>
                                    <span className="day-money__kind day-money__kind--fare">
                                      {t('calendar.kindIncome')}
                                    </span>
                                    <span className="day-money__label">
                                      {item.title || incomeCategoryLabel(item.category)}{' '}
                                      <small>
                                        {item.status === 'PAID'
                                          ? t('finances.statusSettled')
                                          : t('finances.statusPlanned')}
                                      </small>
                                    </span>
                                    <strong className="is-income">
                                      +{calendarMoney(item.amountCents)}
                                    </strong>
                                  </button>
                                </li>
                              ))}
                              {each(selectedDailyNet.value.investmentGainItems, (item) => (
                                <li key={`gain-${item.entryId}`}>
                                  <button type="button" onClick={() => openDayEntry(item.entryId)}>
                                    <span className="day-money__kind day-money__kind--fare">
                                      {t('calendar.investmentGain')}
                                    </span>
                                    <span className="day-money__label">{item.title}</span>
                                    <strong className="is-income">
                                      +{calendarMoney(item.amountCents)}
                                    </strong>
                                  </button>
                                </li>
                              ))}
                            </ul>
                            {Boolean(selectedDailyNet.value.unconvertedItems.length) && (
                              <p className="day-money__note">
                                {t('calendar.unconverted', {
                                  count: selectedDailyNet.value.unconvertedItems.length,
                                })}
                              </p>
                            )}
                            <p className="day-money__note">{t('payrollPage.dayMoneyNote')}</p>
                          </>
                        )}
                        {Boolean(selectedDailyNet.value?.salaryDeposits.length) && (
                          <p className="day-money__deposit">
                            {t('payrollPage.salaryDepositNote', {
                              amount: calendarMoney(
                                selectedDailyNet.value.salaryDeposits.reduce(
                                  (sum, deposit) => sum + deposit.amountCents,
                                  0,
                                ),
                              ),
                            })}
                          </p>
                        )}
                      </section>
                    </div>
                  )}
                  <div className="day-inline__secondary">
                    <button type="button" onClick={() => addOnDay('income')}>
                      <Icon name="gold-coin-o" aria-hidden="true" />
                      {t('dashboard.addIncome')}
                    </button>
                    <button type="button" onClick={() => addOnDay('trip')}>
                      <Icon name="logistics" aria-hidden="true" />
                      {t('dashboard.addTrip')}
                    </button>
                  </div>
                  <button
                    type="button"
                    aria-expanded={dayLifeOpen.value}
                    aria-controls="day-inline-life"
                    onClick={toggleDayLife}
                    className="day-inline__toggle day-inline__life"
                  >
                    {t('calendar.dailyLife')}{' '}
                    <Icon name={dayLifeOpen.value ? 'arrow-up' : 'arrow-down'} aria-hidden="true" />
                  </button>
                  {Boolean(dayLifeMounted.value) && (
                    <div id="day-inline-life" style={shown(dayLifeOpen.value)}>
                      <DayLifeCard
                        ref={bind(dayLifeCard)}
                        key={workDate.value}
                        date={workDate.value}
                      />
                    </div>
                  )}
                </section>
              </div>
              <BlackoutNoticeSheet
                show={showBlackoutEditor.value}
                onUpdateShow={(value) => {
                  showBlackoutEditor.value = value
                }}
                notices={selectedNotices.value}
                date={workDate.value}
                save={saveBlackoutNotice}
                remove={removeBlackoutNotice}
              />
              <BatchLeaveSheet
                show={batchLeaveOpen.value}
                onUpdateShow={(value) => {
                  batchLeaveOpen.value = value
                }}
                records={records.value}
                defaultDate={workDate.value}
                onApply={applyLeave}
              />
              <ActionSheet
                show={monthMenuOpen.value}
                onUpdateShow={(value) => {
                  monthMenuOpen.value = value
                }}
                actions={monthMenuActions.value}
                cancelText={t('common.cancel')}
                closeOnClickAction
                onSelect={(action) => action.run()}
              />
              {/* 當天面板：點日曆上的日期就從底部滑出，班別、時間、請假、預估都在這裡完成 */}
              <Popup
                show={daySheetOpen.value}
                onUpdateShow={(value) => {
                  daySheetOpen.value = value
                }}
                position="bottom"
                round
                safeAreaInsetBottom
                teleport="body"
                beforeClose={beforeDaySheetClose}
                className="payroll-day-sheet"
              >
                <div className="pday__body">
                  <div className="pday__edit-head">
                    <div>
                      <strong>
                        {workDate.value} <small>{getDayOfWeek(workDate.value)}</small>
                      </strong>
                      {selectedRecord.value?.shiftType === 'leave' ? (
                        <p>
                          {t('payrollPage.leaveUnpaid', {
                            label: leaveTypeLabel(
                              selectedRecord.value.leaveType,
                              getLeaveLabel(selectedRecord.value),
                            ),
                          })}
                        </p>
                      ) : selectedRecord.value ? (
                        <p>
                          {t('payrollPage.rostered', {
                            start: selectedRecord.value.startTime,
                            end: selectedRecord.value.endTime,
                          })}
                        </p>
                      ) : (
                        <p>{t('payrollPage.notRostered')}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label={t('common.close')}
                      onClick={closeDaySheet}
                      className="pday__close"
                    >
                      <Icon name="cross" />
                    </button>
                  </div>
                  <div
                    ref={bind(workInputSection)}
                    className="section"
                    style={shown(daySheetMode.value === 'edit')}
                  >
                    <h2>{t('payroll.editHours')}</h2>
                    <CellGroup inset style={{ marginBottom: '12px' }}>
                      <div style={{ padding: '14px 16px' }}>
                        <div
                          style={{
                            fontSize: '14px',
                            color: '#646566',
                            marginBottom: '12px',
                            fontWeight: 'bold',
                          }}
                        >
                          {t('payrollPage.attendanceStatus')}
                        </div>
                        <RadioGroup
                          modelValue={shiftType.value}
                          onUpdateModelValue={(value) => {
                            shiftType.value = value
                          }}
                          direction="horizontal"
                        >
                          {(group) => (
                            <>
                              <Radio group={group} name="normal">
                                {t('payroll.normal')}
                              </Radio>
                              <Radio group={group} name="leave">
                                {t('payroll.leave')}
                              </Radio>
                            </>
                          )}
                        </RadioGroup>
                      </div>
                    </CellGroup>
                    <CellGroup inset>
                      {Boolean(selectedHolidayLabel.value) && (
                        <Cell
                          title={t('payrollPage.holidayCell')}
                          value={selectedHolidayLabel.value}
                          valueClass="holiday-text"
                        />
                      )}
                      {Boolean(!selectedRecord.value && selectedPlannedShift.value) && (
                        <Cell
                          title={t('payrollPage.byYourRoster')}
                          value={`${selectedPlannedShift.value.name} ${selectedPlannedShift.value.startTime}–${selectedPlannedShift.value.endTime}`}
                        />
                      )}
                      {/* 找到這個區塊，在 endTime 下方加入開關 */}
                      {shiftType.value !== 'leave' ? (
                        <>
                          {Boolean(dayShiftTemplates.value.length) && (
                            <div className="day-shift">
                              <span className="day-shift__label">
                                {t('payrollPage.shiftLabel')}
                              </span>
                              <div
                                role="group"
                                aria-label={t('payrollPage.applyShiftAria')}
                                className="day-shift__chips"
                              >
                                {each(dayShiftTemplates.value, (template) => (
                                  <button
                                    key={template.id}
                                    type="button"
                                    onClick={() => applyShiftTemplate(template)}
                                    className={cx('day-shift__chip', {
                                      'is-selected':
                                        selectedShiftTemplate.value?.id === template.id,
                                    })}
                                  >
                                    {shiftNameLabel(template.name, template.preset)}{' '}
                                    <small>
                                      {getTemplateTimes(template, isCleaningDay.value).startTime}
                                    </small>
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                          <Cell
                            center
                            title={t('payrollPage.cleaningDay')}
                            label={
                              isCleaningDay.value
                                ? t('payrollPage.cleaningOn')
                                : t('payrollPage.cleaningOff')
                            }
                            slots={{
                              'right-icon': () => (
                                <Switch
                                  modelValue={isCleaningDay.value}
                                  size="20px"
                                  onUpdateModelValue={setCleaningDay}
                                />
                              ),
                            }}
                          />
                          <TimeTextField
                            key={`start-${timeFieldKey.value}`}
                            modelValue={startTime.value}
                            onUpdateModelValue={(value) => {
                              startTime.value = value
                            }}
                            label={t('payroll.plannedStart')}
                            onUpdateInvalid={(event) => {
                              timeInputInvalid.value.start = event
                            }}
                            onOpenPicker={() => {
                              showStartTimePicker.value = true
                            }}
                          />
                          {Boolean(startTime.value) && (
                            <div
                              role="group"
                              aria-label={t('payrollPage.startNudgeAria')}
                              className="time-nudge"
                            >
                              {each(TIME_NUDGES, (step) => (
                                <button
                                  key={step}
                                  type="button"
                                  onClick={() => nudgeTime('start', step)}
                                >
                                  {step > 0
                                    ? t('payrollPage.plusMinutes', { minutes: step })
                                    : t('payrollPage.minusMinutes', { minutes: -step })}
                                </button>
                              ))}
                            </div>
                          )}
                          {Boolean(showStartTimePicker.value) && (
                            <TimePicker
                              title={t('payroll.plannedStart')}
                              modelValue={(startTime.value || '06:00').split(':')}
                              filter={startPickerFilter.value}
                              onConfirm={onStartTimeConfirm}
                              onCancel={() => {
                                showStartTimePicker.value = false
                              }}
                              className="inline-time-picker"
                            />
                          )}
                          <TimeTextField
                            key={`end-${timeFieldKey.value}`}
                            modelValue={endTime.value}
                            onUpdateModelValue={(value) => {
                              endTime.value = value
                            }}
                            label={t('payroll.plannedEnd')}
                            onUpdateInvalid={(event) => {
                              timeInputInvalid.value.end = event
                            }}
                            onOpenPicker={() => {
                              showEndTimePicker.value = true
                            }}
                          />
                          {Boolean(endTime.value) && (
                            <div
                              role="group"
                              aria-label={t('payrollPage.endNudgeAria')}
                              className="time-nudge"
                            >
                              {each(TIME_NUDGES, (step) => (
                                <button
                                  key={step}
                                  type="button"
                                  onClick={() => nudgeTime('end', step)}
                                >
                                  {step > 0
                                    ? t('payrollPage.plusMinutes', { minutes: step })
                                    : t('payrollPage.minusMinutes', { minutes: -step })}
                                </button>
                              ))}
                            </div>
                          )}
                          {Boolean(showEndTimePicker.value) && (
                            <TimePicker
                              title={t('payroll.plannedEnd')}
                              modelValue={(endTime.value || '15:00').split(':')}
                              filter={endPickerFilter.value}
                              onConfirm={onEndTimeConfirm}
                              onCancel={() => {
                                showEndTimePicker.value = false
                              }}
                              className="inline-time-picker"
                            />
                          )}
                          {/* 這裡放入新的換裝時間開關 */}
                          <Cell
                            center
                            title={t('payrollPage.prepTime')}
                            slots={{
                              'right-icon': () => (
                                <Switch
                                  modelValue={enablePrepTime.value}
                                  onUpdateModelValue={(value) => {
                                    enablePrepTime.value = value
                                  }}
                                  size="20px"
                                />
                              ),
                            }}
                          />
                          <Cell
                            center
                            title={t('payrollPage.smokoToday')}
                            label={
                              smokoCountOverride.value === null
                                ? t('payrollPage.smokoFromSetup')
                                : t('payrollPage.smokoOverride')
                            }
                            slots={{
                              'right-icon': () => (
                                <Stepper
                                  modelValue={displayedSmokoCount.value}
                                  min={0}
                                  max={3}
                                  integer
                                  theme="round"
                                  buttonSize="28px"
                                  disableInput
                                  onChange={(val) => {
                                    if (Number(val) !== displayedSmokoCount.value)
                                      smokoCountOverride.value = Number(val)
                                  }}
                                />
                              ),
                            }}
                          />
                        </>
                      ) : (
                        <Cell
                          slots={{
                            title: () => (
                              <div
                                style={{
                                  color: '#ee0a24',
                                  textAlign: 'center',
                                  fontSize: '14px',
                                  padding: '10px 0',
                                  fontWeight: 'bold',
                                }}
                              >
                                {t('payrollPage.leaveNoPay')}
                              </div>
                            ),
                          }}
                        />
                      )}
                      <Field
                        modelValue={remark.value}
                        onUpdateModelValue={(value) => {
                          remark.value = value
                        }}
                        label={t('payrollPage.remarkLabel')}
                        placeholder={t('payrollPage.remarkPlaceholder')}
                        inputAlign="right"
                        clearable
                      />
                    </CellGroup>
                  </div>
                  {daySheetMode.value === 'edit' &&
                  shiftType.value !== 'leave' &&
                  !unref(setupState).payReady ? (
                    <div className="section">
                      <h2>{t('payrollPage.dayPayEstimate')}</h2>
                      <div className="section-card setup-needed">
                        <Icon name="balance-o" aria-hidden="true" />
                        <div>
                          <strong>{t('payrollPage.noRatesTitle')}</strong>
                          <p>{t('payrollPage.noRatesText')}</p>
                        </div>
                        <Button size="small" type="primary" onClick={openSetupFromDayEditor}>
                          {t('payrollPage.setUp')}
                        </Button>
                      </div>
                    </div>
                  ) : daySheetMode.value === 'edit' &&
                    workSummary.value &&
                    shiftType.value !== 'leave' ? (
                    <div className="section">
                      <h2>
                        {t('payrollPage.dayPayEstimate')} ({currentCurrency.value})
                      </h2>
                      {Boolean(todayRateFlags.value.provisional.length) && (
                        <p className="rate-flag">
                          <Icon name="info-o" aria-hidden="true" />
                          {t('payrollPage.provisionalNote', {
                            items: joinList(rateFlagLabels(todayRateFlags.value.provisional)),
                          })}
                        </p>
                      )}
                      {Boolean(todayRateFlags.value.excluded.length) && (
                        <p className="rate-flag rate-flag--warn">
                          <Icon name="warning-o" aria-hidden="true" />
                          {t('payrollPage.excludedNote', {
                            items: joinList(rateFlagLabels(todayRateFlags.value.excluded)),
                          })}
                        </p>
                      )}
                      <CellGroup inset style={{ marginBottom: '12px' }}>
                        <Cell
                          title={t('payrollPage.paidHours')}
                          value={t('payrollPage.hoursValue', {
                            hours: formatHours(workSummary.value.paidMinutes),
                          })}
                          valueClass="highlight-blue"
                        />
                        <Cell
                          title={t('payrollPage.nightCheck')}
                          value={
                            isNightShift.value
                              ? t('payrollPage.applies')
                              : t('payrollPage.notApplies')
                          }
                        />
                        <Cell
                          title={t('payrollPage.smokoCount')}
                          value={
                            t('payrollPage.timesValue', { count: workSummary.value.smokoCount }) +
                            (unref(workSetup).profile.value.smoko.paid
                              ? t('payrollPage.paidAsUsual')
                              : '')
                          }
                        />
                      </CellGroup>
                      <CellGroup inset>
                        <Cell
                          title={t('payrollPage.dayGross')}
                          value={`${currencySymbol.value}${formatDisplayMoney(payBreakdown.value.grossPay * currentExchangeRate.value)}`}
                          className="gross-cell"
                        />
                      </CellGroup>
                      <Collapse
                        modelValue={payBreakdownOpen.value}
                        onUpdateModelValue={(value) => {
                          payBreakdownOpen.value = value
                        }}
                        className="advanced-collapse"
                      >
                        {(group) => (
                          <>
                            <CollapseItem
                              group={group}
                              name="breakdown"
                              title={t('payrollPage.viewLoadings')}
                            >
                              <CellGroup border={false}>
                                <Cell
                                  title={t('payrollPage.basePay')}
                                  value={`${currencySymbol.value}${formatDisplayMoney(payBreakdown.value.basePay * currentExchangeRate.value)}`}
                                />
                                <Cell
                                  title="CASUAL LOADING 25%"
                                  value={`${currencySymbol.value}${formatDisplayMoney(payBreakdown.value.casualPay * currentExchangeRate.value)}`}
                                />
                                {payBreakdown.value.shiftPay > 0 && (
                                  <Cell
                                    title={t('payrollPage.shiftNight')}
                                    value={`${currencySymbol.value}${formatDisplayMoney(payBreakdown.value.shiftPay * currentExchangeRate.value)}`}
                                  />
                                )}
                                {payBreakdown.value.holidayPenaltyPay > 0 && (
                                  <Cell
                                    title="P/HOL 150%"
                                    value={`${currencySymbol.value}${formatDisplayMoney(payBreakdown.value.holidayPenaltyPay * currentExchangeRate.value)}`}
                                  />
                                )}
                                <Cell
                                  title="SAT ORD 50%"
                                  value={`${currencySymbol.value}${formatDisplayMoney(payBreakdown.value.satOrdPay * currentExchangeRate.value)}`}
                                />
                                <Cell
                                  title={t('payrollPage.timeHalf')}
                                  value={`${currencySymbol.value}${formatDisplayMoney(payBreakdown.value.timeHalfPay * currentExchangeRate.value)}`}
                                />
                                <Cell
                                  title={t('payrollPage.double')}
                                  value={`${currencySymbol.value}${formatDisplayMoney(payBreakdown.value.doublePay * currentExchangeRate.value)}`}
                                />
                                <Cell
                                  title="SUN ORD 75%"
                                  value={`${currencySymbol.value}${formatDisplayMoney(payBreakdown.value.sunOrdPay * currentExchangeRate.value)}`}
                                />
                              </CellGroup>
                              <dl className="term-glossary">
                                <div>
                                  <dt>Casual 25%</dt>
                                  <dd>{t('payrollPage.glossCasual')}</dd>
                                </div>
                                <div>
                                  <dt>{t('payrollPage.glossNightTerm')}</dt>
                                  <dd>{t('payrollPage.glossNight')}</dd>
                                </div>
                                <div>
                                  <dt>SAT ORD 50%</dt>
                                  <dd>{t('payrollPage.glossSat')}</dd>
                                </div>
                                <div>
                                  <dt>T/Half · Double</dt>
                                  <dd>{t('payrollPage.glossOvertime')}</dd>
                                </div>
                                <div>
                                  <dt>SUN ORD 75%</dt>
                                  <dd>{t('payrollPage.glossSun')}</dd>
                                </div>
                                <div>
                                  <dt>P/HOL 150%</dt>
                                  <dd>{t('payrollPage.glossHoliday')}</dd>
                                </div>
                                <div>
                                  <dt>Smoko</dt>
                                  <dd>{t('payrollPage.glossSmoko')}</dd>
                                </div>
                              </dl>
                              <p className="section-note section-note--compact">
                                {t('payrollPage.payslipPrevails')}
                              </p>
                            </CollapseItem>
                          </>
                        )}
                      </Collapse>
                    </div>
                  ) : null}
                </div>
                <div className="pday__footer">
                  {Boolean(isEditingRecord.value) && (
                    <Button plain type="default" onClick={cancelEditingRecord}>
                      {t('payrollPage.revert')}
                    </Button>
                  )}
                  <Button type="primary" block onClick={saveDayFromSheet}>
                    {shiftType.value === 'leave'
                      ? t('payrollPage.saveLeave')
                      : isEditingRecord.value
                        ? t('payrollPage.saveChanges')
                        : t('payrollPage.saveDay')}
                  </Button>
                </div>
              </Popup>
              <ActionSheet
                show={unsavedPrompt.value.show}
                title={t('payrollPage.unsavedDayTitle')}
                description={t('payrollPage.unsavedDayMessage', { date: unsavedPrompt.value.date })}
                actions={unsavedActions.value}
                cancelText={t('common.cancel')}
                teleport="body"
                closeOnPopstate={false}
                onSelect={onUnsavedAction}
                onUpdateShow={onUnsavedPromptShow}
                className="unsaved-prompt"
              />
              <div className="workflow">
                <div className="week-toolbar" style={shown(payrollView.value === 'week')}>
                  <Button
                    size="small"
                    plain
                    type="primary"
                    icon="calendar-o"
                    onClick={fillCurrentWeek}
                  >
                    {t('payrollPage.fillWeek')}
                  </Button>
                </div>
                <div className="section" style={shown(payrollView.value === 'week')}>
                  <h2>
                    {t('payrollPage.weekSummary')}
                    {Boolean(weeklyRangeLabel.value) && (
                      <span className="weekly-summary__range">（{weeklyRangeLabel.value}）</span>
                    )}
                  </h2>
                  {Boolean(weeklyPaySummary.value.rateFlags.provisional.length) && (
                    <p className="rate-flag">
                      <Icon name="info-o" aria-hidden="true" />
                      {t('payrollPage.provisionalShort')}
                    </p>
                  )}
                  {Boolean(weeklyPaySummary.value.rateFlags.excluded.length) && (
                    <p className="rate-flag rate-flag--warn">
                      <Icon name="warning-o" aria-hidden="true" />
                      {t('payrollPage.excludedNote', {
                        items: joinList(rateFlagLabels(weeklyPaySummary.value.rateFlags.excluded)),
                      })}
                    </p>
                  )}
                  <div className="section-card weekly-summary-card">
                    <div className="weekly-summary__row">
                      <span className="weekly-summary__label">
                        {t('payrollPage.weekSubtotal', { currency: currentCurrency.value })}
                      </span>
                      <span className="weekly-summary__value">
                        {currencySymbol.value}
                        {formatDisplayMoney(weeklySubtotal.value * currentExchangeRate.value)}
                      </span>
                    </div>
                    <div className="weekly-summary__row">
                      <span className="weekly-summary__label">
                        {t('payrollPage.ppeAllowance', { currency: currentCurrency.value })}
                      </span>
                      <span className="weekly-summary__value">
                        {currencySymbol.value}
                        {formatDisplayMoney(weeklyPPE.value * currentExchangeRate.value)}
                      </span>
                    </div>
                    <div
                      className="weekly-summary__row"
                      style={{
                        marginTop: '8px',
                        borderTop: '1px dashed #ebedf0',
                        paddingTop: '8px',
                      }}
                    >
                      <span
                        className="weekly-summary__label"
                        style={{ fontSize: '13px', color: '#646566' }}
                      >
                        {t('payrollPage.weekGross', { currency: currentCurrency.value })}
                      </span>
                      <span
                        className="weekly-summary__value"
                        style={{ fontSize: '14px', color: '#646566', fontWeight: '500' }}
                      >
                        {currencySymbol.value}
                        {formatDisplayMoney(weeklyTotal.value * currentExchangeRate.value)}
                      </span>
                    </div>
                    <div
                      className="weekly-summary__row weekly-summary__row--tax"
                      style={{ marginBottom: '8px' }}
                    >
                      <span className="weekly-summary__label">
                        {t('payrollPage.withholding', {
                          rate: weeklyTaxRateLabel.value,
                          source:
                            unref(workSetup).profile.value.taxRateSource?.type === 'PAYSLIP_PERIOD'
                              ? t('payrollPage.fromLatestPayslip')
                              : '',
                          currency: currentCurrency.value,
                        })}
                      </span>
                      <span className="weekly-summary__value weekly-summary__value--tax">
                        -{currencySymbol.value}
                        {formatDisplayMoney(weeklyTaxEstimate.value * currentExchangeRate.value)}
                      </span>
                    </div>
                    <div className="weekly-summary__total weekly-summary__total--net">
                      <div className="weekly-summary__total-label">{t('payrollPage.weekNet')}</div>
                      <div className="weekly-summary__total-value weekly-summary__total-value--net">
                        <span style={{ marginRight: '4px' }}>{currencyFlag.value}</span>{' '}
                        {currencySymbol.value}
                        {formatDisplayMoney(convertedNetTotal.value)}{' '}
                        <span
                          style={{
                            fontSize: '14px',
                            fontWeight: 'normal',
                            color: '#15803d',
                            marginLeft: '2px',
                          }}
                        >
                          {currentCurrency.value}
                        </span>
                      </div>
                      {currentCurrency.value !== 'AUD' && (
                        <div
                          style={{
                            fontSize: '12px',
                            color: '#15803d',
                            marginTop: '6px',
                            fontWeight: 'normal',
                            textAlign: 'right',
                            opacity: '0.8',
                          }}
                        >
                          {t('payrollPage.rateReference', {
                            rate: exchangeRates.value[currentCurrency.value],
                            currency: currentCurrency.value,
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                <div className="section" style={shown(payrollView.value === 'week')}>
                  <h2>{t('payrollPage.scheduleDetails')}</h2>
                  <div aria-label={t('payrollPage.monthNavAria')} className="schedule-month-nav">
                    <button
                      type="button"
                      aria-label={t('payrollPage.prevMonth')}
                      onClick={() => moveScheduleMonth(-1)}
                    >
                      <Icon name="arrow-left" />
                    </button>
                    <strong>
                      {t('payrollPage.monthCount', {
                        month: scheduleMonth.value,
                        count: monthlyScheduleRecords.value.length,
                      })}
                    </strong>
                    <button
                      type="button"
                      aria-label={t('payrollPage.nextMonth')}
                      onClick={() => moveScheduleMonth(1)}
                    >
                      <Icon name="arrow" />
                    </button>
                  </div>
                  {monthlyScheduleRecords.value.length === 0 ? (
                    <div className="section-card empty-state">
                      <div className="empty-state__title">
                        {t('payrollPage.noMonthRecords', { month: scheduleMonth.value })}
                      </div>
                      <div className="empty-state__text">{t('payrollPage.noMonthHint')}</div>
                    </div>
                  ) : (
                    <Collapse
                      modelValue={scheduleSections.value}
                      onUpdateModelValue={(value) => {
                        scheduleSections.value = value
                      }}
                      className="schedule-collapse"
                    >
                      {(group) => (
                        <>
                          <CollapseItem
                            group={group}
                            name="records"
                            slots={{
                              title: () => (
                                <div className="schedule-overview">
                                  <strong>
                                    {t('payrollPage.viewMonthRecords', {
                                      month: scheduleMonth.value,
                                      count: monthlyScheduleRecords.value.length,
                                    })}
                                  </strong>
                                  <small>{t('payrollPage.sortedHint')}</small>
                                </div>
                              ),
                            }}
                          >
                            <Collapse
                              modelValue={expandedRecordId.value}
                              onUpdateModelValue={(value) => {
                                expandedRecordId.value = value
                              }}
                              accordion
                              className="record-collapse"
                            >
                              {(group) => (
                                <>
                                  {each(monthlyScheduleRecords.value, (record) => (
                                    <CollapseItem
                                      group={group}
                                      key={record.id}
                                      name={record.id}
                                      slots={{
                                        title: () => (
                                          <span className="schedule-date">
                                            {record.workDate}{' '}
                                            <small>{getDayOfWeek(record.workDate)}</small>
                                          </span>
                                        ),
                                        value: () => (
                                          <strong className="schedule-pay">
                                            {currencySymbol.value}
                                            {formatDisplayMoney(
                                              record.grossPay * currentExchangeRate.value,
                                            )}
                                          </strong>
                                        ),
                                      }}
                                    >
                                      <div className="schedule-detail">
                                        <div className="schedule-detail__tags">
                                          {record.shiftType === 'leave' && (
                                            <Tag type="danger">{t('payrollPage.leaveBadge')}</Tag>
                                          )}
                                          {Boolean(record.isCleaningDay) && (
                                            <Tag type="success">{t('payrollPage.cleaningTag')}</Tag>
                                          )}
                                          {Boolean(record.rateFlags?.provisional?.length) && (
                                            <Tag plain type="warning">
                                              {t('payrollPage.provisionalBadge')}
                                            </Tag>
                                          )}
                                          {record.shiftPay > 0 && (
                                            <Tag plain type="primary">
                                              {t('payrollPage.nightBadge')}
                                            </Tag>
                                          )}
                                        </div>
                                        {record.shiftType !== 'leave' && (
                                          <p>
                                            {t('payrollPage.recordLine', {
                                              start: record.startTime,
                                              end: record.endTime,
                                              hours: formatHours(record.paidMinutes),
                                              smoko: record.smokoCount,
                                            })}
                                          </p>
                                        )}
                                        {Boolean(record.remark) && (
                                          <p>{t('payrollPage.remark', { text: record.remark })}</p>
                                        )}
                                        <div className="schedule-detail__actions">
                                          <Button
                                            size="small"
                                            plain
                                            type="primary"
                                            onClick={() => editRecord(record)}
                                          >
                                            {t('payrollPage.editHours')}
                                          </Button>
                                          <Button
                                            size="small"
                                            plain
                                            type="danger"
                                            onClick={() => deleteRecord(record.id)}
                                          >
                                            {t('payrollPage.remove')}
                                          </Button>
                                        </div>
                                      </div>
                                    </CollapseItem>
                                  ))}
                                </>
                              )}
                            </Collapse>
                          </CollapseItem>
                        </>
                      )}
                    </Collapse>
                  )}
                </div>
                <div className="section" style={shown(payrollView.value === 'settings')}>
                  <h2>
                    {t('payrollPage.myRates', { currency: currentCurrency.value })}
                    {currentCurrency.value === 'AUD' ? '' : t('payrollPage.conversionRef')}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      payslipImportOpen.value = true
                    }}
                    className="payslip-entry"
                  >
                    <span aria-hidden="true" className="payslip-entry__icon">
                      <Icon name="description-o" />
                    </span>
                    <span className="payslip-entry__text">
                      <strong>
                        {unref(workSetup).latestPayslip.value
                          ? t('payrollPage.uploadNewPayslip')
                          : t('payrollPage.importRatesFromPayslip')}
                      </strong>
                      <small>{t('payrollPage.autoReadRates')}</small>
                    </span>
                    <Icon name="arrow" aria-hidden="true" />
                  </button>
                  {unref(setupState).payReady ? (
                    <>
                      {!hasCurrentExchangeRate.value ? (
                        <p className="section-note">
                          {t('payrollPage.noRateYet', { currency: currentCurrency.value })}
                        </p>
                      ) : (
                        <div className="rate-preview section-card">
                          {each(ratePreviewItems.value, (rate) => (
                            <div key={rate.label} className="rate-preview__row">
                              <span>
                                {rate.label}{' '}
                                {rateStatus.value[rate.key] === 'PROVISIONAL' ? (
                                  <small className="rate-preview__status rate-preview__status--provisional">
                                    {t('payrollPage.provisionalTag')}
                                  </small>
                                ) : rateStatus.value[rate.key] === 'EXCLUDED' ? (
                                  <small className="rate-preview__status rate-preview__status--excluded">
                                    {isOvertimeKey(rate.key)
                                      ? t('payrollPage.noLoadingTag')
                                      : t('payrollPage.notCountedTag')}
                                  </small>
                                ) : null}
                              </span>
                              <strong>
                                {hidesRate(rate.key)
                                  ? '—'
                                  : `${currencySymbol.value}${formatDisplayMoney(rate.value * currentExchangeRate.value)} ${currentCurrency.value}${rate.unit}`}
                              </strong>
                            </div>
                          ))}
                        </div>
                      )}
                      <Collapse
                        modelValue={advancedRatesOpen.value}
                        onUpdateModelValue={(value) => {
                          advancedRatesOpen.value = value
                        }}
                        className="advanced-collapse"
                      >
                        {(group) => (
                          <>
                            <CollapseItem
                              group={group}
                              name="rates"
                              title={t('payrollPage.rateSources')}
                            >
                              <CellGroup border={false}>
                                {each(ratePreviewItems.value.slice(1, 7), (rate) => (
                                  <Cell
                                    key={rate.key}
                                    title={rate.label}
                                    value={
                                      hidesRate(rate.key)
                                        ? '—'
                                        : amountsHidden.value
                                          ? '•••'
                                          : formatRate(rate.value)
                                    }
                                    label={rateSourceLabel(rate.key)}
                                  />
                                ))}
                              </CellGroup>
                              <p className="section-note section-note--compact">
                                {t('payrollPage.rateSourcesNote')}
                              </p>
                              <Button
                                size="small"
                                plain
                                type="primary"
                                onClick={() => openWorkSetup(1, { manual: true })}
                                className="rate-reset-btn"
                              >
                                {t('payrollPage.editRatesManually')}
                              </Button>
                            </CollapseItem>
                          </>
                        )}
                      </Collapse>
                    </>
                  ) : (
                    <div className="section-card setup-needed">
                      <Icon name="info-o" aria-hidden="true" />
                      <div>
                        <strong>{t('payrollPage.noRatesSet')}</strong>
                        <p>{t('payrollPage.noRatesSetHint')}</p>
                      </div>
                      <Button
                        size="small"
                        type="primary"
                        onClick={() => openWorkSetup(1, { manual: true })}
                      >
                        {t('shiftCard.manualSetup')}
                      </Button>
                    </div>
                  )}
                </div>
                <div className="section" style={shown(payrollView.value === 'settings')}>
                  <h2>{t('payrollPage.dataManagement')}</h2>
                  <Collapse
                    modelValue={dataManagementSections.value}
                    onUpdateModelValue={(value) => {
                      dataManagementSections.value = value
                    }}
                    className="data-management-collapse"
                  >
                    {(group) => (
                      <>
                        <CollapseItem
                          group={group}
                          name="data-management"
                          title={t('payrollPage.openExport')}
                        >
                          <div className="button-group">
                            <p className="section-note section-note--compact">
                              {t('payrollPage.exportHint')}
                            </p>
                            <Button block plain type="default" onClick={exportTodayJson}>
                              {t('payrollPage.exportTodayJson')}
                            </Button>
                            <Button
                              block
                              plain
                              type="primary"
                              disabled={records.value.length === 0}
                              onClick={exportWeeklyJson}
                              style={{ marginTop: '12px' }}
                            >
                              {t('payrollPage.exportWeekJson')}
                            </Button>
                            <Button
                              block
                              plain
                              type="success"
                              disabled={records.value.length === 0}
                              onClick={exportWeeklyXlsx}
                              style={{ marginTop: '12px' }}
                            >
                              {t('payrollPage.exportWeekXlsx')}
                            </Button>
                          </div>
                        </CollapseItem>
                      </>
                    )}
                  </Collapse>
                </div>
              </div>
            </section>
          )}
          <Popup
            show={showCurrencyPicker.value}
            onUpdateShow={(value) => {
              showCurrencyPicker.value = value
            }}
            position="bottom"
            round
            teleport="body"
          >
            <Picker
              title={t('payrollPage.chooseCurrency')}
              modelValue={[currentCurrency.value]}
              columns={currencyColumns.value}
              onConfirm={onCurrencyConfirm}
              onCancel={() => {
                showCurrencyPicker.value = false
              }}
            />
          </Popup>
          {activeTab.value === 'ledger' && (
            <FinancesPage
              active={true}
              workRecords={records.value}
              displayCurrency={dashboardCurrency.value}
              exchangeRates={exchangeRates.value}
              onNavigate={(event) => {
                activeTab.value = event
              }}
              onAddExpense={() => expenseTrackerRef.value?.openForm()}
              onOpenExpense={(item) => expenseTrackerRef.value?.openForm(item)}
            />
          )}
          <TripTracker ref={bind(tripTrackerRef)} style={shown(activeTab.value === 'trips')} />
          <ExpenseTracker
            ref={bind(expenseTrackerRef)}
            onEnableApplePay={openApplePaySetup}
            onManageApplePay={openApplePaySetup}
            style={shown(activeTab.value === 'expenses')}
          />
          {Boolean(activeTab.value === 'admin' && isSuperAdmin.value) && (
            <AdminPage
              onBack={() => {
                activeTab.value = 'more'
              }}
            />
          )}
          {activeTab.value === 'shopping' && (
            <ShoppingList
              active={true}
              onNavigate={(event) => {
                activeTab.value = event
              }}
            />
          )}
          {Boolean(entrySheet.value.show) && (
            <FinancialEntrySheet
              show={entrySheet.value.show}
              onUpdateShow={(value) => {
                entrySheet.value.show = value
              }}
              entry={entrySheet.value.entry}
              defaultType={entrySheet.value.type}
              defaultDate={entrySheet.value.date}
              exchangeRates={exchangeRates.value}
            />
          )}
          <BottomNav selected={tabbarActive.value} onGo={navigate} />
        </div>
      )
  },
  { name: 'App', props: { entryView: 'dashboard', returnView: undefined } },
)
