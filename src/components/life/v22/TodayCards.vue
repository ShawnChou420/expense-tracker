<script setup>
import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useWords } from './words.js'
import HomeDisclosure from './HomeDisclosure.vue'
import GoalLine from './GoalLine.vue'
import TodayTasks from './TodayTasks.vue'
import FuelPriceCard from '../../FuelPriceCard.vue'
import Glyph from './Glyph.vue'
import { todayTools } from '../../../domain/todayLayout.js'

const props = defineProps({ model: Object, layout: Object, money: Function, preview: Boolean })
const emit = defineEmits(['action'])
const w = useWords()
const { t } = useI18n()
const { cards, draft, expanded, temporary, edit, cancel, move, save, reset, toggle } = props.layout
const goal = computed(() => props.model.goal)
const titles = computed(() => ({
  fuel: t('fuel.title'),
  savings: w('goal'),
  tasks: t('home.tasks'),
}))
const groups = computed(() => todayTools(props.model))
const trigger = ref(null)
function openEditor(event) {
  trigger.value = event.currentTarget
  edit()
}
function restoreFocus() {
  if (trigger.value?.isConnected) trigger.value.focus({ preventScroll: true })
}
function openTool(tool) {
  if (tool.action) emit('action', tool.action)
  else emit('action', 'stats', tool.id)
}
const sheet = ref(null)
function focusEditor() {
  nextTick(() => sheet.value?.focus({ preventScroll: true }))
}
</script>
<template>
  <div class="today-toolbar">
    <slot />
    <button class="et-link edit-home" type="button" @click="openEditor">
      <Glyph name="editHome" :size="17" />{{ t('home.edit') }}
    </button>
  </div>
  <p v-if="temporary" class="et-note" role="status">{{ t('home.temporary') }}</p>
  <template v-for="card in cards" :key="card.id">
    <FuelPriceCard
      v-if="card.id === 'fuel'"
      home
      data-today="fuel"
      :now="model.now"
      :historical="model.date !== model.today"
      :preview="preview"
      :expanded="card.expanded"
      :hidden="model.hidden"
      @toggle="toggle(card.id)"
    />
    <HomeDisclosure
      v-else-if="card.id === 'savings'"
      data-today="savings"
      :title="w('goal')"
      icon="goal"
      :expanded="card.expanded"
      @toggle="toggle(card.id)"
    >
      <template #summary>
        <template v-if="goal.target">
          <span class="goal-label"
            ><span>{{ model.hidden ? w('private') : goal.name }}</span>
            <b>{{ model.hidden ? '••' : goal.percent == null ? '—' : goal.percent + '%' }}</b>
          </span>
          <span v-if="!model.hidden && goal.percent != null" class="et-track" aria-hidden="true">
            <i :style="{ width: Math.min(100, goal.percent) + '%' }" />
          </span>
        </template>
        <template v-else>{{ t('home.setGoal') }}</template>
      </template>
      <GoalLine
        :goal="goal"
        :money="money"
        :hidden="model.hidden"
        embedded
        @open="emit('action', 'goals')"
      />
    </HomeDisclosure>
    <TodayTasks
      v-else-if="card.id === 'tasks'"
      data-today="tasks"
      home
      :key="model.date + '-' + model.refreshTasks"
      :date="model.date"
      :today="model.today"
      :mood="model.journal?.mood"
      :preview="preview"
      :expanded="card.expanded"
      @toggle="toggle(card.id)"
      @open="emit('action', 'diary')"
      @changed="emit('action', 'refresh-month')"
    />
  </template>
  <HomeDisclosure
    :title="t('home.tools')"
    icon="tools"
    data-today="tools"
    :expanded="expanded('tools')"
    @toggle="toggle('tools')"
  >
    <template #action
      ><button type="button" class="et-link" @click="openEditor">
        {{ t('home.edit') }}
      </button></template
    >
    <section v-for="group in groups" :key="group.label" class="tool-group">
      <h3>{{ t('home.' + group.label) }}</h3>
      <div class="links">
        <button
          v-for="tool in group.items"
          :key="tool.id"
          type="button"
          :data-tool="tool.id"
          @click="openTool(tool)"
        >
          {{ tool.label ? w(tool.label) : t('customize.modules.' + tool.id)
          }}<Glyph name="right" :size="14" />
        </button>
      </div>
    </section>
  </HomeDisclosure>
  <van-popup
    v-if="!preview"
    position="bottom"
    class="et-popup"
    teleport="body"
    :show="!!draft"
    :aria-label="t('home.edit')"
    @update:show="!$event && cancel()"
    @opened="focusEditor"
    @closed="restoreFocus"
  >
    <div v-if="draft" data-sheet="home" class="et-sheet et-stack" @keydown.esc="cancel">
      <header class="et-sheet-title">
        <h2 ref="sheet" tabindex="-1">{{ t('home.edit') }}</h2>
        <button class="et-square" type="button" :aria-label="w('close')" @click="cancel">
          <Glyph name="close" />
        </button>
      </header>
      <p class="et-note">{{ t('home.device') }}</p>
      <div v-for="(row, index) in draft" :key="row.id" class="edit-card" :data-card="row.id">
        <button
          type="button"
          class="visibility"
          role="switch"
          :aria-checked="row.visible"
          @click="row.visible = !row.visible"
        >
          <span class="switch" aria-hidden="true"></span>{{ titles[row.id] }}
        </button>
        <button
          type="button"
          class="et-square"
          :disabled="!index"
          :aria-label="t('customize.moveUp', { name: titles[row.id] })"
          @click="move(index, -1)"
        >
          <Glyph class="up" name="right" :size="20" />
        </button>
        <button
          type="button"
          class="et-square"
          :disabled="index === draft.length - 1"
          :aria-label="t('customize.moveDown', { name: titles[row.id] })"
          @click="move(index, 1)"
        >
          <Glyph class="down" name="right" :size="20" />
        </button>
      </div>
      <button type="button" class="et-link" @click="reset">{{ t('customize.reset') }}</button>
      <div class="et-actions">
        <button type="button" class="et-secondary" @click="cancel">{{ w('cancel') }}</button>
        <button type="button" class="et-primary" @click="save">{{ w('save') }}</button>
      </div>
    </div>
  </van-popup>
