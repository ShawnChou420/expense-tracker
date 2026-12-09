<script setup>
// 訪客首頁：快速試算（時薪 × 每週工時，減房租、生活費）。只是 UI 試算狀態，不寫入任何正式設定、預算或班表。
import { computed, onMounted, ref, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { joinList } from '../i18n/format.js'
import {
  QUICK_ESTIMATE_EXCLUDES,
  QUICK_HOURS,
  QUICK_LIVING,
  QUICK_LOADING,
  QUICK_RATE,
  QUICK_RENT,
  formatQuickHours,
  parseQuickHours,
  parseQuickMoney,
  parseQuickRate,
} from '../domain/quickEstimate.js'
import { useGuestEstimate } from '../composables/useGuestEstimate.js'
import { summarizePlanner } from '../domain/guestPlanner.js'
import { formatLocalDate } from '../domain/date.js'

defineProps({
  // embedded：一般首頁裡展開的試算，不重複顯示大標題與開始設定按鈕
  embedded: { type: Boolean, default: false },
  // 費率已確認後，開始設定改成次要連結（主要行動是「算這一班能賺多少」）
  payReady: { type: Boolean, default: false },
  // inHome：放在訪客首頁（3.0）裡，大標題由首頁 Hero 負責，這裡用小標題、不重複註冊提示
  inHome: { type: Boolean, default: false },
})
const emit = defineEmits(['start', 'import-payslip', 'open-account', 'use-living-budget'])
const { t } = useI18n()
// 與 QUICK_ESTIMATE_EXCLUDES 同順序的翻譯 key
const EXCLUDE_KEYS = ['casualLoading', 'nightLoading', 'weekendHoliday', 'overtime', 'smoko', 'allowances', 'payg']
// 稅額已另列示意，不再列為未含；有填加成時數時，夜班、週末與加班加成已用使用者的時數粗估
const LOADING_KEYS = ['nightLoading', 'weekendHoliday', 'overtime']
const excludesText = computed(() =>
  joinList(
    QUICK_ESTIMATE_EXCLUDES.map((label, index) => ({ label, key: EXCLUDE_KEYS[index] }))
      .filter(({ key }) => key !== 'payg' && !(state.value.loadingHundredths > 0 && LOADING_KEYS.includes(key)))
      .map(({ label, key }) => (key ? t(`guest.excludes.${key}`) : label)),
  ),
)

// 輸入值在模組層級（本次開啟的記憶體），離開首頁再回來仍保留；不寫入預算或帳本
const { wage, defaults, state, reset: resetState } = useGuestEstimate()
// 以整數保存：時薪、房租、生活費 cents，工時 1/100 小時；滑桿與輸入框共用同一個值
// 稅後示意：依所得年度的 WHM 級距（taxSettings），需以 ATO 公告確認；正式薪資仍由班表計算
const planner = computed(() => summarizePlanner(state.value, formatLocalDate(new Date())))
const remainingCents = computed(() => planner.value.weeklyBalanceCents)

const rateText = ref(formatRate(state.value.rateCents))
const hoursText = ref(formatQuickHours(state.value.hoursHundredths))
const rentText = ref(formatRate(state.value.rentCents))
const livingText = ref(formatRate(state.value.livingCents))
const rateError = ref(false)
const hoursError = ref(false)
const rentError = ref(false)
const livingError = ref(false)

function formatRate(/** @type {number} */ cents) {
  return (cents / 100).toFixed(2)
}
function formatMoney(/** @type {number} */ cents) {
  return `A$${(cents / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function onRateSlide(/** @type {number} */ value) {
  state.value = { ...state.value, rateCents: value }
  rateText.value = formatRate(value)
  rateError.value = false
}
function onHoursSlide(/** @type {number} */ value) {
  const loadingHundredths = Math.min(state.value.loadingHundredths ?? 0, value)
  state.value = { ...state.value, hoursHundredths: value, loadingHundredths }
  loadingText.value = formatQuickHours(loadingHundredths)
  hoursText.value = formatQuickHours(value)
  hoursError.value = false
}
function onRentSlide(/** @type {number} */ value) {
  state.value = { ...state.value, rentCents: value }
  rentText.value = formatRate(value)
  rentError.value = false
}
// 加成時數（選填）：夜班、週末或加班的時數與加成比例，計入稅前週薪
const loadingOpen = ref(state.value.loadingHundredths > 0)
const loadingText = ref(formatQuickHours(state.value.loadingHundredths ?? 0))
const loadingError = ref(false)
function commitLoading() {
  const hundredths = parseQuickHours(loadingText.value)
  loadingError.value = hundredths === null
  if (hundredths === null) return
  const capped = Math.min(hundredths, state.value.hoursHundredths)
  state.value = { ...state.value, loadingHundredths: capped }
  loadingText.value = formatQuickHours(capped)
}
function chooseLoadingBp(/** @type {number} */ bp) {
  state.value = { ...state.value, loadingBp: bp }
}
function onLivingSlide(/** @type {number} */ value) {
  state.value = { ...state.value, livingCents: value }
  livingText.value = formatRate(value)
  livingError.value = false
}
function commitRate() {
  const cents = parseQuickRate(rateText.value)
  rateError.value = cents === null
  if (cents !== null) onRateSlide(cents)
}
function commitHours() {
  const hundredths = parseQuickHours(hoursText.value)
  hoursError.value = hundredths === null
  if (hundredths !== null) onHoursSlide(hundredths)
}
function commitRent() {
  const cents = parseQuickMoney(rentText.value, QUICK_RENT)
  rentError.value = cents === null
  if (cents !== null) onRentSlide(cents)
}
function commitLiving() {
  const cents = parseQuickMoney(livingText.value, QUICK_LIVING)
  livingError.value = cents === null
  if (cents !== null) onLivingSlide(cents)
}
function blurOnEnter(/** @type {KeyboardEvent} */ event) {
  if (event.key === 'Enter') /** @type {HTMLInputElement} */ (event.target).blur()
}
function reset() {
  resetState()
  loadingText.value = formatQuickHours(defaults.loadingHundredths)
  loadingError.value = false
  onRateSlide(defaults.rateCents)
  onHoursSlide(defaults.hoursHundredths)
  onRentSlide(defaults.rentCents)
  onLivingSlide(defaults.livingCents)
}
const isDefault = computed(
  () =>
    state.value.rateCents === defaults.rateCents &&
    state.value.hoursHundredths === defaults.hoursHundredths &&
    state.value.rentCents === defaults.rentCents &&
    state.value.livingCents === defaults.livingCents &&
    state.value.loadingHundredths === defaults.loadingHundredths &&
    state.value.loadingBp === defaults.loadingBp,
)
const costsAreExample = computed(
  () => state.value.rentCents === defaults.rentCents && state.value.livingCents === defaults.livingCents,
)
// 無障礙：Vant 滑桿的 aria-valuenow 是內部整數（2644），補上名稱與易讀的值
const rateSlider = ref(/** @type {{ $el?: HTMLElement } | null} */ (null))
const hoursSlider = ref(/** @type {{ $el?: HTMLElement } | null} */ (null))
const rentSlider = ref(/** @type {{ $el?: HTMLElement } | null} */ (null))
const livingSlider = ref(/** @type {{ $el?: HTMLElement } | null} */ (null))
function labelSlider(
  /** @type {{ $el?: HTMLElement } | null} */ slider,
  /** @type {string} */ label,
  /** @type {string} */ valueText,
) {
  const handle = slider?.$el?.querySelector?.('[role="slider"]')
  if (!handle) return
  handle.setAttribute('aria-label', label)
  handle.setAttribute('aria-valuetext', valueText)
}
onMounted(() =>
  watchEffect(() => {
    labelSlider(rateSlider.value, t('guest.hourlyRate'), t('guest.rateAria', { rate: `$${formatRate(state.value.rateCents)}` }))
    labelSlider(hoursSlider.value, t('guest.hoursPerWeek'), t('guest.hoursAria', { hours: formatQuickHours(state.value.hoursHundredths) }))
    labelSlider(rentSlider.value, t('guest.rentPerWeek'), t('guest.weeklyAria', { amount: formatMoney(state.value.rentCents) }))
    labelSlider(livingSlider.value, t('guest.livingPerWeek'), t('guest.weeklyAria', { amount: formatMoney(state.value.livingCents) }))
  }),
)
// 「用這個金額開始記帳」：只有按下才把試算中的生活費設為本週預算；生活費為零時不啟用
const livingZeroHint = ref(false)
function useLivingBudget() {
  livingZeroHint.value = state.value.livingCents <= 0
  if (livingZeroHint.value) return
  emit('use-living-budget', state.value.livingCents)
}
const effectiveLabel = wage.effectiveDate.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$1/$2/$3')
</script>

<template>
  <section class="quick-pay" aria-labelledby="quick-pay-title">
    <h2 v-if="inHome" id="quick-pay-title" class="quick-pay__title quick-pay__title--small">{{ t('life.planner.title') }}</h2>
    <h1 v-else-if="!embedded" id="quick-pay-title" class="quick-pay__title">{{ t('guest.title') }}</h1>
    <h2 v-else id="quick-pay-title" class="quick-pay__title quick-pay__title--small">{{ t('guest.costEstimateTitle') }}</h2>
    <p v-if="!embedded" class="quick-pay__lede">{{ inHome ? t('life.planner.lede') : t('guest.subtitle') }}</p>

    <div class="quick-pay__card">
      <div class="quick-pay__field">
        <div class="quick-pay__row">
          <label for="quick-rate" class="quick-pay__label">{{ t('guest.hourlyRate') }}</label>
          <span class="quick-pay__value">
            A$<input
              id="quick-rate"
              v-model="rateText"
              class="quick-pay__input"
              :class="{ 'is-error': rateError }"
              :style="{ width: `${Math.max(rateText.length, 2) + 1}ch` }"
              inputmode="decimal"
              autocomplete="off"
              enterkeyhint="done"
              aria-describedby="quick-rate-hint"
              @blur="commitRate"
              @keydown="blurOnEnter"
            /><small>{{ t('guest.perHour') }}</small>
          </span>
        </div>
        <van-slider
          ref="rateSlider"
          :model-value="state.rateCents"
          :min="QUICK_RATE.minCents"
          :max="QUICK_RATE.maxCents"
          :step="QUICK_RATE.stepCents"
          bar-height="6px"
          button-size="26px"
          @update:model-value="onRateSlide"
        />
        <p id="quick-rate-hint" class="quick-pay__hint" :class="{ 'is-error': rateError }">
          {{ rateError ? t('guest.rateError') : t('guest.rateHint') }}
        </p>
      </div>

      <div class="quick-pay__field">
        <div class="quick-pay__row">
          <label for="quick-hours" class="quick-pay__label">{{ t('guest.hoursPerWeek') }}</label>
          <span class="quick-pay__value">
            <input
              id="quick-hours"
              v-model="hoursText"
              class="quick-pay__input"
              :class="{ 'is-error': hoursError }"
              :style="{ width: `${Math.max(hoursText.length, 2) + 1}ch` }"
              inputmode="decimal"
              autocomplete="off"
              enterkeyhint="done"
              aria-describedby="quick-hours-hint"
              @blur="commitHours"
              @keydown="blurOnEnter"
            /><small>{{ t('guest.hoursUnit') }}</small>
          </span>
        </div>
        <van-slider
          ref="hoursSlider"
          :model-value="state.hoursHundredths"
          :min="QUICK_HOURS.min"
          :max="QUICK_HOURS.max"
          :step="QUICK_HOURS.step"
          bar-height="6px"
          button-size="26px"
          @update:model-value="onHoursSlide"
        />
        <p id="quick-hours-hint" class="quick-pay__hint" :class="{ 'is-error': hoursError }">
          {{ hoursError ? t('guest.hoursError') : t('guest.hoursHint') }}
        </p>
        <button
          type="button"
          class="quick-pay__link quick-pay__loading-toggle"
          :aria-expanded="loadingOpen"
          aria-controls="quick-loading"
          @click="loadingOpen = !loadingOpen"
        >
          {{ loadingOpen ? t('guest.loading.hide') : t('guest.loading.show') }}
        </button>
        <div v-if="loadingOpen" id="quick-loading" class="quick-pay__loading">
          <div class="quick-pay__row">
            <label for="quick-loading-hours" class="quick-pay__label">{{ t('guest.loading.hours') }}</label>
            <span class="quick-pay__value">
              <input
                id="quick-loading-hours"
                v-model="loadingText"
                class="quick-pay__input"
                :class="{ 'is-error': loadingError }"
                :style="{ width: `${Math.max(loadingText.length, 2) + 1}ch` }"
                inputmode="decimal"
                autocomplete="off"
                enterkeyhint="done"
                aria-describedby="quick-loading-hint"
                @blur="commitLoading"
                @keydown="blurOnEnter"
              /><small>{{ t('guest.hoursUnit') }}</small>
            </span>
          </div>
          <div class="quick-pay__chips" role="radiogroup" :aria-label="t('guest.loading.rate')">
            <button
              v-for="bp in QUICK_LOADING.optionsBp"
              :key="bp"
              type="button"
              role="radio"
              :aria-checked="state.loadingBp === bp"
              :class="{ 'is-selected': state.loadingBp === bp }"
              @click="chooseLoadingBp(bp)"
            >
              {{ t('guest.loading.plusPercent', { percent: bp / 100 }) }}
            </button>
          </div>
          <p id="quick-loading-hint" class="quick-pay__hint" :class="{ 'is-error': loadingError }">
            {{ loadingError ? t('guest.hoursError') : t('guest.loading.hint') }}
          </p>
        </div>
      </div>

      <div class="quick-pay__field">
        <div class="quick-pay__row">
          <label for="quick-rent" class="quick-pay__label">{{ t('guest.rentPerWeek') }}</label>
          <span class="quick-pay__value">
            A$<input
              id="quick-rent"
              v-model="rentText"
              class="quick-pay__input"
              :class="{ 'is-error': rentError }"
              :style="{ width: `${Math.max(rentText.length, 2) + 1}ch` }"
              inputmode="decimal"
              autocomplete="off"
              enterkeyhint="done"
              :aria-invalid="rentError"
              aria-describedby="quick-rent-hint"
              @blur="commitRent"
              @keydown="blurOnEnter"
            /><small>{{ t('guest.perWeek') }}</small>
          </span>
        </div>
        <van-slider
          ref="rentSlider"
          :model-value="state.rentCents"
          :min="QUICK_RENT.minCents"
          :max="QUICK_RENT.maxCents"
          :step="QUICK_RENT.stepCents"
          bar-height="6px"
          button-size="26px"
          @update:model-value="onRentSlide"
        />
        <p id="quick-rent-hint" class="quick-pay__hint" :class="{ 'is-error': rentError }">
          {{ rentError ? t('guest.rentError') : t('guest.costHint', { step: 'A$5' }) }}
        </p>
      </div>

      <div class="quick-pay__field">
        <div class="quick-pay__row">
          <label for="quick-living" class="quick-pay__label">{{ t('guest.livingPerWeek') }}</label>
          <span class="quick-pay__value">
            A$<input
              id="quick-living"
              v-model="livingText"
              class="quick-pay__input"
              :class="{ 'is-error': livingError }"
              :style="{ width: `${Math.max(livingText.length, 2) + 1}ch` }"
              inputmode="decimal"
              autocomplete="off"
              enterkeyhint="done"
              :aria-invalid="livingError"
              aria-describedby="quick-living-hint"
              @blur="commitLiving"
              @keydown="blurOnEnter"
            /><small>{{ t('guest.perWeek') }}</small>
          </span>
        </div>
        <van-slider
          ref="livingSlider"
          :model-value="state.livingCents"
          :min="QUICK_LIVING.minCents"
          :max="QUICK_LIVING.maxCents"
          :step="QUICK_LIVING.stepCents"
          bar-height="6px"
          button-size="26px"
          @update:model-value="onLivingSlide"
        />
        <p id="quick-living-hint" class="quick-pay__hint" :class="{ 'is-error': livingError }">
          {{ livingError ? t('guest.livingError') : t('guest.costHint', { step: 'A$5' }) }}
        </p>
      </div>

      <div class="quick-pay__result" aria-live="polite">
        <span class="quick-pay__result-label">{{ t('guest.estimatedGross') }}</span>
        <strong class="quick-pay__amount">{{ formatMoney(planner.grossCents) }}</strong>
        <button v-if="!isDefault" type="button" class="quick-pay__reset" @click="reset">{{ t('common.reset') }}</button>
      </div>
      <dl class="quick-pay__breakdown" :aria-label="t('guest.breakdown.aria')">
        <div>
          <dt>{{ t('guest.breakdown.base') }}</dt>
          <dd>{{ formatMoney(planner.baseCents) }}</dd>
        </div>
        <div v-if="planner.loadingCents > 0">
          <dt>{{ t('guest.breakdown.loading') }}</dt>
          <dd>+{{ formatMoney(planner.loadingCents) }}</dd>
        </div>
        <div>
          <dt>{{ t('guest.breakdown.tax') }}</dt>
          <dd>−{{ formatMoney(planner.taxCents) }}</dd>
        </div>
        <div class="quick-pay__breakdown-total">
          <dt>{{ t('guest.breakdown.net') }}</dt>
          <dd>{{ formatMoney(planner.netCents) }}</dd>
        </div>
        <div class="quick-pay__breakdown-super">
          <dt>{{ t('guest.breakdown.super') }}</dt>
          <dd>{{ formatMoney(planner.superCents) }}</dd>
        </div>
      </dl>
      <div class="quick-pay__result quick-pay__result--net" aria-live="polite">
        <span class="quick-pay__result-label">
          {{ remainingCents < 0 ? t('guest.weeklyShortfall') : t('guest.weeklyRemaining') }}
        </span>
        <strong class="quick-pay__amount--net" :class="{ 'is-negative': remainingCents < 0 }">
          {{ formatMoney(Math.abs(remainingCents)) }}
        </strong>
        <span class="quick-pay__pretax">{{ t('life.planner.afterTaxTag') }}</span>
        <p class="quick-pay__fine quick-pay__formula">
          {{ t('life.planner.formula', { net: formatMoney(planner.netCents), tax: formatMoney(planner.taxCents), rent: formatMoney(state.rentCents), living: formatMoney(state.livingCents) }) }}
          <template v-if="costsAreExample">{{ t('guest.costExample') }}</template>
        </p>
      </div>
      <dl class="quick-pay__projection">
        <div>
          <dt>{{ t('life.planner.netWeekly') }}</dt>
          <dd class="quick-pay__net-weekly">{{ formatMoney(planner.netCents) }}</dd>
        </div>
        <div>
          <dt>{{ t('life.planner.monthly') }}</dt>
          <dd :class="{ 'is-negative': planner.monthlyBalanceCents < 0 }">{{ planner.monthlyBalanceCents < 0 ? '−' : '' }}{{ formatMoney(Math.abs(planner.monthlyBalanceCents)) }}</dd>
        </div>
        <div>
          <dt>{{ t('life.planner.halfYear') }}</dt>
          <dd :class="{ 'is-negative': planner.halfYearBalanceCents < 0 }">{{ planner.halfYearBalanceCents < 0 ? '−' : '' }}{{ formatMoney(Math.abs(planner.halfYearBalanceCents)) }}</dd>
        </div>
      </dl>
      <p class="quick-pay__fine">{{ t('life.planner.taxFine') }}</p>
      <div class="quick-pay__budget">
        <van-button type="primary" plain block round icon="balance-o" @click="useLivingBudget">
          {{ t('guest.useLivingBudget', { amount: formatMoney(state.livingCents) }) }}
        </van-button>
        <p v-if="livingZeroHint" class="quick-pay__hint is-error" role="alert">{{ t('guest.livingZero') }}</p>
        <p v-else class="quick-pay__hint">{{ t('guest.useLivingBudgetHint') }}</p>
      </div>
      <p class="quick-pay__fine">
        {{ t('guest.estimateFine', { items: excludesText }) }}
      </p>
      <p class="quick-pay__fine">
        {{ t('guest.minimumWageFine', { rate: `$${formatRate(wage.hourlyCents)}`, date: effectiveLabel, basis: t('guest.minimumWageBasis') }) }}
        <a :href="wage.sourceUrl" target="_blank" rel="noopener">Fair Work</a>。
      </p>
    </div>

    <template v-if="!embedded">
      <van-button v-if="!payReady" type="primary" block round class="quick-pay__start" @click="emit('start')">
        {{ t('guest.startScheduling') }}
      </van-button>
      <button v-else type="button" class="quick-pay__link" @click="emit('start')">
        {{ t('guest.setupSchedule') }}
      </button>
      <button v-if="!payReady" type="button" class="quick-pay__link" @click="emit('import-payslip')">
        {{ t('guest.importPayslip') }}
      </button>
      <p v-if="!inHome" class="quick-pay__account">
        {{ t('guest.savePrompt') }}
        <button type="button" class="quick-pay__link quick-pay__link--inline" @click="emit('open-account')">
          {{ t('guest.signUpFree') }}
        </button>
      </p>
    </template>
  </section>
</template>

<style scoped>
.quick-pay {
  display: grid;
  gap: var(--space-row);
}
.quick-pay__title {
  margin: 0;
  color: var(--color-heading);
  font-size: var(--font-title);
  line-height: 1.3;
  text-wrap: balance;
}
.quick-pay__title--small {
  font-size: 18px;
}
.quick-pay__lede {
  margin: -4px 0 0;
  color: var(--color-muted);
  font-size: var(--font-body);
}
.quick-pay__card {
  display: grid;
  gap: 18px;
  padding: 18px 16px 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-large);
  background: var(--color-surface);
}
.quick-pay__field {
  display: grid;
  gap: 12px;
}
.quick-pay__row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.quick-pay__label {
  color: var(--color-heading);
  font-size: 15px;
  font-weight: 700;
}
.quick-pay__value {
  display: inline-flex;
  align-items: baseline;
  gap: 2px;
  color: var(--color-heading);
  font-size: 22px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.quick-pay__value small {
  margin-left: 4px;
  color: var(--color-muted);
  font-size: 13px;
  font-weight: 600;
}
.quick-pay__input {
  min-width: 3ch;
  padding: 2px 4px;
  border: 0;
  border-bottom: 2px dashed var(--color-border);
  border-radius: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.quick-pay__input:focus {
  border-bottom-color: var(--color-primary);
  outline: none;
}
.quick-pay__input.is-error {
  border-bottom-color: var(--color-expense);
}
.quick-pay__hint {
  margin: -4px 0 0;
  color: var(--color-muted);
  font-size: var(--font-caption);
}
.quick-pay__hint.is-error {
  color: var(--color-expense);
  font-weight: 700;
}
.quick-pay__field :deep(.van-slider) {
  margin: 6px 13px;
}
.quick-pay__result {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 10px;
  padding-top: 14px;
  border-top: 1px solid var(--color-border);
}
.quick-pay__result-label {
  flex-basis: 100%;
  color: var(--color-muted);
  font-size: 13px;
  font-weight: 700;
}
.quick-pay__amount,
.quick-pay__amount--net {
  color: var(--color-income);
  font-size: clamp(30px, 9vw, 38px);
  font-weight: 800;
  line-height: 1.1;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
}
.quick-pay__result--net {
  padding-top: 12px;
}
.quick-pay__amount--net.is-negative {
  color: var(--color-expense);
}
.quick-pay__pretax {
  color: var(--color-muted);
  font-size: 13px;
  font-weight: 700;
}
.quick-pay__projection {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin: 0;
}
.quick-pay__projection div {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.quick-pay__projection dt {
  color: var(--color-muted);
  font-size: var(--font-caption);
}
.quick-pay__projection dd {
  margin: 0;
  color: var(--color-heading);
  font-size: 15px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.quick-pay__projection dd.is-negative {
  color: var(--color-expense);
}
.quick-pay__formula {
  flex-basis: 100%;
}
.quick-pay__budget {
  display: grid;
  gap: 8px;
}
.quick-pay__budget .quick-pay__hint {
  margin: 0;
}
.quick-pay__reset {
  margin-left: auto;
  min-height: var(--touch-target);
  padding: 0 4px;
  border: 0;
  background: none;
  color: var(--color-primary);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}
.quick-pay__fine {
  margin: 0;
  color: var(--color-muted);
  font-size: var(--font-caption);
  line-height: 1.6;
}
.quick-pay__fine a {
  color: var(--color-primary);
}
.quick-pay__start {
  margin-top: 4px;
  height: var(--page-button-height);
  font-size: 16px;
  font-weight: 700;
}
.quick-pay__link {
  min-height: var(--touch-target);
  border: 0;
  background: none;
  color: var(--color-primary);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}
.quick-pay__link--inline {
  min-height: 0;
  padding: 0;
}
.quick-pay__account {
  margin: 0;
  color: var(--color-muted);
  font-size: 14px;
  text-align: center;
}
.quick-pay__loading-toggle {
  justify-self: start;
  padding: 0;
  font-size: 13px;
}
.quick-pay__loading {
  display: grid;
  gap: 10px;
  padding: 12px;
  border-radius: 12px;
  background: var(--color-background);
}
.quick-pay__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.quick-pay__chips button {
  min-height: 36px;
  padding: 0 14px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-surface);
  color: var(--color-heading);
  font: inherit;
  font-size: 14px;
  cursor: pointer;
}
.quick-pay__chips button.is-selected {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-weight: 700;
}
.quick-pay__chips button:focus-visible,
.quick-pay__loading-toggle:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}
.quick-pay__breakdown {
  display: grid;
  gap: 6px;
  margin: -6px 0 0;
  font-size: 14px;
}
.quick-pay__breakdown div {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}
.quick-pay__breakdown dt {
  color: var(--color-muted);
}
.quick-pay__breakdown dd {
  margin: 0;
  color: var(--color-heading);
  font-variant-numeric: tabular-nums;
}
.quick-pay__breakdown-total {
  padding-top: 6px;
  border-top: 1px solid var(--color-border);
  font-weight: 700;
}
.quick-pay__breakdown-super dt,
.quick-pay__breakdown-super dd {
  color: var(--color-muted);
  font-size: 13px;
}
</style>
