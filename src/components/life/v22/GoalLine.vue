<script setup>
import { useWords } from './words.js'
import Glyph from './Glyph.vue'
defineProps({ goal: Object, money: Function, hidden: Boolean, embedded: Boolean })
defineEmits(['open'])
const w = useWords()
</script>
<template>
  <button class="et-section et-goal" :class="{ embedded: embedded }" @click="$emit('open')">
    <svg
      class="et-summit"
      viewBox="0 0 170 80"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      stroke-linejoin="round"
    >
      <path
        d="m1 77 31-23 7 2 37-45 19 24 9-5 13 17 6-4 46 34H1Z"
        fill="currentColor"
        opacity=".13"
      />
      <path
        d="m1 77 31-23 7 2 37-45 19 24 9-5 13 17 6-4 46 34M35 61l41-50-11 32-15 13m45-21 15 20m-9-12 23 18M76 11V1l17 4-17 3M58 33l11-5 3 5 4-6 10 6m-18 3-8 14-23 19m27-10 9-16m-4 27 7-20m19-7-11-8 6 12m-11-5 5 20m32-10 10 12"
      />
      <path
        v-for="i in 5"
        :key="i"
        :d="'M' + (3 * i + 8) + ' ' + (78 - i * 2) + 'q36-9 71-4t65 -1'"
        opacity=".5"
      />
    </svg>
    <span v-if="!embedded" class="et-goal-title"
      ><Glyph name="goal" :size="21" />{{ w('goal') }} <Glyph name="right" :size="17"
    /></span>
    <b>{{ hidden && goal.name ? w('private') : goal.name || w('newGoal') }}</b>
    <span class="et-goal-figures"
      >{{ w('savings') }} · {{ money(goal.balance) }}
      <small v-if="goal.target">/ {{ money(goal.target) }}</small></span
    >
    <span v-if="goal.target" class="et-progress"
      ><span class="et-track"
        ><i :style="{ width: (hidden ? 0 : Math.min(100, goal.percent || 0)) + '%' }" /></span
      ><b>{{ hidden ? '••' : (goal.percent ?? 0) + '%' }}</b></span
    >
    <span v-if="embedded" class="et-link manage"
      >{{ w('goals') }}<Glyph name="right" :size="16"
    /></span>
  </button>
</template>
<style scoped>
.et-goal.embedded.et-section:not(.van-button) {
  padding: 4px 0;
  box-shadow: none;
  border: none;
  background: none;
}
.manage {
  display: flex;
  align-items: center;
  gap: 4px;
}
</style>
