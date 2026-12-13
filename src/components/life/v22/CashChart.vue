<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useWords } from './words.js'
const props = defineProps({ days: Array, selected: String, hidden: Boolean, money: Function })
const emit = defineEmits(['date'])
const w = useWords()
const { locale } = useI18n()
const maximum = computed(() =>
  Math.max(1, ...props.days.map((day) => Math.max(day.income, day.spent))),
)
const label = (date, short) =>
  new Date(date + 'T12:00:00Z').toLocaleDateString(
    locale.value,
    short
      ? { weekday: 'narrow', timeZone: 'UTC' }
      : { month: 'short', day: 'numeric', timeZone: 'UTC' },
  )
const height = (n) => (props.hidden ? '0%' : Math.round((100 * n) / maximum.value) + '%')
const monthly = computed(() => props.days.length > 7)
const current = computed(() => props.days.find((day) => day.date === props.selected))
</script>
<template>
  <div class="et-chart" :class="{ 'is-month': monthly }">
    <button
      v-for="day in days"
      :key="day.date"
      @click="emit('date', day.date)"
      :aria-pressed="day.date === selected"
      :aria-label="
        label(day.date, false) +
        ' ' +
        w('deposits') +
        ' ' +
        money(day.income) +
        ' ' +
        w('spent') +
        ' ' +
        money(day.spent)
      "
    >
      <span class="et-bars"
        ><i :style="{ height: height(day.income) }"></i
        ><i :style="{ height: height(day.spent) }"></i
      ></span>
      <small>{{
        !monthly
          ? label(day.date, true)
          : Number(day.date.slice(-2)) % 5 === 0
            ? Number(day.date.slice(-2))
            : ''
      }}</small>
    </button>
  </div>
  <p v-if="current?.count" class="et-chart-key" aria-live="polite">
    {{ label(selected, false) }} · ↑ {{ money(current.income) }} · ↓ {{ money(current.spent) }}
  </p>
</template>
