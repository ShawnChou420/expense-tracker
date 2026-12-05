<script setup>
// 新會員（還沒有班表、收支、日記）：三個起步行動，取代一整頁的 0。
import { useI18n } from 'vue-i18n'

defineProps({ importedGuest: Boolean })
const emit = defineEmits(['first-shift', 'first-expense', 'first-diary'])
const { t } = useI18n()
const steps = /** @type {const} */ ([
  { key: 'first-shift', label: 'firstShift', icon: 'clock-o' },
  { key: 'first-expense', label: 'firstExpense', icon: 'records' },
  { key: 'first-diary', label: 'firstDiary', icon: 'edit' },
])
</script>

<template>
  <section class="member-start" aria-labelledby="member-start-title">
    <h2 id="member-start-title">{{ t('life.start.title') }}</h2>
    <p>{{ importedGuest ? t('life.start.imported') : t('life.start.body') }}</p>
    <ol>
      <li v-for="step in steps" :key="step.key">
        <button type="button" @click="emit(step.key)">
          <van-icon :name="step.icon" aria-hidden="true" />
          <span>{{ t(`life.start.${step.label}`) }}</span>
          <van-icon name="arrow" aria-hidden="true" class="member-start__arrow" />
        </button>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.member-start {
  display: grid;
  gap: 8px;
}
.member-start h2 {
  margin: 0;
  color: var(--color-heading);
  font-size: var(--font-section);
}
.member-start p {
  margin: 0;
  color: var(--color-muted);
  font-size: 14px;
}
.member-start ol {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.member-start button {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 52px;
  padding: 0 14px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-medium);
  background: var(--color-surface);
  color: var(--color-heading);
  font: inherit;
  font-size: 15px;
  text-align: left;
  cursor: pointer;
}
.member-start button > .van-icon:first-child {
  color: var(--color-primary);
  font-size: 20px;
}
.member-start button span {
  flex: 1;
}
.member-start__arrow {
  color: var(--color-muted);
}
</style>
