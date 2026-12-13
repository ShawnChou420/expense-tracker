<script setup>
import { useWords } from './words.js'
import Glyph from './Glyph.vue'
defineProps({ selected: String })
const emit = defineEmits(['go'])
const w = useWords()
</script>
<template>
  <nav class="et-nav" :aria-label="w('dashboard')">
    <div class="et-nav-content">
      <span class="et-nav-brand"
        ><img src="/waypoint.svg" alt="" width="34" height="34" /> Expense Tracker</span
      >
      <button
        v-for="item of ['dashboard', 'finances', 'add', 'journey', 'more']"
        :key="item"
        type="button"
        :data-nav="item"
        :aria-label="w(item)"
        :aria-current="selected === item ? 'page' : undefined"
        :class="[
          'van-tabbar-item',
          { 'et-nav-add': item === 'add', 'van-tabbar-item--active': selected === item },
        ]"
        @click="emit('go', item)"
      >
        <span class="et-nav-symbol"><Glyph :name="item" :size="item === 'add' ? 27 : 24" /></span>
        <span class="et-nav-label">{{ w(item) }}</span>
      </button>
    </div>
  </nav>
</template>
