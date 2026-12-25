<script setup>
import HomeDisclosure from './HomeDisclosure.vue'
import { ref, onMounted, computed, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import { todayRepository } from '../../../repositories/todayRepository.js'
import { amountsHidden } from '../../../services/amountPrivacy.js'
import { MOODS, getDayLifeMode } from '../../../domain/today.js'
import { useWords } from './words.js'
import Glyph from './Glyph.vue'
const props = defineProps({
  date: String,
  today: String,
  mood: String,
  preview: Boolean,
  home: Boolean,
  expanded: Boolean,
})
const emit = defineEmits(['open', 'changed', 'toggle'])
const { t } = useI18n(),
  w = useWords()
// 與日記卡片同一規則：過去的日子只能查看（主題預覽用固定假資料，不套用）
const readonly = computed(
  () => !props.preview && getDayLifeMode(props.date, props.today) === 'past',
)
const tasks = ref(props.preview ? [{ id: 1 }, { id: 2 }] : []),
  ready = ref(props.preview),
  adding = ref(false),
  draft = ref(''),
  input = ref(null),
  busy = ref(false),
  error = ref(false)
async function run(fn) {
  if (busy.value || props.preview) return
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
    ready.value = true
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
const summary = computed(() =>
  error.value
    ? w('loadFailed')
    : ready.value
      ? t('home.unfinished', { count: tasks.value.filter((row) => !row.completed).length })
      : w('loading'),
)
async function startAdd() {
  if (readonly.value) return
  if (!props.home) return emit('open')
  if (!props.expanded) emit('toggle')
  adding.value = true
  await nextTick()
  input.value?.focus()
}
async function add() {
  const title = draft.value.trim()
  if (!title || !ready.value || readonly.value) return
  await run(async () => {
    const row = await todayRepository.createTask({
      title,
      taskDate: props.date,
      repeatType: 'NONE',
    })
    tasks.value.push(row)
    draft.value = ''
  })
  await nextTick()
  input.value?.focus()
}
onMounted(() => {
  if (!props.preview) load()
})
</script>
<template>
  <HomeDisclosure
    :fixed="!home"
    :expanded="expanded"
    :title="home ? t('home.tasks') : w('task')"
    icon="tasks"
    @toggle="emit('toggle')"
  >
    <template #summary>{{ summary }}</template>
    <template #action>
      <button
        v-if="!readonly"
        type="button"
        class="et-link"
        :aria-label="t('today.addTask')"
        @click="startAdd"
      >
        <Glyph name="add" :size="17" />{{ w('add') }}
      </button>
    </template>
    <p v-if="readonly" class="et-note">{{ t('dayLife.pastOnly') }}</p>
    <small v-if="ready && tasks.length">{{
      t('today.doneOfTotal', {
        done: tasks.filter((row) => row.completed).length,
        total: tasks.length,
      })
    }}</small>
    <form v-if="adding && !readonly" @submit.prevent="add">
      <input
        ref="input"
        v-model="draft"
        maxlength="80"
        :disabled="busy && ready"
        enterkeyhint="done"
        :placeholder="t('dayLife.addTaskPlaceholder')"
        :aria-label="t('dayLife.addTaskPlaceholder')"
      />
      <button type="submit" class="et-primary" :disabled="busy || !ready || !draft.trim()">
        {{ w('add') }}
      </button>
    </form>
    <p v-if="error" role="alert" class="et-error">
      {{ w('loadFailed') }} <button class="et-link" @click="load">{{ w('retry') }}</button>
    </p>
    <p v-else-if="ready && !tasks.length" class="et-note">{{ t('dayLife.noTasks') }}</p>
    <button
      v-for="task in home ? tasks : tasks.slice(0, 4)"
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
    <button v-if="!home && tasks.length > 4" class="et-link" @click="emit('open')">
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
  </HomeDisclosure>
</template>
<style scoped>
form {
  display: flex;
  gap: 6px;
  margin: 8px 0;
}
form input {
  flex: 1;
  min-height: 44px;
  border: 1px solid var(--et-line);
  border-radius: var(--et-button);
  padding-inline: 10px;
  background: var(--et-bg);
}
form button {
  flex: none;
}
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
