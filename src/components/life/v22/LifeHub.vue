<script setup>
import {
  computed,
  ref,
  watch,
  defineAsyncComponent,
  onBeforeUnmount,
  onMounted,
  nextTick,
} from 'vue'
import { showToast, showConfirmDialog } from 'vant'
import { todayRepository } from '../../../repositories/todayRepository.js'
import { dashboardSettingsRepository } from '../../../repositories/inMemoryDashboardSettingsRepository.js'
import {
  apiRequest,
  authToken,
  emailVerified,
  refreshIdentity,
} from '../../../services/authSession.js'
import { guestVolatile } from '../../../services/guestData.js'
import { guestItems } from '../../../services/guestTransfer.js'
import {
  today,
  now,
  journey,
  timeZone,
  themeId,
  toolState,
  saveProfile,
} from '../../../services/lifePreferences.js'
import { amountsHidden, toggleAmountsHidden } from '../../../services/amountPrivacy.js'
import {
  activityIndex,
  periodSummary,
  weeklyPosition,
  dayEvents,
  goalPosition,
  upcoming,
} from '../../../domain/lifeDashboard.js'
import { getMonthRange, getWeekRange, parseLocalDate } from '../../../domain/date.js'
import { moveDate, moveMonth, AUSTRALIAN_ZONES, intervalFor } from '../../../domain/shiftClock.js'
import { formatCentsIn } from '../../../domain/displayCurrency.js'
import { useWords } from './words.js'
import LifeBoard from './LifeBoard.vue'
import Glyph from './Glyph.vue'
import MySettings from './MySettings.vue'
import DayLifeCard from '../../DayLifeCard.vue'
import JourneyForm from '../JourneyForm.vue'
import TodayTasks from './TodayTasks.vue'
const AutoPayInbox = defineAsyncComponent(() => import('../../autopay/AutoPayInbox.vue'))
const AutoPayPage = defineAsyncComponent(() => import('../../autopay/AutoPayPage.vue'))
const EmailPanel = defineAsyncComponent(() => import('../../email/EmailPanel.vue'))
const DiaryMedia = defineAsyncComponent(() => import('../../media/DiaryMedia.vue'))
const MediaAlbum = defineAsyncComponent(() => import('../../media/MediaAlbum.vue'))
const ThemePicker = defineAsyncComponent(() => import('./ThemePicker.vue'))
const ShiftForm = defineAsyncComponent(() => import('./ShiftForm.vue'))
const BalanceForm = defineAsyncComponent(() => import('./BalanceForm.vue'))
const MyTools = defineAsyncComponent(() => import('./MyTools.vue'))
const GuestPreview = defineAsyncComponent(() => import('./GuestPreview.vue'))
const props = defineProps({
  view: String,
  source: Object,
  rates: Object,
  currency: Object,
  baseRate: Number,
  setup: Object,
  settings: Object,
  nickname: String,
  buildShift: Function,
  replaceRecords: Function,
  plannedShift: Function,
  ready: Boolean,
  ledgerFailed: Boolean,
  hasVisa: Boolean,
  hasPayslip: Boolean,
  pendingSync: Boolean,
})
const emit = defineEmits(['navigate', 'changed'])
const w = useWords()
const date = ref(today.value)
const month = computed(() => date.value.slice(0, 7))
const unit = ref('week')
const settings = ref(props.settings || {})
const activity = computed(() => activityIndex(props.source))
const goal = computed(() =>
  goalPosition(settings.value.savingGoal, toolState.value.savings, today.value),
)
const week = computed(() => weeklyPosition(props.source, date.value, props.rates))
const remaining = computed(() =>
  settings.value.weeklyBudgetCents == null
    ? null
    : settings.value.weeklyBudgetCents - week.value.spent,
)
const monthly = computed(() =>
  periodSummary(props.source, activity.value, getMonthRange(month.value)),
)
const period = computed(() =>
  unit.value === 'week'
    ? periodSummary(props.source, activity.value, getWeekRange(date.value))
    : monthly.value,
)
const journals = ref([]),
  media = ref([]),
  loadError = ref(false),
  settingsError = ref(false)
