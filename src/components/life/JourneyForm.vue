<script setup>
// 澳洲旅程設定（選填）：抵澳日期、目前城市、預計離澳日期、生活目標。不需要 GPS，全部可留白。
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { JOURNEY_GOALS, MAX_CITY_LENGTH, normalizeJourney } from '../../domain/lifeJourney.js'

const props = defineProps({
  initial: { type: Object, default: null },
  saving: Boolean,
})
const emit = defineEmits(['save', 'cancel'])
const { t } = useI18n()
const arrivalDate = ref(props.initial?.arrivalDate ?? '')
const departureDate = ref(props.initial?.departureDate ?? '')
const currentCity = ref(props.initial?.currentCity ?? '')
const goals = ref(/** @type {string[]} */ ([...(props.initial?.goals ?? [])]))
const dateError = ref(false)

function toggleGoal(/** @type {string} */ goal) {
  goals.value = goals.value.includes(goal) ? goals.value.filter((item) => item !== goal) : [...goals.value, goal]
}
function submit() {
  dateError.value = Boolean(arrivalDate.value && departureDate.value && departureDate.value < arrivalDate.value)
  if (dateError.value) return
  emit(
    'save',
    normalizeJourney({
      arrivalDate: arrivalDate.value,
      departureDate: departureDate.value,
      currentCity: currentCity.value,
      goals: goals.value,
    }),
  )
}
</script>

<template>
  <form class="journey-form" @submit.prevent="submit">
    <div class="journey-form__dates">
      <label class="journey-form__field">
        <span>{{ t('life.journey.arrivalDate') }}</span>
        <input v-model="arrivalDate" type="date" class="journey-form__input" />
      </label>
      <label class="journey-form__field">
        <span>{{ t('life.journey.departureDate') }}</span>
        <input v-model="departureDate" type="date" class="journey-form__input" :aria-invalid="dateError" />
      </label>
    </div>
    <p v-if="dateError" class="journey-form__error" role="alert">{{ t('life.journey.dateError') }}</p>
    <label class="journey-form__field">
      <span>{{ t('life.journey.city') }}</span>
      <input
        v-model="currentCity"
        type="text"
        class="journey-form__input"
        :maxlength="MAX_CITY_LENGTH"
        :placeholder="t('life.journey.cityPlaceholder')"
        autocomplete="address-level2"
      />
    </label>
    <fieldset class="journey-form__goals">
      <legend>{{ t('life.journey.goals') }}</legend>
      <button
        v-for="goal in JOURNEY_GOALS"
        :key="goal"
        type="button"
        class="journey-form__chip"
        :aria-pressed="goals.includes(goal)"
        @click="toggleGoal(goal)"
      >
        {{ t(`life.journey.goal.${goal}`) }}
      </button>
    </fieldset>
    <p class="journey-form__note">{{ t('life.journey.optionalNote') }}</p>
    <div class="journey-form__actions">
      <van-button type="primary" round block native-type="submit" :loading="saving">{{ t('common.save') }}</van-button>
      <button type="button" class="journey-form__cancel" @click="emit('cancel')">{{ t('common.cancel') }}</button>
    </div>
  </form>
</template>

<style scoped>
.journey-form {
  display: grid;
  gap: 12px;
}
.journey-form__dates {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.journey-form__field {
  display: grid;
  gap: 4px;
  min-width: 0;
  color: var(--color-muted);
  font-size: var(--font-caption);
}
.journey-form__input {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-height: var(--touch-target);
  padding: 0 10px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-small);
  background: var(--color-surface);
  color: var(--color-heading);
  font: inherit;
  font-size: 15px;
}
.journey-form__error {
  margin: 0;
  color: var(--color-danger);
  font-size: var(--font-caption);
}
.journey-form__goals {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 0;
  padding: 0;
  border: 0;
}
.journey-form__goals legend {
  margin-bottom: 6px;
  color: var(--color-muted);
  font-size: var(--font-caption);
}
.journey-form__chip {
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
.journey-form__chip[aria-pressed='true'] {
  border-color: var(--color-accent);
  background: var(--color-accent-soft);
  color: var(--color-accent);
  font-weight: 700;
}
.journey-form__note {
  margin: 0;
  color: var(--color-muted);
  font-size: var(--font-caption);
}
.journey-form__actions {
  display: grid;
  gap: 4px;
}
.journey-form__cancel {
  min-height: var(--touch-target);
  border: 0;
  background: none;
  color: var(--color-muted);
  font: inherit;
  font-size: 14px;
  cursor: pointer;
}
</style>
