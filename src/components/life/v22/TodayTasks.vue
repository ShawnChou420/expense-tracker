<script setup>
import { computed, ref, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { todayRepository } from '../../../repositories/todayRepository.js'
import { amountsHidden } from '../../../services/amountPrivacy.js'
import { MOODS, getDayLifeMode } from '../../../domain/today.js'
import { useWords } from './words.js'
import Glyph from './Glyph.vue'
const props = defineProps({ date: String, today: String, mood: String })
const emit = defineEmits(['open', 'changed'])
const { t } = useI18n(),
  w = useWords()
// 與日記卡片同一規則：過去的日子只能查看
const readonly = computed(() => getDayLifeMode(props.date, props.today) === 'past')
const tasks = ref([]),
  busy = ref(false),
  error = ref(false)
async function run(fn) {
  if (busy.value) return
  busy.value = true
  error.value = false
  try {
    await fn()
  } catch {
    error.value = true
  } finally {
    busy.value = false
  }
}
function load() {
  return run(async () => {
    tasks.value = await todayRepository.tasksFor(props.date)
  })
}
function toggle(task) {
  if (readonly.value) return
  return run(async () => {
    const completed = !task.completed
    await todayRepository.updateTask(task.id, { completed, occurrenceDate: props.date })
    task.completed = completed
  })
}
function select(mood) {
  if (readonly.value) return
  return run(async () => {
    await todayRepository.saveJournal(props.date, { mood: props.mood === mood ? null : mood })
    emit('changed')
  })
}
onMounted(load)
</script>
<template>
  <section class="et-section">
    <div class="et-section-head">
      <h2>
        {{ w('task') }}
        <small v-if="tasks.length"
          >{{ tasks.filter((row) => row.completed).length }} / {{ tasks.length }}</small
        >
      </h2>
      <button v-if="!readonly" @click="emit('open')">
        <Glyph name="add" :size="17" />{{ w('add') }}
      </button>
    </div>
    <p v-if="readonly" class="et-note">{{ t('dayLife.pastOnly') }}</p>
    <p v-if="error" role="alert" class="et-error">
      {{ w('loadFailed') }} <button class="et-link" @click="load">{{ w('retry') }}</button>
    </p>
    <p v-else-if="!tasks.length" class="et-note">{{ t('dayLife.noTasks') }}</p>
    <button
      v-for="task in tasks.slice(0, 4)"
      :key="task.id"
      role="checkbox"
      :aria-checked="task.completed"
      :disabled="busy || readonly"
      class="et-row"
      @click="toggle(task)"
    >
      <span
        ><van-icon :name="task.completed ? 'checked' : 'circle'" />{{
          amountsHidden ? w('private') : task.title
        }}</span
      >
    </button>
    <button v-if="tasks.length > 4" class="et-link" @click="emit('open')">
      {{ w('details') }}
    </button>
    <h3>{{ t('today.mood') }}</h3>
    <div class="feelings">
      <button
        v-for="(item, index) in MOODS"
        :key="item.value"
        :aria-pressed="mood === item.value"
        :aria-label="t('today.moods.' + item.value)"
        :disabled="busy || readonly"
        @click="select(item.value)"
      >
        <svg
          viewBox="0 0 32 32"
          width="28"
          height="28"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <circle cx="16" cy="16" r="13" />
          <path
            :d="
              [
                'M9 14q2-4 4 0m6 0q2-4 4 0M10 19q6 8 12 0',
                'M11 13v1m10-1v1M11 20h10',
                'M8 13q3 3 6 0m4 0q3 3 6 0M13 21h6',
                'M9 13l4-2m6 0 4 2M11 22q5-6 10 0',
                'M9 11l4 3-4 2m14-5-4 3 4 2M11 22l3-2 2 2 2-2 3 2',
              ][index]
            "
          />
        </svg>
      </button>
    </div>
    <small v-if="mood">{{ t('today.moods.' + mood) }}</small>
  </section>
</template>
<style scoped>
h3 {
  margin-top: 15px !important;
}
.feelings {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 5px;
  margin-top: 7px;
}
.feelings button {
  border-radius: var(--et-button);
  background: var(--et-soft);
  display: grid;
  place-items: center;
  color: var(--et-primary);
}
.feelings button[aria-pressed='true'] {
  color: var(--et-on-primary);
  background: var(--et-primary);
}
.et-row[aria-checked='true'] {
  color: var(--et-muted);
  text-decoration: line-through;
}
.et-row {
  text-align: start;
  overflow-wrap: anywhere;
}
.et-row .van-icon {
  color: var(--et-primary);
  font-size: 20px;
}
</style>
