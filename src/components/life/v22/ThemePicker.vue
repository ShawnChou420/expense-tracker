<script setup>
import { computed, ref } from 'vue'
import { authToken } from '../../../services/authSession.js'
import {
  catalog,
  personalTheme,
  chooseTheme,
  loadPreferences,
  preferenceError,
} from '../../../services/lifePreferences.js'
import { useWords } from './words.js'
import Scene from './Scene.vue'
import ThemeDemo from './ThemeDemo.vue'
const emit = defineEmits(['saved', 'cancel', 'busy'])
const w = useWords()
const selected = ref(personalTheme.value)
const version = ref(catalog.value.revision)
const missing = computed(
  () => selected.value && !catalog.value.items.some((item) => item.id === selected.value),
)
const current = computed(() =>
  missing.value || !selected.value ? catalog.value.defaultId : selected.value,
)
const busy = ref(false),
  error = ref('')
async function submit(reload = false) {
  if (busy.value) return
  busy.value = true
  emit('busy', true)
  error.value = ''
  try {
    if (reload) {
      if (!(await loadPreferences())) throw Error()
      selected.value = personalTheme.value
      version.value = catalog.value.revision
    } else {
      await chooseTheme(selected.value, version.value)
      emit('saved')
    }
  } catch (err) {
    error.value = err.status === 409 ? 'changed' : 'fail'
  } finally {
    busy.value = false
    emit('busy', false)
  }
}
</script>
<template>
  <div class="et-stack">
    <p class="et-note">{{ w(authToken ? 'themeSync' : 'themeGuest') }} {{ w('previewNote') }}</p>
    <p v-if="missing" class="et-note">{{ w('delisted') }}</p>
    <div class="swatches">
      <button
        v-for="item in catalog.items"
        :key="item.id"
        :data-choice="item.id"
        :aria-pressed="selected === item.id"
        :disabled="busy"
        @click="selected = item.id"
      >
        <Scene small force-day :variant="item.id" :data-theme="item.id" /><b>{{ w(item.id) }}</b>
      </button>
      <button :aria-pressed="!selected" :disabled="busy" @click="selected = null">
        <van-icon name="replay" size="21" /><b>{{ w('default') }}</b
        ><small>{{ w(catalog.defaultId) }}</small>
      </button>
    </div>
    <div v-if="preferenceError || error" role="alert" class="et-alert">
      {{ w(error || 'loadFailed') }}
      <button class="et-link" :disabled="busy" @click="submit(true)">{{ w('retry') }}</button>
    </div>
    <ThemeDemo :variant="current" />
    <div class="et-actions">
      <button class="et-secondary" :disabled="busy" @click="emit('cancel')">
        {{ w('cancel') }}
      </button>
      <button
        class="et-primary"
        data-testid="apply-theme"
        :disabled="busy || missing || error === 'changed'"
        @click="submit()"
      >
        {{ w(busy ? 'loading' : 'apply') }}
      </button>
    </div>
  </div>
</template>
<style scoped>
.swatches {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.swatches button {
  padding: 3px 3px 6px;
  display: flex;
  align-items: center;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
  border-radius: 11px;
  border: 2px solid var(--et-line);
  line-height: 1.27;
  font-size: 13px;
  overflow-wrap: anywhere;
}
.swatches button[aria-pressed='true'] {
  background: var(--et-soft);
  color: var(--et-primary);
  border-color: var(--et-primary);
}
.swatches .et-scene {
  width: 100%;
  height: 46px;
  border-radius: 6px;
}
</style>
