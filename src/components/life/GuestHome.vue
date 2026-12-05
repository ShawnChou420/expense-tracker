<script setup>
// 訪客首頁（3.0）：A＝首次訪客（Hero＋試算＋存款目標＋旅程＋Timeline Demo），
// B＝已個人化訪客（先顯示我的計畫摘要與「已保存在這台裝置」，不再顯示首次 Hero）。
// 全部只存在這台裝置；登入或註冊後經使用者同意匯入帳號。
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { showConfirmDialog } from 'vant'
import QuickPayEstimator from '../QuickPayEstimator.vue'
import SavingGoalPlanner from './SavingGoalPlanner.vue'
import JourneyForm from './JourneyForm.vue'
import TimelinePreview from './TimelinePreview.vue'
import { useGuestEstimate } from '../../composables/useGuestEstimate.js'
import { guestDraftStore } from '../../services/guestDraftStore.js'
import { track } from '../../services/analytics.js'
import { projectSavingGoal, summarizePlanner } from '../../domain/guestPlanner.js'
import { getJourneyDay } from '../../domain/lifeJourney.js'
import { formatFullDate } from '../../i18n/format.js'
import { dashboardSettingsRepository } from '../../repositories/inMemoryDashboardSettingsRepository.js'

const props = defineProps({
  state: { type: String, required: true },
  payReady: Boolean,
  today: { type: String, required: true },
})
const emit = defineEmits(['start', 'import-payslip', 'login', 'signup', 'use-living-budget', 'cleared'])
const { t } = useI18n()
const { state: plannerInput } = useGuestEstimate()
const draft = guestDraftStore.draft
const planner = computed(() => summarizePlanner(plannerInput.value, props.today))
const goal = computed(() => draft.value?.savingGoal ?? null)
const journey = computed(() => draft.value?.journey ?? null)
const journeyDay = computed(() => getJourneyDay(journey.value?.arrivalDate, props.today))
const goalProjection = computed(() =>
  goal.value
    ? projectSavingGoal(
        { targetCents: goal.value.targetCents, currentCents: goal.value.initialCents, weeklySavingCents: planner.value.weeklyBalanceCents },
        props.today,
      )
    : null,
)
const formatMoney = (/** @type {number} */ cents) => {
  const text = `A$${(Math.abs(cents) / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  return cents < 0 ? `−${text}` : text
}

// 這次開啟才完成的設定：在該區塊下方顯示「保存我的生活計畫」（不跳彈窗）
const savedNow = ref(/** @type {Set<'goal' | 'journey'>} */ (new Set()))
async function saveGoal(/** @type {any} */ next) {
  await dashboardSettingsRepository.saveSavingGoal(next)
  savedNow.value = new Set([...savedNow.value, 'goal'])
  track('saving_goal_configured')
}
const journeyOpen = ref(false)
function saveJourney(/** @type {any} */ next) {
  guestDraftStore.update({ journey: next })
  journeyOpen.value = false
  if (next) {
    savedNow.value = new Set([...savedNow.value, 'journey'])
    track('journey_configured')
  }
}
function signup(/** @type {string} */ source) {
  track('signup_cta_clicked', { source, state: props.state })
  emit('signup', source)
}
async function clearLocal() {
  try {
    await showConfirmDialog({ title: t('life.guest.clearTitle'), message: t('life.guest.clearMessage') })
  } catch {
    return
  }
  emit('cleared')
}

/** 固定範例，不含任何真實會員資料或照片；照片拼貼只是色塊 */
const demoDays = computed(() => [
  { date: 'demo-3', dayNumber: 32, title: t('life.demo.day3.title'), mood: 'GREAT', excerpt: t('life.demo.day3.excerpt'), tiles: 3, hasMoney: true, incomeCents: 0, expenseCents: 4_850, balanceCents: -4_850, shiftCount: 0, estimatedGrossCents: 0, kind: 'journal' },
  { date: 'demo-2', dayNumber: 31, title: t('life.demo.day2.title'), mood: 'TIRED', excerpt: t('life.demo.day2.excerpt'), tiles: 0, hasMoney: false, incomeCents: 0, expenseCents: 0, balanceCents: 0, shiftCount: 1, estimatedGrossCents: 24_600, kind: 'journal' },
  { date: 'demo-1', dayNumber: 18, title: t('life.demo.day1.title'), mood: 'GREAT', excerpt: '', milestone: t('life.demo.day1.milestone'), tiles: 6, hasMoney: true, incomeCents: 98_000, expenseCents: 3_200, balanceCents: 94_800, shiftCount: 0, estimatedGrossCents: 0, kind: 'journal' },
])
onMounted(() => {
  track('guest_home_view', { state: props.state }, { once: true })
  track('timeline_demo_viewed', {}, { once: true })
})
</script>

<template>
  <div class="guest-home">
    <section v-if="state === 'A'" class="life-hero" aria-labelledby="life-hero-title">
      <span class="life-hero__eyebrow">My Australian Life</span>
      <h1 id="life-hero-title">{{ t('life.hero.title') }}</h1>
      <p>{{ t('life.hero.subtitle') }}</p>
    </section>

    <section v-else class="guest-plan" aria-labelledby="guest-plan-title">
      <span class="life-hero__eyebrow">My Australian Life</span>
      <h1 id="guest-plan-title">{{ t('life.guest.planTitle') }}</h1>
      <dl class="guest-plan__stats">
        <div>
          <dt>{{ t('life.guest.weeklyBalance') }}</dt>
          <dd :class="{ 'is-negative': planner.weeklyBalanceCents < 0 }">{{ formatMoney(planner.weeklyBalanceCents) }}</dd>
        </div>
        <div v-if="goal && goalProjection">
          <dt>{{ goal.name }}</dt>
          <dd>
            <template v-if="goalProjection.status === 'on-track' && goalProjection.date">{{ formatFullDate(goalProjection.date) }}</template>
            <template v-else-if="goalProjection.status === 'reached'">{{ t('life.goal.reachedShort') }}</template>
            <template v-else>{{ t('life.goal.adjustShort') }}</template>
          </dd>
        </div>
        <div v-if="journeyDay.status !== 'unset'">
          <dt>{{ t('life.guest.daysInAu') }}</dt>
          <dd>{{ journeyDay.status === 'in' ? t('life.dayN', { day: journeyDay.day }) : t('life.journey.countdown', { days: journeyDay.daysUntil }) }}</dd>
        </div>
      </dl>
      <div class="guest-plan__device">
        <p>{{ t('life.guest.savedOnDevice') }}</p>
        <small>{{ t('life.guest.deviceCaveat') }}</small>
        <van-button type="primary" round size="small" @click="signup('MANUAL_SIGNUP')">{{ t('life.guest.sync') }}</van-button>
        <button type="button" class="guest-home__link guest-home__link--muted" @click="clearLocal">{{ t('life.guest.clear') }}</button>
      </div>
    </section>

    <QuickPayEstimator
      in-home
      :pay-ready="payReady"
      @use-living-budget="emit('use-living-budget', $event)"
      @start="emit('start')"
      @import-payslip="emit('import-payslip')"
    />

    <SavingGoalPlanner
      :key="goal ? 'saved' : 'new'"
      :today="today"
      :weekly-balance-cents="planner.weeklyBalanceCents"
      :goal="goal"
      :format-money="formatMoney"
      @save="saveGoal"
    />
    <div v-if="savedNow.has('goal')" class="inline-cta">
      <strong>{{ t('life.inlineCta.title') }}</strong>
      <span>{{ t('life.inlineCta.body') }}</span>
      <button type="button" class="guest-home__link" @click="signup('SAVING_GOAL_SAVE')">{{ t('life.inlineCta.action') }}</button>
    </div>

    <section class="guest-journey" aria-labelledby="guest-journey-title">
      <button
        type="button"
        class="guest-journey__toggle"
        :aria-expanded="journeyOpen"
        aria-controls="guest-journey-form"
        @click="journeyOpen = !journeyOpen"
      >
        <span>
          <strong id="guest-journey-title">{{ t('life.journey.setupTitle') }}</strong>
          <small>{{ journey ? (journeyDay.status === 'in' ? t('life.dayN', { day: journeyDay.day }) : journeyDay.status === 'before' ? t('life.journey.countdown', { days: journeyDay.daysUntil }) : t('life.journey.saved')) : t('life.journey.setupHint') }}</small>
        </span>
        <van-icon :name="journeyOpen ? 'arrow-up' : 'arrow-down'" aria-hidden="true" />
      </button>
      <JourneyForm v-if="journeyOpen" id="guest-journey-form" :initial="journey" @save="saveJourney" @cancel="journeyOpen = false" />
    </section>
    <div v-if="savedNow.has('journey')" class="inline-cta">
      <strong>{{ t('life.inlineCta.title') }}</strong>
      <span>{{ t('life.inlineCta.body') }}</span>
      <button type="button" class="guest-home__link" @click="signup('JOURNEY_SAVE')">{{ t('life.inlineCta.action') }}</button>
    </div>

    <TimelinePreview demo :days="demoDays" :money="formatMoney" />

    <section v-if="state === 'A'" class="guest-home__account" aria-label="account">
      <p>{{ t('life.guest.accountPrompt') }}</p>
      <van-button type="primary" round block @click="signup('MANUAL_SIGNUP')">{{ t('life.guest.signupFree') }}</van-button>
      <button type="button" class="guest-home__link" @click="emit('login')">{{ t('life.softSignup.login') }}</button>
    </section>
  </div>
</template>

<style scoped>
.guest-home {
  display: grid;
  gap: 20px;
}
.life-hero,
.guest-plan {
  display: grid;
  gap: 6px;
  padding: 18px 16px;
  border-radius: var(--radius-large);
  background: var(--color-life-bg);
}
.life-hero__eyebrow {
  color: var(--color-accent);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.life-hero h1,
.guest-plan h1 {
  margin: 0;
  color: var(--color-heading);
  font-size: 23px;
  line-height: 1.3;
  text-wrap: balance;
}
.life-hero p {
  margin: 0;
  color: var(--color-muted);
  font-size: 14px;
  line-height: 1.5;
}
.guest-plan__stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(96px, 1fr));
  gap: 10px;
  margin: 6px 0 0;
}
.guest-plan__stats div {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.guest-plan__stats dt {
  color: var(--color-muted);
  font-size: var(--font-caption);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.guest-plan__stats dd {
  margin: 0;
  color: var(--color-income);
  font-size: 16px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.guest-plan__stats dd.is-negative {
  color: var(--color-expense);
}
.guest-plan__device {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  margin-top: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--color-accent-soft);
}
.guest-plan__device p {
  flex-basis: 100%;
  margin: 0;
  color: var(--color-heading);
  font-size: 14px;
  font-weight: 700;
}
.guest-plan__device small {
  flex-basis: 100%;
  color: var(--color-muted);
  font-size: 12px;
}
.guest-home__link {
  min-height: var(--touch-target);
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-primary);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}
.guest-home__link--muted {
  color: var(--color-muted);
  font-weight: 400;
}
.inline-cta {
  display: grid;
  gap: 2px;
  margin-top: -10px;
  padding: 12px 14px;
  border-radius: var(--radius-medium);
  background: var(--color-primary-soft);
}
.inline-cta strong {
  color: var(--color-heading);
  font-size: 14px;
}
.inline-cta span {
  color: var(--color-muted);
  font-size: 13px;
}
.inline-cta .guest-home__link {
  justify-self: start;
}
.guest-journey {
  display: grid;
  gap: 12px;
}
.guest-journey__toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  min-height: 56px;
  padding: 10px 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-large);
  background: var(--color-surface);
  color: var(--color-heading);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.guest-journey__toggle span {
  display: grid;
  gap: 2px;
}
.guest-journey__toggle strong {
  font-size: 15px;
}
.guest-journey__toggle small {
  color: var(--color-muted);
  font-size: 13px;
}
.guest-home__account {
  display: grid;
  gap: 6px;
  justify-items: center;
}
.guest-home__account p {
  margin: 0;
  color: var(--color-muted);
  font-size: 14px;
  text-align: center;
}
</style>
