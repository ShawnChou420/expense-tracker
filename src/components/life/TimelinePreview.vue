<script setup>
// 最近生活時間軸（最多三天）。demo＝訪客首頁的固定範例，一律標示 Demo，不含任何真實資料。
// 照片上傳尚未開放（MEDIA_UPLOAD_ENABLED=false），範例的照片拼貼只是色塊示意。
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatDateLabel } from '../../i18n/format.js'
import { MOODS } from '../../domain/today.js'

const props = defineProps({
  /** @type {import('vue').PropType<Array<import('../../domain/lifeJourney.js').TimelineDay & { title?: string, tiles?: number, milestone?: string }>>} */
  days: { type: Array, required: true },
  money: { type: Function, required: true },
  demo: Boolean,
  loading: Boolean,
  failed: Boolean,
})
const emit = defineEmits(['write-first', 'retry'])
const { t, locale } = useI18n()
const moodEmoji = (/** @type {string | null} */ mood) => MOODS.find((item) => item.value === mood)?.emoji ?? ''
const labels = computed(() => {
  void locale.value
  return Object.fromEntries(props.days.map((day) => [day.date, props.demo ? '' : formatDateLabel(day.date)]))
})
</script>

<template>
  <section class="life-timeline" aria-labelledby="life-timeline-title">
    <div class="life-timeline__head">
      <h2 id="life-timeline-title">{{ demo ? t('life.timeline.demoTitle') : t('life.timeline.title') }}</h2>
      <span v-if="demo" class="life-timeline__demo">Demo</span>
    </div>
    <p v-if="demo" class="life-timeline__note">{{ t('life.timeline.demoNote') }}</p>
    <p v-if="loading && !days.length" class="life-timeline__note">{{ t('common.loading') }}</p>
    <div v-else-if="failed && !days.length" class="life-timeline__empty">
      <p>{{ t('life.timeline.loadFailed') }}</p>
      <button type="button" class="life-timeline__link" @click="emit('retry')">{{ t('common.retry') }}</button>
    </div>
    <div v-else-if="!days.length" class="life-timeline__empty">
      <p>{{ t('life.timeline.empty') }}</p>
      <button type="button" class="life-timeline__link" @click="emit('write-first')">{{ t('life.timeline.writeFirst') }}</button>
    </div>
    <ol v-else class="life-timeline__list">
      <li v-for="day in days" :key="day.date" class="life-day">
        <div class="life-day__meta">
          <strong v-if="day.dayNumber">{{ t('life.dayN', { day: day.dayNumber }) }}</strong>
          <span>{{ demo ? day.title : labels[day.date] }}</span>
          <span v-if="day.mood" class="life-day__mood" :aria-label="t(`today.moods.${day.mood}`)">{{ moodEmoji(day.mood) }}</span>
        </div>
        <div v-if="day.tiles" class="life-day__collage" :class="`life-day__collage--${Math.min(day.tiles, 4)}`" aria-hidden="true">
          <i v-for="index in Math.min(day.tiles, 3)" :key="index"></i>
          <b v-if="day.tiles > 3">+{{ day.tiles - 3 }}</b>
        </div>
        <p v-if="day.excerpt" class="life-day__excerpt">{{ day.excerpt }}</p>
        <p v-if="day.milestone" class="life-day__milestone">{{ day.milestone }}</p>
        <p v-if="day.hasMoney" class="life-day__money">
          <span>{{ t('life.timeline.income') }} {{ money(day.incomeCents) }}</span>
          <span>{{ t('life.timeline.expense') }} {{ money(day.expenseCents) }}</span>
          <span :class="day.balanceCents < 0 ? 'is-negative' : 'is-positive'">{{ t('life.timeline.balance') }} {{ money(day.balanceCents) }}</span>
        </p>
        <p v-if="day.shiftCount" class="life-day__shift">
          {{ t('life.timeline.shifts', { count: day.shiftCount }) }}
          <template v-if="day.estimatedGrossCents > 0">· {{ t('life.timeline.estimatedGross', { amount: money(day.estimatedGrossCents) }) }}</template>
        </p>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.life-timeline {
  display: grid;
  gap: 10px;
}
.life-timeline__head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.life-timeline h2 {
  margin: 0;
  color: var(--color-heading);
  font-size: var(--font-section);
}
.life-timeline__demo {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--color-accent-soft);
  color: var(--color-accent);
  font-size: 12px;
  font-weight: 700;
}
.life-timeline__note {
  margin: -4px 0 0;
  color: var(--color-muted);
  font-size: var(--font-caption);
}
.life-timeline__empty {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 12px;
  padding: 12px 14px;
  border-radius: var(--radius-medium);
  background: var(--color-life-bg);
}
.life-timeline__empty p {
  margin: 0;
  color: var(--color-muted);
  font-size: 14px;
}
.life-timeline__link {
  min-height: var(--touch-target);
  border: 0;
  background: none;
  color: var(--color-primary);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}
.life-timeline__list {
  display: grid;
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}
.life-day {
  display: grid;
  gap: 6px;
  padding: 12px 0 12px 16px;
  border-left: 2px solid var(--color-accent-soft);
  position: relative;
}
.life-day::before {
  content: '';
  position: absolute;
  top: 17px;
  left: -5px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--color-accent);
}
.life-day__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 8px;
  color: var(--color-muted);
  font-size: var(--font-caption);
}
.life-day__meta strong {
  color: var(--color-accent);
  font-size: 14px;
}
.life-day__mood {
  font-size: 16px;
}
.life-day__collage {
  display: grid;
  gap: 4px;
  height: 120px;
  border-radius: var(--radius-small);
  overflow: hidden;
  position: relative;
}
.life-day__collage i {
  display: block;
  background: linear-gradient(160deg, #e6d8bf, #cdb895);
}
.life-day__collage i:nth-child(2) {
  background: linear-gradient(160deg, #c9d9e4, #a7bfd0);
}
.life-day__collage i:nth-child(3) {
  background: linear-gradient(160deg, #d6e3cf, #b4c9a8);
}
.life-day__collage--2 {
  grid-template-columns: 1fr 1fr;
}
.life-day__collage--3,
.life-day__collage--4 {
  grid-template-columns: 2fr 1fr;
  grid-template-rows: 1fr 1fr;
}
.life-day__collage--3 i:first-child,
.life-day__collage--4 i:first-child {
  grid-row: span 2;
}
.life-day__collage b {
  position: absolute;
  right: 0;
  bottom: 0;
  width: calc(33.3% - 2px);
  height: calc(50% - 2px);
  display: grid;
  place-items: center;
  background: rgb(23 33 43 / 45%);
  color: #fff;
  font-size: 15px;
}
.life-day__excerpt {
  margin: 0;
  color: var(--color-heading);
  font-size: 14px;
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.life-day__milestone {
  margin: 0;
  color: var(--color-accent);
  font-size: 13px;
  font-weight: 700;
}
.life-day__money,
.life-day__shift {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 12px;
  margin: 0;
  color: var(--color-muted);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.life-day__money .is-positive {
  color: var(--color-income);
}
.life-day__money .is-negative {
  color: var(--color-expense);
}
</style>
