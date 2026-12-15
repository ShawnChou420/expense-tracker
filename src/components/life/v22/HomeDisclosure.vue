<script setup>
import { useId } from 'vue'
import Glyph from './Glyph.vue'

defineProps({ title: String, icon: String, expanded: Boolean, fixed: Boolean })
defineEmits(['toggle'])
const panel = 'today-' + useId()
</script>
<template>
  <section class="et-section today-card" :class="{ 'is-closed': !fixed && !expanded }">
    <div class="card-heading">
      <h2 v-if="fixed">{{ title }}</h2>
      <h2 v-else>
        <button
          type="button"
          :aria-expanded="expanded"
          :aria-controls="panel"
          @click="$emit('toggle')"
        >
          <span v-if="icon" class="card-symbol"><Glyph :name="icon" :size="22" /></span>
          <span class="card-copy">
            <span>{{ title }}</span>
            <small v-if="$slots.summary && !expanded"><slot name="summary" /></small>
          </span>
          <Glyph name="right" class="chevron" :size="18" />
        </button>
      </h2>
      <slot name="action" />
    </div>
    <!-- Preserve input drafts and the scroll anchor across disclosure changes. -->
    <div v-show="fixed || expanded" :id="panel" class="card-panel"><slot /></div>
  </section>
</template>
<style scoped>
.today-card {
  padding-block: 12px;
}
.card-heading,
.card-heading h2 button,
.card-symbol {
  display: flex;
  align-items: center;
  gap: 10px;
}
.card-heading h2 {
  flex: 1;
  text-align: start;
}
.card-heading h2 button {
  width: 100%;
  text-align: start;
  font: inherit;
  color: inherit;
}
.card-symbol {
  flex: none;
  width: 38px;
  height: 38px;
  justify-content: center;
  border-radius: var(--et-button);
  background: var(--et-soft);
  color: var(--et-primary);
}
.card-copy {
  flex: 1;
  display: grid;
  gap: 5px;
}
.card-copy small {
  color: var(--et-muted);
  font: 500 0.875rem/1.45 var(--et-font);
  letter-spacing: normal;
}
.chevron {
  color: var(--et-primary);
  transform: rotate(90deg);
  transition: transform 0.18s ease;
}
[aria-expanded='true'] .chevron {
  transform: rotate(-90deg);
}
.card-panel {
  margin-top: 8px;
}
.card-heading :deep(.et-link) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  max-width: 42%;
  text-align: start;
}
@media (max-width: 370px) {
  .card-heading,
  .card-heading h2 button {
    gap: 6px;
  }
  .card-symbol {
    width: 32px;
    height: 32px;
  }
}
</style>