</template>
<style scoped>
.today-toolbar {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 10px;
  margin-block: calc(-1 * var(--et-gap));
}
.edit-home:not(.van-button) {
  display: flex;
  align-items: center;
  margin-inline-start: auto;
  gap: 6px;
  color: var(--et-muted);
}
.goal-label {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
.goal-label b {
  font-variant-numeric: tabular-nums;
  color: var(--et-positive);
  flex: none;
}
.et-track {
  display: block;
  margin-top: 6px;
  height: 6px;
}
.tool-group {
  padding: 12px 0 6px;
  border-top: 1px var(--et-rule) var(--et-line);
}
.links {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(143px, 100%), 1fr));
  column-gap: 14px;
  row-gap: 4px;
  margin-top: 6px;
}
.links button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  text-align: start;
  font-size: 0.94rem;
}
.links .et-icon {
  color: var(--et-muted);
}
.edit-card,
.visibility {
  display: flex;
  align-items: center;
}
.edit-card {
  border-bottom: 1px var(--et-rule) var(--et-line);
  padding-block: 4px;
}
.visibility {
  flex: 1;
  gap: 10px;
  text-align: start;
  font-weight: 650;
}
.up {
  transform: rotate(-90deg);
}
.down {
  transform: rotate(90deg);
}
.switch {
  width: 40px;
  padding: 3px;
  border-radius: 30px;
  background: var(--et-muted);
  flex: none;
}
.switch::after {
  content: '';
  display: block;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--et-surface);
  transition: transform 0.16s;
}
[aria-checked='true'] .switch {
  background: var(--et-primary);
}
[aria-checked='true'] .switch::after {
  transform: translateX(16px);
}
</style>