const guestCount = computed(() => (authToken.value ? guestItems().length : 0))
const board = computed(() => ['dashboard', 'journey', 'finances'].includes(props.view))
const model = computed(() => ({
  profile: journey.value,
  now: new Date(now.value),
  hasVisa: props.hasVisa,
  hasPayslip: props.hasPayslip,
  refreshTasks: refreshTasks.value,
  date: date.value,
  today: today.value,
  hidden: amountsHidden.value,
  currency: props.currency,
  week: week.value,
  currentWeek: week.value.range.start === getWeekRange(today.value).start,
  unit: unit.value,
  period: period.value,
  month: monthly.value,
  goal: goal.value,
  budget: settings.value.weeklyBudgetCents,
  events: dayEvents(props.source, date.value, timeZone.value, now.value),
  upcoming: upcoming(props.source.workRecords, timeZone.value, now.value, today.value),
  journals: journals.value,
  journal: journals.value.find((j) => j.date === date.value),
  media: media.value,
  featured: media.value.find((i) => i.date === date.value && i.status === 'ready'),
}))
const money = (value) => (amountsHidden.value ? '••••' : formatCentsIn(value, props.currency))
let request = 0
async function loadMonth() {
  const seq = ++request
  loadError.value = false
  const [j, m] = await Promise.allSettled([
    todayRepository.month(month.value),
    authToken.value ? apiRequest('/media?month=' + month.value) : Promise.resolve({ items: [] }),
  ])
  if (seq !== request) return
  if (j.status === 'fulfilled') journals.value = j.value
  else loadError.value = true
  if (m.status === 'fulfilled') media.value = m.value.items || []
  else if (![404, 503].includes(m.reason?.status)) loadError.value = true
}
async function loadSettings() {
  try {
    settings.value = await dashboardSettingsRepository.getSettings()
    settingsError.value = false
  } catch {
    settingsError.value = true
  }
}
if (!props.settings) void loadSettings()
watch(
  () => props.view,
  (_, old) => {
    if (old === 'stats' || old === 'expenses') void loadSettings()
  },
)
watch(
  month,
  () => {
    journals.value = []
    media.value = []
    void loadMonth()
  },
  { immediate: true },
)
watch(today, (value, old) => {
  if (date.value === old && !sheet.value) date.value = value
})
const identity = authToken.value
function resume() {
  if (document.hidden || !authToken.value || authToken.value !== identity) return
  if (!emailVerified.value) void refreshIdentity().catch(() => {})
  if (board.value && !sheet.value) void loadMonth()
}
onMounted(() => document.addEventListener('visibilitychange', resume))
onBeforeUnmount(() => {
  request++
  document.removeEventListener('visibilitychange', resume)
})
const sheet = ref(''),
  busy = ref(false),
  card = ref(null),
  uploads = ref(null),
  zone = ref(timeZone.value),
  editing = ref(null),
  failure = ref(''),
  refreshTasks = ref(0)
const hiddenIntro = ref(false),
  hiddenEmail = ref(false),
  hiddenTransfer = ref(false)
