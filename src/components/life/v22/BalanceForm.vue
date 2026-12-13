<script setup>
import { computed, ref, watch } from 'vue'
import { dashboardSettingsRepository as repo } from '../../../repositories/inMemoryDashboardSettingsRepository.js'
import {
  toolState,
  toolsRevision,
  today,
  saveTools,
  loadPreferences,
} from '../../../services/lifePreferences.js'
import { amountsHidden } from '../../../services/amountPrivacy.js'
import { toHundredths } from '../../../domain/landing.js'
import { formatAud } from '../../../domain/money.js'
import { useWords } from './words.js'
const w = useWords()
const props = defineProps({ kind: String, settings: Object, goal: Object })
const emit = defineEmits(['busy', 'saved', 'cancel'])
const initial = props.settings.savingGoal || {}
const input = (cents) => (cents == null ? '' : String(cents / 100))
const mode = ref(props.kind === 'goals' ? (initial.targetCents ? 'report' : 'goal') : props.kind)
const budget = ref(input(props.settings.weeklyBudgetCents))
const date = ref(today.value),
  name = ref(initial.name || ''),
  target = ref(input(initial.targetCents)),
  balance = ref(''),
  start = ref(initial.startDate || today.value),
  end = ref(initial.endDate || ''),
  opening = ref(input(initial.initialCents ?? props.goal.balance ?? 0))
const busy = ref(false),
  error = ref(''),
  version = ref(toolsRevision.value)
const rows = computed(() =>
  [...toolState.value.savings].sort((a, b) => b.date.localeCompare(a.date)),
)
const existing = computed(() => rows.value.find((row) => row.date === date.value))
watch(existing, (row) => (balance.value = input(row?.amountCents)), { immediate: true })
watch(mode, () => (error.value = ''))
async function save() {
  if (busy.value) return
  busy.value = true
  emit('busy', true)
  error.value = ''
  try {
    if (mode.value === 'budget') {
      const cents = toHundredths(budget.value, 100000)
      if (budget.value.trim() && !cents) {
        error.value = 'budgetHint'
        return
      }
      const next = await repo.saveWeeklyBudget(cents)
      emit('saved', { weeklyBudgetCents: next })
    } else if (mode.value === 'goal') {
      const targetCents = toHundredths(target.value, 100000000)
      const initialCents = toHundredths(opening.value, 100000000)
      if (
        !name.value.trim() ||
        !targetCents ||
        initialCents == null ||
        !start.value ||
        (end.value && end.value < start.value)
      ) {
        error.value = 'fieldError'
        return
      }
      const saved = await repo.saveSavingGoal({
        name: name.value.trim(),
        targetCents,
        initialCents,
        startDate: start.value,
        endDate: end.value || null,
      })
      emit('saved', { savingGoal: saved })
    } else {
      const raw = balance.value.trim()
      const value = toHundredths(raw.replace(/^-/, ''), 999999999)
      if (!date.value || date.value > today.value || value == null) {
        error.value = 'fieldError'
        return
      }
      const next = { date: date.value, amountCents: raw.startsWith('-') ? -value : value }
      await saveTools(
        { savings: [...rows.value.filter((row) => row.date !== date.value), next] },
        version.value,
      )
      emit('saved', {})
    }
  } catch (err) {
    error.value = err.status === 409 ? 'changed' : 'fail'
  } finally {
    busy.value = false
    emit('busy', false)
  }
}
async function reload() {
  if (await loadPreferences()) {
    version.value = toolsRevision.value
    error.value = ''
  } else error.value = 'fail'
}
</script>
<template>
  <form class="et-stack" @submit.prevent="save">
    <div v-if="kind === 'goals'" class="et-toggle">
      <button
        type="button"
        v-for="id in ['goal', 'report']"
        :key="id"
        :aria-pressed="mode === id"
        @click="mode = id"
      >
        {{ w(id) }}
      </button>
    </div>
    <template v-if="mode === 'budget'">
      <label
        >{{ w('budget') }} · AUD<input
          name="budget"
          inputmode="decimal"
          v-model.trim="budget"
          placeholder="0.00"
      /></label>
      <p class="et-note">{{ w('budgetHint') }}</p>
    </template>
    <template v-else-if="mode === 'goal'">
      <label
        >{{ w('goalName') }}<input name="name" v-model.trim="name" maxlength="60" required
      /></label>
      <div class="et-fields">
        <label
          >{{ w('goalTarget') }} · AUD<input
            name="target"
            inputmode="decimal"
            v-model.trim="target"
            required
        /></label>
        <label
          >{{ w('initial')
          }}<input name="initial" inputmode="decimal" v-model.trim="opening" required
        /></label>
        <label
          >{{ w('start')
          }}<input type="date" name="start" required min="1900-01-01" v-model="start"
        /></label>
        <label>{{ w('end') }}<input type="date" name="end" :min="start" v-model="end" /></label>
      </div>
      <p class="et-note">{{ w('saveNote') }}</p>
    </template>
    <template v-else>
      <p class="et-note">{{ w('saveNote') }}</p>
      <label
        >{{ w('pickDate')
        }}<input name="date" v-model="date" type="date" :max="today" min="1900-01-01" required
      /></label>
      <label
        >{{ w('savings') }} · AUD<input
          name="balance"
          inputmode="decimal"
          v-model.trim="balance"
          required
          placeholder="0.00"
      /></label>
      <p class="et-note">{{ w('sameDay') }}</p>
      <button
        v-for="item in rows.slice(0, 5)"
        type="button"
        :key="item.date"
        class="et-row"
        @click="date = item.date"
      >
        <span>{{ item.date }}</span
        ><b>{{ amountsHidden ? '••••' : formatAud(item.amountCents) }}</b>
      </button>
    </template>
    <p class="et-error" role="alert" v-if="error">
      {{ w(error) }}
      <button type="button" v-if="error === 'changed'" class="et-link" @click="reload">
        {{ w('reset') }}
      </button>
    </p>
    <div class="et-actions">
      <button type="button" class="et-secondary" :disabled="busy" @click="emit('cancel')">
        {{ w('cancel') }}</button
      ><button class="et-primary" :disabled="busy" type="submit">
        {{ w(busy ? 'loading' : 'save') }}
      </button>
    </div>
  </form>
</template>
