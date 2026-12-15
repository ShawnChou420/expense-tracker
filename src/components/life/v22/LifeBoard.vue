<script setup>
import { computed, ref, watch, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import { getDayNumber } from '../../../domain/lifeJourney.js'
import { formatCentsIn } from '../../../domain/displayCurrency.js'
import { expenseCategoryLabel, incomeCategoryLabel } from '../../../i18n/labels.js'
import { useWords } from './words.js'
import Scene from './Scene.vue'
import Glyph from './Glyph.vue'
import CashChart from './CashChart.vue'
import JourneyCalendar from './JourneyCalendar.vue'
import GoalLine from './GoalLine.vue'
import HomeDisclosure from './HomeDisclosure.vue'
import TodayCards from './TodayCards.vue'
import { useTodayLayout } from '../../../composables/useTodayLayout.js'
import { userSeq } from '../../../services/authSession.js'
import { timelinePreview } from '../../../domain/todayLayout.js'

const props = defineProps({
  model: { type: Object, required: true },
  view: String,
  variant: String,
  preview: Boolean,
})
const emit = defineEmits(['action'])
const { locale, t } = useI18n()
const w = useWords()
const m = computed(() => props.model)
const layout = useTodayLayout(userSeq.value, undefined, props.preview)
const allEvents = ref(false)
const rowsId = useId()
const basisId = useId()
watch([() => props.view, () => props.model.date], () => {
  allEvents.value = false
})
const rows = computed(() =>
  props.view !== 'dashboard' || allEvents.value
    ? m.value.events
    : timelinePreview(m.value.events, m.value.upcoming),
)
const nextShift = computed(() => m.value.events.find((row) => row.shift && !row.done))
const day = computed(() => getDayNumber(m.value.profile?.arrivalDate, m.value.date))
const city = computed(() => m.value.profile?.currentCity || '')
const cityName = computed(() => city.value.split(',')[0])
const showBasis = ref(false)
const LOCATION_PROMPT_KEY = 'et.dismissed.locationPrompt'
const locationPromptDismissed = ref(false)
try {
  if (!props.preview)
    locationPromptDismissed.value = localStorage.getItem(LOCATION_PROMPT_KEY) === '1'
} catch {
  /* 讀不到時這次仍顯示提示，不影響記帳 */
}
function dismissLocationPrompt() {
  if (props.preview) return
  locationPromptDismissed.value = true
  try {
    localStorage.setItem(LOCATION_PROMPT_KEY, '1')
  } catch {
    /* 關閉只在這次開啟期間有效 */
  }
}
const showLocationPrompt = computed(
  () => props.view === 'dashboard' && !city.value && !locationPromptDismissed.value,
)
const dateText = (date, options = { month: 'short', day: 'numeric' }) =>
  new Intl.DateTimeFormat(locale.value, { ...options, timeZone: 'UTC' }).format(
    new Date(date + 'T12:00:00Z'),
  )
const money = (cents) =>
  m.value.hidden ? '••••' : cents == null ? '—' : formatCentsIn(cents, m.value.currency)
function title(item) {
  if (item.title) return item.title
  if (item.sourceType === 'SALARY_DEPOSIT') return w('deposits')
  if (item.kind === 'FARE') return w('trips')
  return item.kind === 'INCOME'
    ? incomeCategoryLabel(item.category, w('income'))
    : expenseCategoryLabel(item.category, w('expense'))
}
function formatItem(item) {
  if (m.value.hidden) return '••••'
  if (item.audCents == null) return '—'
  return (
    (item.kind === 'EXPENSE' || item.detail?.investmentLoss
      ? '−'
      : item.kind === 'TRANSFER'
        ? ''
        : '+') + money(item.audCents)
  )
}
function act(key, payload) {
  if (!props.preview) emit('action', key, payload)
}
function swiped(evt) {
  if (!touch || props.preview) return
  const to = evt.changedTouches[0]
  const x = to.clientX - touch.clientX
  const y = to.clientY - touch.clientY
  if (Math.abs(x) > 74 && Math.abs(x) > 2 * Math.abs(y)) act('step', x > 0 ? -1 : 1)
  touch = null
}
let touch
const span = computed(() =>
  props.view === 'journey'
    ? dateText(m.value.date, { month: 'long', year: 'numeric' })
    : props.view === 'finances'
      ? dateText(m.value.period.range.start) + ' – ' + dateText(m.value.period.range.end)
      : dateText(m.value.date, { weekday: 'short', month: 'short', day: 'numeric' }),
)
</script>
<template>
  <div :class="['et-board', 'is-' + view, { 'is-preview': preview }]" :data-theme="variant">
    <header class="et-top">
      <div class="et-heading">
        <h1>{{ w(view) }}</h1>
        <div v-if="showLocationPrompt" class="et-location-prompt">
          <button type="button" class="et-pin" @click="act('profile')">
            <Glyph name="pin" :size="16" />{{ w('noLocation') }}
          </button>
          <button
            type="button"
            class="et-square"
            :aria-label="w('later')"
            @click="dismissLocationPrompt"
          >
            <Glyph name="close" :size="16" />
          </button>
        </div>
        <button
          v-else
          type="button"
          class="et-pin"
          :aria-label="city || w('noLocation')"
          @click="act('profile')"
        >
          <Glyph name="pin" :size="16" /><template v-if="city">{{ city }}</template>
        </button>
      </div>
      <div class="et-head-tools">
        <button v-if="day" class="et-day" @click="act('profile')">DAY <b>{{ day }}</b></button>
        <button
          class="et-square"
          :aria-label="w('privacyToggle')"
          :aria-pressed="m.hidden"
          @click="act('hide')"
        >
          <Glyph :name="m.hidden ? 'hidden' : 'eye'" :size="21" />
        </button>
        <button class="et-square" :aria-label="w('appearance')" @click="act('appearance')">
          <van-icon name="brush-o" size="22" />
        </button>
      </div>
    </header>
    <div class="et-board-columns">
      <section class="et-main-col">
        <section
          class="et-overview"
          @touchstart.passive="touch = $event.touches[0]"
          @touchend.passive="swiped"
        >
          <Scene
            v-if="view === 'dashboard'"
            :variant="variant"
            :day="day"
            :city="cityName"
            :force-day="preview"
          />
          <div class="et-date-line">
            <button
              type="button"
              class="et-square"
              :aria-label="
                view === 'journey'
                  ? w('prevMonth')
                  : view === 'finances'
                    ? t('common.previousWeek')
                    : w('prev')
              "
              @click="act('step', -1)"
            >
              <Glyph name="left" :size="18" />
            </button>
            <label class="et-date-label">
              <Glyph name="calendar" :size="16" />{{ span }}
              <input
                type="date"
                :value="m.date"
                min="1900-01-01"
                max="9998-12-31"
                :aria-label="w('pickDate')"
                @change="$event.target.value && act('date', $event.target.value)"
              />
            </label>
            <button
              type="button"
              class="et-square"
              :aria-label="
                view === 'journey'
                  ? w('nextMonth')
                  : view === 'finances'
                    ? t('common.nextWeek')
                    : w('next')
              "
              @click="act('step', 1)"
            >
              <Glyph name="right" :size="18" />
            </button>
          </div>
          <button v-if="m.date !== m.today" class="et-return" @click="act('date', m.today)">
            {{ w('goToday') }}
          </button>
          <template v-if="view === 'dashboard'">
            <div class="et-balance">
              <button
                class="et-basis"
                @click="showBasis = !showBasis"
                :aria-expanded="showBasis"
                :aria-controls="basisId"
              >
                {{ w(m.currentWeek ? 'net' : 'netOther') }} <van-icon name="info-o" />
              </button>
              <strong class="et-amount" data-testid="weekly-balance"
                >{{ money(m.week.net) }} <small>{{ m.currency?.code || 'AUD' }}</small></strong
              >
              <p :id="basisId" v-show="showBasis" class="et-note">{{ w('balanceNote') }}</p>
            </div>
            <div class="et-pair">
              <button @click="act('payroll')">
                <span><i>↗</i> {{ w('gross') }}</span><strong>{{ money(m.week.gross) }}</strong>
              </button>
              <button @click="act('finances')">
                <span><i>↘</i> {{ w('spent') }}</span
                ><strong>{{ money(m.week.net == null ? null : m.week.spent) }}</strong>
              </button>
            </div>
            <button class="et-forecast" v-if="m.week.forecast != null" @click="act('payroll')">
              {{ w('forecast') }} · {{ money(m.week.forecast) }} <Glyph name="right" :size="15" />
            </button>
            <p v-if="m.week.unconverted" class="et-note">{{ w('unknown') }}</p>
          </template>
          <template v-if="view === 'finances'">
            <div class="et-cash-title">
              <div>
                <small>{{ w('netCash') }}</small
                ><strong class="et-amount">{{
                  money(m.period.hasCash ? m.period.netCents : null)
                }}</strong>
              </div>
              <div class="et-toggle">
                <button
                  v-for="unit in ['week', 'month']"
                  :key="unit"
                  :aria-pressed="unit === m.unit"
                  @click="act('period', unit)"
                >
                  {{ w(unit) }}
                </button>
              </div>
            </div>
            <CashChart
              :days="m.period.days"
              :selected="m.date"
              :hidden="m.hidden"
              :money="money"
              @date="act('date', $event)"
            />
            <div class="et-pair">
              <button @click="act('ledger')">
                <span><i>↗</i> {{ w('deposits') }}</span
                ><strong>{{
                  money(m.period.hasCash ? m.period.confirmedIncomeCents : null)
                }}</strong>
              </button>
              <button @click="act('expenses')">
                <span><i>↘</i> {{ w('spent') }}</span
                ><strong>{{ money(m.period.hasCash ? m.period.paidExpenseCents : null) }}</strong>
              </button>
            </div>
            <p v-if="m.period.unconverted.length" class="et-note">{{ w('unknown') }}</p>
          </template>
          <JourneyCalendar
            v-if="view === 'journey'"
            :days="m.month.days"
            :selected="m.date"
            :today="m.today"
            :hidden="m.hidden"
            :journals="m.journals"
            :media="m.media"
            :money="money"
            @date="act('date', $event)"
          />
        </section>
        <slot name="priority" />
        <template v-if="view === 'finances'">
          <GoalLine :goal="m.goal" :money="money" :hidden="m.hidden" @open="act('goals')" />
          <div class="et-section et-budget">
            <button class="et-row" @click="act('budget')">
              <b>{{ w('budget') }}</b
              ><span
                >{{ m.budget == null ? w('add') : money(m.budget) }} <Glyph name="right" :size="17"
              /></span>
            </button>
            <p v-if="m.budget != null" class="et-note">
              {{ w('remaining') }} · {{ money(m.budget - m.week.spent) }}
            </p>
            <button
              class="et-row"
              v-if="m.period.plannedExpenseCents || m.period.receivable.totalCents"
              @click="act('ledger')"
            >
              <span>{{ w('due') }} {{ money(m.period.plannedExpenseCents) }}</span
              ><span>{{ w('pending') }} {{ money(m.period.receivable.totalCents) }}</span>
            </button>
          </div>
        </template>
        <slot name="primary" />
      </section>
      <section class="et-side-col">
        <HomeDisclosure
          v-if="view !== 'finances'"
          class="et-timeline"
          :data-today="view === 'dashboard' ? 'timeline' : undefined"
          :fixed="view !== 'dashboard'"
          :expanded="layout.expanded('timeline')"
          @toggle="layout.toggle('timeline')"
          :title="
            view === 'dashboard'
              ? w('timeline')
              : dateText(m.date, { month: 'long', day: 'numeric', weekday: 'short' })
          "
        >
          <template #action>
            <button type="button" class="et-link" @click="act('diary')">
              <Glyph name="diary" :size="18" />{{ w('diary') }}
            </button>
          </template>
          <template #summary>
            <template v-if="nextShift"
              >{{ w(nextShift.label) }} · {{ nextShift.shift.startTime }} –
              {{ nextShift.shift.endTime }}</template
            >
            <template v-else>{{ t('home.records', { count: m.events.length }) }}</template>
          </template>
          <div class="et-empty" v-if="!m.events.length && !m.journal && !m.featured">
            <Glyph
              :name="
                {
                  classic: 'calendar',
                  passport: 'pin',
                  minimal: 'income',
                  adventure: 'journey',
                  rpg: 'goal',
                }[variant]
              "
              :size="30"
            />
            <b>{{ view === 'dashboard' && m.date === m.today ? t('home.empty') : w('emptyDay') }}</b
            ><span>{{ w('first') }}</span>
            <div class="et-actions">
              <button class="et-primary" @click="act('shift')">{{ w('shift') }}</button
              ><button class="et-secondary" @click="act('expense')">{{ w('expense') }}</button>
            </div>
          </div>
          <div :id="rowsId">
            <div
              v-for="row in rows"
              :key="row.key"
              class="et-event"
              :class="{ 'is-done': row.done }"
            >
              <time>{{ row.time || '—' }}</time><i class="et-dot"></i>
              <button v-if="row.shift" class="et-event-action" @click="act('shift', row.shift)">
                <span class="et-token"><Glyph :name="row.icon" :size="20" /></span>
                <span class="et-event-body"
                  ><b
                    >{{ w(row.label)
                    }}<template v-if="row.shift.jobName"> · {{ row.shift.jobName }}</template></b
                  >
                  <small
                    >{{ row.shift.startTime }} – {{ row.shift.endTime }} ·
                    {{ row.confirmed ? w('verifiedShift') : w('awaitHours') }}</small
                  >
                </span>
                <Glyph :name="row.confirmed ? 'check' : 'right'" :size="18" />
              </button>
              <button v-else class="et-event-action" @click="act('item', row.item)">
                <span class="et-token"><Glyph :name="row.icon" :size="20" /></span>
                <span class="et-event-body"
                  ><b>{{ title(row.item) }}</b
                  ><small v-if="!row.done">{{
                    w(row.item.kind === 'EXPENSE' ? 'due' : 'pending')
                  }}</small></span
                >
                <strong :class="{ 'et-out': row.item.kind === 'EXPENSE' }">{{
                  formatItem(row.item)
                }}</strong>
              </button>
              <button
                v-if="row.shift && row.done && !row.confirmed"
                class="et-confirm et-secondary"
                @click="act('confirm', row.shift)"
              >
                {{ w('confirmHours') }} <Glyph name="check" :size="17" />
              </button>
            </div>
          </div>

          <button v-if="m.journal || m.featured" class="et-memory" @click="act('diary')">
            <span v-if="m.featured && !m.hidden" class="et-photo"
              ><img :src="m.featured.thumbnailUrl" alt=""
            /></span>
            <Glyph v-else name="journey" :size="26" />
            <span
              ><small v-if="m.journal?.mood">{{ t('today.moods.' + m.journal.mood) }}</small
              ><b>{{ (!m.hidden && m.journal?.excerpt) || w('memory') }}</b></span
            ><Glyph name="right" :size="17" />
          </button>
          <button
            v-if="
              view === 'dashboard' &&
              m.upcoming &&
              !m.events.some((row) => row.shift?.id === m.upcoming.id)
            "
            class="et-row"
            @click="act('shift', m.upcoming)"
          >
            <span><Glyph name="clock" />{{ w('nextShift') }}</span
            ><b>{{ dateText(m.upcoming.workDate) }} · {{ m.upcoming.startTime }}</b>
          </button>
        </HomeDisclosure>
        <template v-else>
          <section class="et-section">
            <div class="et-section-head">
              <h2>{{ w('recent') }}</h2>
              <button @click="act('ledger')">
                {{ w('details') }} <Glyph name="right" :size="16" />
              </button>
            </div>
            <p v-if="!m.period.items.length" class="et-note">{{ w('noMoney') }}</p>
            <button
              class="et-row et-transaction"
              v-for="item in m.period.items.slice(0, 6)"
              :key="item.key"
              @click="act('item', item)"
            >
              <span class="et-token"
                ><Glyph
                  :name="
                    item.category === 'COFFEE'
                      ? 'coffee'
                      : item.kind === 'INCOME'
                        ? 'income'
                        : 'expense'
                  "
                  :size="20"
              /></span>
              <span class="et-event-body"
                ><b>{{ title(item) }}</b
                ><small
                  >{{ dateText(item.date) }}
                  {{
                    item.basis === 'PLANNED' ? w(item.kind === 'EXPENSE' ? 'due' : 'pending') : ''
                  }}</small
                ></span
              >
              <strong :class="{ 'et-out': item.kind === 'EXPENSE' }">{{ formatItem(item) }}</strong>
            </button>
            <div class="et-actions">
              <button class="et-secondary" @click="act('expenses')">{{ w('expense') }}</button
              ><button class="et-secondary" @click="act('trips')">{{ w('trips') }}</button
              ><button class="et-secondary" @click="act('income')">{{ w('income') }}</button>
            </div>
          </section>
        </template>
        <TodayCards
          v-if="view === 'dashboard'"
          :layout="layout"
          :model="m"
          :money="money"
          :preview="preview"
          @action="act"
        >
          <button
            v-if="layout.expanded('timeline') && m.events.length > 3"
            class="et-link expand-events"
            type="button"
            :aria-expanded="allEvents"
            :aria-controls="rowsId"
            @click="allEvents = !allEvents"
          >
            {{ allEvents ? t('home.less') : t('home.all', { count: m.events.length }) }}
            <Glyph
              name="right"
              :size="16"
              :style="{ transform: allEvents ? 'rotate(-90deg)' : 'rotate(90deg)' }"
            />
          </button>
        </TodayCards>
        <slot />
      </section>
    </div>
  </div>
</template>
<style scoped>
.expand-events {
  min-width: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
}
</style>
