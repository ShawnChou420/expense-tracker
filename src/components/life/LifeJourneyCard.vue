<script setup>
// My Australian Journey：在澳天數（抵澳日＝Day 1）、生活紀錄天數、存款目標進度。
// 都是使用者自己的紀錄；沒設定的項目只顯示選填入口，不顯示虛構數字。
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { getJourneyDay } from '../../domain/lifeJourney.js'

const props = defineProps({
  journey: { type: Object, default: null },
  today: { type: String, required: true },
  /** null＝尚未載入或載入失敗：不顯示這一格 */
  recordDays: { type: Number, default: null },
  savingGoal: { type: Object, default: null },
  /** getSavingProgress() 的結果 */
  saving: { type: Object, default: null },
  money: { type: Function, required: true },
})
const emit = defineEmits(['edit-journey', 'edit-goal'])
const { t } = useI18n()
const day = computed(() => getJourneyDay(props.journey?.arrivalDate, props.today))
</script>

<template>
  <section class="journey-card" aria-labelledby="journey-card-title">
    <div class="journey-card__head">
      <h2 id="journey-card-title">{{ t('life.journey.title') }}</h2>
      <button type="button" class="journey-card__edit" :aria-label="t('life.journey.edit')" @click="emit('edit-journey')">
        <van-icon :name="journey ? 'edit' : 'plus'" aria-hidden="true" />
      </button>
    </div>
    <button v-if="day.status === 'unset'" type="button" class="journey-card__setup" @click="emit('edit-journey')">
      {{ t('life.journey.setArrival') }}
    </button>
    <p v-else class="journey-card__day">
      <template v-if="day.status === 'in'">
        <strong>{{ t('life.dayN', { day: day.day }) }}</strong>
        <span>{{ journey?.currentCity ? t('life.journey.inCity', { city: journey.currentCity }) : t('life.journey.inAustralia') }}</span>
      </template>
      <template v-else>
        <strong>{{ t('life.journey.countdown', { days: day.daysUntil }) }}</strong>
        <span>{{ t('life.journey.beforeArrival') }}</span>
      </template>
    </p>
    <dl class="journey-card__stats">
      <div v-if="recordDays !== null">
        <dt>{{ t('life.journey.recordDays') }}</dt>
        <dd>{{ t('life.journey.days', { days: recordDays }) }}</dd>
      </div>
      <div v-if="savingGoal && saving" class="journey-card__goal">
        <dt>{{ savingGoal.name }}</dt>
        <dd>
          {{ money(saving.currentCents) }} / {{ money(savingGoal.targetCents) }}
          <span class="journey-card__percent">{{ t('dashboard.percentDone', { percent: saving.percent }) }}</span>
        </dd>
        <div
          class="journey-card__bar"
          role="progressbar"
          :aria-valuenow="saving.progressPercent"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-label="savingGoal.name"
        >
          <i :style="{ width: `${saving.progressPercent}%` }"></i>
        </div>
        <small>{{ t('dashboard.remaining', { amount: money(saving.remainingCents) }) }}</small>
      </div>
      <div v-else>
        <dt>{{ t('life.journey.savingGoal') }}</dt>
        <dd><button type="button" class="journey-card__link" @click="emit('edit-goal')">{{ t('dashboard.setSavingGoal') }}</button></dd>
      </div>
    </dl>
  </section>
</template>

<style scoped>
.journey-card {
  display: grid;
  gap: 10px;
  padding: 16px;
  border-radius: var(--radius-large);
  background: var(--color-life-bg);
}
.journey-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.journey-card h2 {
  margin: 0;
  color: var(--color-accent);
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.02em;
}
.journey-card__edit {
  display: grid;
  place-items: center;
  width: var(--touch-target);
  height: var(--touch-target);
  margin: -10px -10px -10px 0;
  border: 0;
  background: none;
  color: var(--color-muted);
  font-size: 18px;
  cursor: pointer;
}
.journey-card__setup {
  justify-self: start;
  min-height: var(--touch-target);
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-primary);
  font: inherit;
  font-size: 15px;
  font-weight: 700;
  cursor: pointer;
}
.journey-card__day {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 10px;
  margin: 0;
}
.journey-card__day strong {
  color: var(--color-heading);
  font-size: 28px;
  line-height: 1.1;
}
.journey-card__day span {
  color: var(--color-muted);
  font-size: 14px;
}
.journey-card__stats {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
  gap: 12px;
  margin: 0;
}
.journey-card__stats > div {
  display: grid;
  align-content: start;
  gap: 2px;
  min-width: 0;
}
.journey-card__stats dt {
  color: var(--color-muted);
  font-size: var(--font-caption);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.journey-card__stats dd {
  margin: 0;
  color: var(--color-heading);
  font-size: 15px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.journey-card__stats small {
  color: var(--color-muted);
  font-size: 12px;
}
.journey-card__percent {
  margin-left: 4px;
  color: var(--color-income);
  font-size: 13px;
}
.journey-card__bar {
  height: 6px;
  margin-top: 4px;
  border-radius: 999px;
  background: var(--color-accent-soft);
  overflow: hidden;
}
.journey-card__bar i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--color-income);
}
.journey-card__link {
  min-height: 32px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-primary);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  text-align: left;
}
</style>
