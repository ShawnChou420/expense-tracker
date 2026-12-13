<script setup>
import { ref } from 'vue'
import { useWords } from './words.js'
import LifeBoard from './LifeBoard.vue'
import { previewData } from './previewData.js'
defineProps({ variant: String })
const w = useWords()
const sample = previewData()
const screen = ref('dashboard')
</script>
<template>
  <section class="demo">
    <div class="demo-head">
      <small>{{ w('example') }}</small>
      <div class="et-toggle">
        <button
          v-for="page in ['dashboard', 'finances', 'journey']"
          :key="page"
          :aria-pressed="screen === page"
          @click="screen = page"
        >
          {{ w(page) }}
        </button>
      </div>
    </div>
    <div
      class="sample"
      :data-theme="variant"
      tabindex="0"
      role="region"
      :aria-label="w('preview') + ' · ' + w('example')"
    >
      <LifeBoard :variant="variant" :model="sample" :view="screen" preview inert />
    </div>
  </section>
</template>
<style scoped>
.demo-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  flex-wrap: wrap;
  margin-bottom: 6px;
}
.sample {
  border: 1px solid var(--et-line);
  background: var(--et-bg);
  padding: 12px;
  border-radius: var(--et-radius);
  overflow: hidden;
  margin: auto;
  max-width: 440px;
}
.sample :deep(.et-actions) {
  position: static;
  background: none;
}
.sample :deep(.et-board) {
  color: var(--et-text);
}
</style>
