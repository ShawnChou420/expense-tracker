<script setup>
import { computed } from 'vue'
import { toolState } from '../../../services/lifePreferences.js'
import { categorySnapshot, customCategory } from '../../../domain/customCategories.js'
import { useWords } from './words.js'
const props = defineProps({ selected: Object, disabled: Boolean })
defineEmits(['choose'])
const w = useWords()
const choices = computed(() => {
  const list = toolState.value.categories.map(customCategory).filter(Boolean)
  const snapshot = categorySnapshot(props.selected)
  if (snapshot && !list.some((x) => x.customCategoryId === snapshot.customCategoryId))
    list.unshift(snapshot)
  return list
})
</script>
<template>
  <div v-if="choices.length" class="et-custom-choices" role="group" :aria-label="w('categories')">
    <button
      v-for="item in choices"
      :key="item.customCategoryId"
      type="button"
      :data-custom-category="item.customCategoryId"
      :disabled="disabled"
      :aria-pressed="
        selected?.category === 'CUSTOM' && selected?.customCategoryId === item.customCategoryId
      "
      @click="$emit('choose', item)"
    >
      {{ item.customCategoryName }}
    </button>
  </div>
</template>
<style scoped>
.et-custom-choices {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 8px 0;
  max-height: 144px;
  overflow-y: auto;
  padding: 2px;
}
.et-custom-choices button {
  max-width: 100%;
  min-height: 44px;
  min-width: 44px;
  padding: 6px 14px;
  font-size: 14px;
  font-weight: 600;
  border-radius: var(--et-radius, 12px);
  color: var(--et-text);
  background: var(--et-surface);
  border: 1px solid var(--et-line);
  overflow-wrap: anywhere;
}
.et-custom-choices button[aria-pressed='true'] {
  background: var(--et-primary);
  color: var(--et-on-primary);
  border-color: var(--et-primary);
}
</style>
