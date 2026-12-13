<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useWords } from './words.js'
const props = defineProps({
  days: Array,
  selected: String,
  today: String,
  journals: Array,
  media: Array,
  hidden: Boolean,
  money: Function,
})
const emit = defineEmits(['date'])
const { locale, t } = useI18n()
const w = useWords()
const labels = computed(() =>
  Array.from({ length: 7 }, (_, i) =>
    new Date(Date.UTC(2026, 0, 5 + i)).toLocaleDateString(locale.value, {
      weekday: locale.value === 'en-AU' ? 'short' : 'narrow',
      timeZone: 'UTC',
    }),
  ),
)
const offset = computed(() => (new Date(props.days[0]?.date + 'T12:00:00Z').getUTCDay() + 6) % 7)
const moods = computed(() => new Map(props.journals.map((row) => [row.date, row.mood])))
const photoDates = computed(() => new Set(props.media.map((item) => item.date)))
function description(d) {
  return [
    d.date,
    d.work ? w('work') : null,
    d.count ? w('netCash') + ' ' + props.money(d.income - d.spent) : null,
    moods.value.has(d.date) ? w('entries') : null,
    moods.value.get(d.date) ? t('today.moods.' + moods.value.get(d.date)) : null,
    photoDates.value.has(d.date) ? w('photos') : null,
  ]
    .filter(Boolean)
    .join(' · ')
}
</script>
<template>
  <div class="et-calendar">
    <small v-for="(label, i) in labels" :key="i">{{ label }}</small>
    <span v-for="i in offset" :key="'blank' + i"></span>
    <button
      v-for="d in days"
      :key="d.date"
      :data-day="d.date"
      :aria-label="description(d)"
      :aria-pressed="selected === d.date"
      :aria-current="d.date === today ? 'date' : undefined"
      @click="emit('date', d.date)"
    >
      <b>{{ Number(d.date.slice(-2)) }}</b>
      <span class="et-marks">
        <i v-if="d.work"></i><i v-if="d.count" :class="d.income >= d.spent ? 'gain' : 'loss'"></i>
        <i v-if="moods.has(d.date)" class="memory"></i
        ><i v-if="photoDates.has(d.date)" class="image"></i>
      </span>
    </button>
  </div>
  <div class="et-key">
    <span><i></i>{{ w('work') }}</span><span><i class="gain"></i>{{ w('income') }}</span
    ><span><i class="loss"></i>{{ w('expense') }}</span
    ><span><i class="memory"></i>{{ w('entries') }}</span
    ><span><i class="image"></i>{{ w('photos') }}</span>
  </div>
</template>
