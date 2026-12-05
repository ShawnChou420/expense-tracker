<script setup>
// 訪客的存款目標試算：選預設目標或自訂，輸入目標與現有存款，用每週預估結餘推算達成日期。
// 按「儲存」後存進這台裝置（與首頁存款目標同一格式，登入時可匯入）；不是正式紀錄。
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { SAVING_GOAL_PRESETS, projectSavingGoal } from '../../domain/guestPlanner.js'
import { dollarsToCents } from '../../domain/money.js'
import { formatFullDate } from '../../i18n/format.js'

const props = defineProps({
  today: { type: String, required: true },
  /** 試算的每週結餘（稅後示意），可為負 */
  weeklyBalanceCents: { type: Number, required: true },
  /** 已儲存的目標（首頁存款目標格式） */
  goal: { type: Object, default: null },
  formatMoney: { type: Function, required: true },
})
const emit = defineEmits(['save'])
const { t } = useI18n()

// 已儲存的目標：名稱與某個預設目標相同時選回那個預設，否則是自訂
const presetId = ref(
  props.goal
    ? (SAVING_GOAL_PRESETS.find((item) => item.id !== 'custom' && t(`life.goal.presets.${item.id}`) === props.goal?.name)?.id ?? 'custom')
    : 'car',
)
const name = ref(props.goal?.name ?? '')
const targetText = ref(props.goal ? (props.goal.targetCents / 100).toFixed(0) : String(SAVING_GOAL_PRESETS[0].targetCents / 100))
const currentText = ref(props.goal ? (props.goal.initialCents / 100).toFixed(0) : '0')
const nameError = ref(false)

function choosePreset(/** @type {string} */ id) {
  presetId.value = id
  const preset = SAVING_GOAL_PRESETS.find((item) => item.id === id)
  if (preset && preset.targetCents > 0) targetText.value = String(preset.targetCents / 100)
  name.value = id === 'custom' ? '' : t(`life.goal.presets.${id}`)
  nameError.value = false
}
if (!props.goal) name.value = t('life.goal.presets.car')

const targetCents = computed(() => dollarsToCents(targetText.value) ?? 0)
const currentCents = computed(() => dollarsToCents(currentText.value) ?? 0)
const projection = computed(() =>
  projectSavingGoal(
    { targetCents: targetCents.value, currentCents: currentCents.value, weeklySavingCents: props.weeklyBalanceCents },
    props.today,
  ),
)
const dirty = computed(
  () =>
    !props.goal ||
    props.goal.name !== name.value.trim() ||
    props.goal.targetCents !== targetCents.value ||
    props.goal.initialCents !== currentCents.value,
)

function save() {
  nameError.value = !name.value.trim()
  if (nameError.value || projection.value.status === 'invalid') return
  emit('save', {
    name: name.value.trim(),
    targetCents: targetCents.value,
    initialCents: currentCents.value,
    startDate: props.goal?.startDate ?? props.today,
    endDate: null,
  })
}
</script>

<template>
  <section class="goal-planner" aria-labelledby="goal-planner-title">
    <h2 id="goal-planner-title">{{ t('life.goal.title') }}</h2>
    <div class="goal-planner__presets" role="group" :aria-label="t('life.goal.presetsAria')">
      <button
        v-for="preset in SAVING_GOAL_PRESETS"
        :key="preset.id"
        type="button"
        class="goal-planner__chip"
        :aria-pressed="presetId === preset.id"
        @click="choosePreset(preset.id)"
      >
        {{ t(`life.goal.presets.${preset.id}`) }}
      </button>
    </div>
    <label class="goal-planner__field">
      <span>{{ t('life.goal.name') }}</span>
      <input v-model="name" type="text" maxlength="60" class="goal-planner__input" :aria-invalid="nameError" />
    </label>
    <div class="goal-planner__row">
      <label class="goal-planner__field">
        <span>{{ t('life.goal.target') }}</span>
        <input v-model="targetText" inputmode="decimal" class="goal-planner__input" />
      </label>
      <label class="goal-planner__field">
        <span>{{ t('life.goal.current') }}</span>
        <input v-model="currentText" inputmode="decimal" class="goal-planner__input" />
      </label>
    </div>
    <p class="goal-planner__weekly">
      {{ t('life.goal.weeklySaving', { amount: formatMoney(weeklyBalanceCents) }) }}
    </p>
    <div class="goal-planner__result" aria-live="polite">
      <template v-if="projection.status === 'on-track'">
        <strong>{{ projection.date ? t('life.goal.eta', { date: formatFullDate(projection.date) }) : t('life.goal.tooLong') }}</strong>
        <span>{{ t('life.goal.weeks', { weeks: projection.weeks, amount: formatMoney(projection.remainingCents) }) }}</span>
      </template>
      <template v-else-if="projection.status === 'reached'">
        <strong class="is-positive">{{ t('life.goal.reached') }}</strong>
      </template>
      <template v-else-if="projection.status === 'no-surplus'">
        <strong class="is-warning">{{ t('life.goal.noSurplus') }}</strong>
        <span>{{ t('life.goal.noSurplusHint') }}</span>
      </template>
      <template v-else>
        <span>{{ t('life.goal.invalid') }}</span>
      </template>
      <div
        v-if="projection.status !== 'invalid'"
        class="goal-planner__bar"
        role="progressbar"
        :aria-valuenow="projection.percent"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-label="t('life.goal.progressAria')"
      >
        <i :style="{ width: `${projection.percent}%` }"></i>
      </div>
    </div>
    <van-button type="primary" plain round block :disabled="!dirty || projection.status === 'invalid'" @click="save">
      {{ goal && !dirty ? t('life.goal.savedOnDevice') : t('life.goal.save') }}
    </van-button>
  </section>
</template>

<style scoped>
.goal-planner {
  display: grid;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-large);
  background: var(--color-surface);
}
.goal-planner h2 {
  margin: 0;
  color: var(--color-heading);
  font-size: 18px;
}
.goal-planner__presets {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.goal-planner__chip {
  min-height: 36px;
  padding: 0 12px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-surface);
  color: var(--color-heading);
  font: inherit;
  font-size: 14px;
  cursor: pointer;
}
.goal-planner__chip[aria-pressed='true'] {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-weight: 700;
}
.goal-planner__row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.goal-planner__field {
  display: grid;
  gap: 4px;
  min-width: 0;
  color: var(--color-muted);
  font-size: var(--font-caption);
}
.goal-planner__input {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-height: var(--touch-target);
  padding: 0 10px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-small);
  color: var(--color-heading);
  font: inherit;
  font-size: 15px;
}
.goal-planner__input[aria-invalid='true'] {
  border-color: var(--color-danger);
}
.goal-planner__weekly {
  margin: 0;
  color: var(--color-muted);
  font-size: var(--font-caption);
}
.goal-planner__result {
  display: grid;
  gap: 4px;
  padding: 12px;
  border-radius: var(--radius-medium);
  background: var(--color-life-bg);
}
.goal-planner__result strong {
  color: var(--color-heading);
  font-size: 16px;
}
.goal-planner__result strong.is-positive {
  color: var(--color-income);
}
.goal-planner__result strong.is-warning {
  color: var(--color-pending);
}
.goal-planner__result span {
  color: var(--color-muted);
  font-size: 13px;
}
.goal-planner__bar {
  height: 6px;
  margin-top: 4px;
  border-radius: 999px;
  background: var(--color-accent-soft);
  overflow: hidden;
}
.goal-planner__bar i {
  display: block;
  height: 100%;
  background: var(--color-income);
}
</style>