const undoRows = ref([])
const showIntro = computed(
  () =>
    !hiddenIntro.value &&
    !props.source.workRecords.length &&
    !toolState.value.jobs.length &&
    !props.setup.ready,
)
const title = computed(() => (sheet.value === 'shift' && editing.value ? 'adjust' : sheet.value))
const popup = ref(null)
let lastFocus
const actions = [
  ['expense', 'expense'],
  ['income', 'income'],
  ['shift', 'work'],
  ['diary', 'diary'],
  ['trip', 'pin'],
  ['report', 'goal'],
]
async function confirm(message) {
  try {
    await showConfirmDialog({
      message: w(message),
      confirmButtonText: w('delete'),
      cancelButtonText: w('cancel'),
    })
    return true
  } catch {
    return false
  }
}
async function canClose() {
  if (busy.value) return false
  if (sheet.value === 'diary') {
    if (card.value?.dirty && !(await confirm('discard'))) return false
    if (uploads.value && !(await uploads.value.confirmLeave())) return false
  }
  return true
}
function hide() {
  const diary = sheet.value === 'diary'
  sheet.value = ''
  busy.value = false
  failure.value = ''
  editing.value = null
  if (diary) {
    refreshTasks.value++
    void loadMonth()
  }
}
async function close() {
  if (await canClose()) hide()
}
function saved() {
  hide()
  showToast(w('saved'))
}
function open(key, payload) {
  if (!sheet.value) lastFocus = document.activeElement
  sheet.value = key
  editing.value = payload || null
  zone.value = timeZone.value
  failure.value = ''
  nextTick(() => {
    if (popup.value?.$el?.scrollTo) popup.value.$el.scrollTo(0, 0)
  })
}
function afterClose() {
  if (!sheet.value && lastFocus?.isConnected) lastFocus.focus({ preventScroll: true })
}
async function profile(next) {
  busy.value = true
  failure.value = ''
  try {
    await saveProfile(next, zone.value)
    saved()
  } catch {
    failure.value = 'fail'
  } finally {
    busy.value = false
  }
}
async function deleteDiary() {
  if (!(await confirm('removeDiary')) || busy.value) return
  busy.value = true
  try {
    await todayRepository.deleteJournal(date.value)
    saved()
  } catch {
    failure.value = 'fail'
  } finally {
    busy.value = false
  }
}
async function complete(result) {
  hide()
  showToast(
    w('transferDone') + ' · ' + result.imported + ' / ' + (result.imported + result.skipped),
  )
  hiddenTransfer.value = true
  emit('navigate', 'imported', result)
}
async function replace(rows) {
  if (busy.value || identity !== authToken.value) return false
  busy.value = true
  try {
    const ok = await props.replaceRecords(rows)
    if (ok) showToast(w('saved'))
    return ok
  } finally {
    busy.value = false
  }
}
async function updateShifts(rows, copied = []) {
  const ok = await replace(rows)
  undoRows.value = copied.map((row) => JSON.stringify(row))
  if (!ok) failure.value = 'notSynced'
  hide()
}
async function undo() {
  const matches = new Set(undoRows.value)
  const rows = props.source.workRecords.filter((row) => !matches.has(JSON.stringify(row)))
  if (rows.length !== props.source.workRecords.length) await replace(rows)
  undoRows.value = []
}
async function action(key, payload) {
  if (!key || busy.value) return
  if (key === 'refresh-month') return loadMonth()
  if (key === 'hide') {
    toggleAmountsHidden()
    return
  }
  if (key === 'period') {
    unit.value = payload
    return
  }
  if (key === 'step') {
    const byMonth =
      props.view === 'journey' || (props.view === 'finances' && unit.value === 'month')
    const next = byMonth
      ? moveMonth(date.value, payload)
      : moveDate(date.value, (props.view === 'finances' ? 7 : 1) * payload)
    return action('date', next)
  }
  if (key === 'date') {
    if (parseLocalDate(payload) && payload >= '1900-01-01' && payload <= '9998-12-31')
      date.value = payload
    return
  }
  if (key === 'confirm') {
    const row = props.source.workRecords.find((r) => r.id === payload?.id)
    if (!row || !(intervalFor(row, timeZone.value)?.end <= now.value)) return
    await replace(
      props.source.workRecords.map((r) => (r === row ? { ...row, confirmed: true } : r)),
    )
    return
  }
  if (key === 'clear' && !(await confirm('clearAsk'))) return
  if (sheet.value === 'diary' && key !== 'diary' && !(await canClose())) return
  if (key === 'email' && !authToken.value) key = 'register'
  if (
    [
      'appearance',
      'add',
      'diary',
      'shift',
      'copy',
      'profile',
      'goals',
      'budget',
      'report',
      'jobs',
      'categories',
      'email',
      'transfer',
    ].includes(key)
  ) {
    open(key, payload)
    return
  }
  if (sheet.value) hide()
  if (key === 'welcome') {
    window.location.assign('/')
    return
  }
  emit('navigate', key, payload, date.value)
}
function jumpDiary(day) {
  action('date', day)
  action('diary')
}
function settingsSaved(next) {
  settings.value = { ...settings.value, ...next }
  emit('changed')
  saved()
}
defineExpose({ action })
</script>
<template>
  <main v-if="board || view === 'more'" class="et-page">
    <div class="et-inline et-alert" v-if="pendingSync" role="alert">
      {{ w('notSynced')
      }}<button class="et-link" @click="action('retry-sync')">{{ w('retry') }}</button>
    </div>
    <div class="et-inline et-alert" v-if="!authToken && guestVolatile" role="alert">
      {{ w('volatile') }}
    </div>
    <MySettings
      v-if="view === 'more'"
      :nickname="nickname"
      :guest-count="guestCount"
      :currency="currency"
      @action="action"
    />
    <template v-else>
      <div v-if="ledgerFailed" class="et-inline et-alert" role="alert">
        {{ w('loadFailed')
        }}<button class="et-link" @click="action('refresh-ledger')">{{ w('retry') }}</button>
      </div>
      <div v-else-if="!ready" class="et-inline et-alert" role="status">{{ w('loading') }}</div>
      <LifeBoard v-else :model="model" :variant="themeId" :view="view" @action="action">
        <template #priority>
          <div v-if="loadError || settingsError" class="et-alert" role="alert">
            {{ w('loadFailed')
            }}<button
              class="et-link"
              @click="
                loadMonth();
                loadSettings()
              "
            >
              {{ w('retry') }}
            </button>
          </div>
          <div v-if="undoRows.length" class="et-alert" role="status">
            {{ w('undoCopy')
            }}<button class="et-link" :disabled="busy" @click="undo">{{ w('undo') }}</button>
          </div>
          <template v-if="view === 'dashboard'">
            <div class="et-alert" v-if="authToken && !emailVerified && !hiddenEmail">
              <button class="et-link" @click="action('email')">
                <van-icon name="envelop-o" /> {{ w('email') }}
              </button>
              <button class="et-link" @click="action('account')">{{ w('account') }}</button>
              <button class="et-square" :aria-label="w('later')" @click="hiddenEmail = true">
                <Glyph name="close" :size="18" />
              </button>
            </div>
            <AutoPayInbox
              v-if="authToken && emailVerified"
              compact
              :weekly-budget-remaining-cents="remaining"
              @open="action('autopay')"
              @changed="emit('changed')"
            />
            <div v-if="guestCount && !hiddenTransfer" class="et-alert">
              <button class="et-link" @click="action('transfer')">
                {{ w('transfer') }} ({{ guestCount }})
              </button>
              <button class="et-square" :aria-label="w('later')" @click="hiddenTransfer = true">
                <Glyph name="close" :size="17" />
              </button>
            </div>
            <section class="et-section" v-if="showIntro">
              <div class="et-section-head">
                <h2>{{ w('firstSetup') }}</h2>
                <button @click="hiddenIntro = true">{{ w('later') }}</button>
              </div>
              <p class="et-note">{{ w('setupNote') }}</p>
              <button
                class="et-row"
                v-for="(step, i) in ['rates', 'work-setup', 'budget', 'autopay']"
                :key="step"
                @click="action(step)"
              >
                <span>{{ i + 1 }}. {{ w(step) }}</span
                ><Glyph
                  :name="
                    [setup.payReady, setup.scheduleReady, settings.weeklyBudgetCents, false][i]
                      ? 'check'
                      : 'right'
                  "
                  :size="18"
                />
              </button>
            </section>
          </template>
        </template>
        <template #primary>
          <section class="et-section" v-if="view === 'journey'">
            <div class="et-section-head">
              <h2>{{ w('review') }}</h2>
              <button @click="action('stats')">
                {{ w('stats') }}<Glyph name="right" :size="17" />
              </button>
            </div>
            <div class="et-summary-strip">
              <span>{{ w('work') }}<b>{{ monthly.shifts }}</b></span>
              <span>{{ w('entries') }}<b>{{ journals.length }}</b></span>
              <span>{{ w('deposits') }}<b>{{ money(monthly.confirmedIncomeCents) }}</b></span>
              <span>{{ w('spent') }}<b>{{ money(monthly.paidExpenseCents) }}</b></span>
            </div>
            <button class="et-row" @click="action('payroll')">
              <span><Glyph name="work" />{{ w('payroll') }}</span><Glyph name="right" :size="18" />
            </button>
          </section>
          <section v-if="view === 'finances'" class="et-section">
            <button
              class="et-row"
              v-for="link in ['categories', 'autopay', 'stats']"
              :key="link"
              @click="action(link)"
            >
              <span>{{ w(link) }}</span><Glyph name="right" :size="18" />
            </button>
          </section>
        </template>
        <template v-if="view !== 'finances'">
          <TodayTasks
            v-if="view === 'journey'"
            :key="date + '-' + refreshTasks"
            :date="date"
            :today="today"
            :mood="model.journal?.mood"
            @open="action('diary')"
            @changed="loadMonth"
          />
          <section class="et-section" v-if="view === 'journey'">
            <div class="et-section-head">
              <h2>{{ w('photos') }}</h2>
              <button @click="action('diary')">
                <Glyph name="picture" :size="18" />{{ w('add') }}
              </button>
            </div>
            <MediaAlbum
              v-if="authToken"
              :month="month"
              :items="media"
              :private-mode="amountsHidden"
              @open-date="jumpDiary"
            />
            <button v-else class="et-row" @click="action('register')">
              <span>{{ w('register') }}</span><Glyph name="right" :size="18" />
            </button>
          </section>
          <section v-if="!authToken" class="et-section">
            <div class="et-section-head">
              <h2>{{ w('guest') }}</h2>
              <button @click="action('login')">{{ w('login') }}</button>
            </div>
            <p class="et-note">{{ w('guestHint') }}</p>
            <button class="et-secondary" @click="action('register')">{{ w('register') }}</button>
          </section>
        </template>
      </LifeBoard>
    </template>
  </main>
  <AutoPayPage
    v-if="view === 'autopay' && authToken"
    :verified="emailVerified"
    :weekly-budget-remaining-cents="remaining"
    @needs-verification="action('email')"
    @changed="emit('changed')"
    @manual="action('expense')"
    @back="action('more')"
  />
  <van-popup
    ref="popup"
    class="et-popup"
    position="bottom"
    teleport="body"
    :aria-label="w(title)"
    :show="!!sheet"
    :before-close="canClose"
    @update:show="!$event && hide()"
    @closed="afterClose"
  >
    <div v-if="sheet" :key="sheet" class="et-sheet" :data-sheet="sheet">
      <header class="et-sheet-title">
        <h2>{{ w(title) }}</h2>
        <button class="et-square" :aria-label="w('close')" :disabled="busy" @click="close">
          <Glyph name="close" :size="20" />
        </button>
      </header>
      <p v-if="failure" role="alert" class="et-error">{{ w(failure) }}</p>
      <div v-if="sheet === 'add'" class="et-stack">
        <label
          >{{ w('pickDate')
          }}<input type="date" :value="date" @change="action('date', $event.target.value)"
        /></label>
        <div class="et-pop-grid">
          <button v-for="[key, icon] in actions" :key="key" :data-add="key" @click="action(key)">
            <Glyph :name="icon" />{{ w(key) }}
          </button>
        </div>
        <button class="et-row" @click="action('copy')">
          <span><Glyph name="copy" />{{ w('copy') }}</span><Glyph name="right" :size="17" />
        </button>
        <button class="et-row" @click="action('fill-week')">
          <span><Glyph name="calendar" />{{ w('fill-week') }}</span
          ><Glyph name="right" :size="17" />
        </button>
      </div>
      <ThemePicker
        v-else-if="sheet === 'appearance'"
        @saved="saved"
        @busy="busy = $event"
        @cancel="close"
      />
      <div v-else-if="sheet === 'profile'" class="et-stack">
        <label
          >{{ w('zone')
          }}<select v-model="zone">
            <option v-for="item in AUSTRALIAN_ZONES" :key="item">{{ item }}</option>
          </select></label
        >
        <JourneyForm :initial="journey" :saving="busy" @cancel="close" @save="profile" />
      </div>
      <div v-else-if="sheet === 'diary'" class="et-stack">
        <strong>{{ date }}</strong>
        <DayLifeCard ref="card" :date="date" :today="today" @changed="loadMonth" />
        <button v-if="!authToken" class="et-link" @click="action('register')">
          {{ w('guestMedia') }}
        </button>
        <DiaryMedia
          v-else
          ref="uploads"
          :date="date"
          :private-mode="amountsHidden"
          :verified="emailVerified"
          :before-upload="() => card?.save()"
          @changed="loadMonth"
          @needs-verification="action('email')"
        />
        <button
          v-if="model.journal || media.some((row) => row.date === date)"
          class="et-link et-error"
          @click="deleteDiary"
        >
          {{ w('delete') }} · {{ w('entries') }}
        </button>
      </div>
      <EmailPanel
        v-else-if="sheet === 'email'"
        @verified="refreshIdentity"
        @changed="refreshIdentity"
      />
      <GuestPreview
        v-else-if="sheet === 'transfer'"
        @done="complete"
        @verify="action('email')"
        @cancel="close"
        @busy="busy = $event"
      />
      <BalanceForm
        v-else-if="['goals', 'budget', 'report'].includes(sheet)"
        :kind="sheet"
        :settings="settings"
        :goal="goal"
        @busy="busy = $event"
        @saved="settingsSaved"
        @cancel="close"
      />
      <MyTools
        v-else-if="['jobs', 'categories'].includes(sheet)"
        :kind="sheet"
        @busy="busy = $event"
        @cancel="close"
      />
      <ShiftForm
        v-else-if="sheet === 'shift' || sheet === 'copy'"
        :copying="sheet === 'copy'"
        :date="date"
        :row="editing"
        :rows="source.workRecords"
        :build="buildShift"
        :base-rate="baseRate"
        :busy="busy"
        :planned="plannedShift(date)"
        @save="updateShifts"
        @cancel="close"
        @action="action"
      />
    </div>
  </van-popup>
</template>
