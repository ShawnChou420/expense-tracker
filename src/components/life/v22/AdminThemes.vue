<script setup>
import { ref, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { showToast } from 'vant'
import { apiRequest } from '../../../services/authSession.js'
import { setCatalog } from '../../../services/lifePreferences.js'
import { useWords } from './words.js'
import Scene from './Scene.vue'
import ThemeDemo from './ThemeDemo.vue'
const w = useWords()
const { locale } = useI18n()
const draft = ref(null),
  history = ref([]),
  busy = ref(false),
  error = ref(''),
  preview = ref('')
async function sync(publish = false) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    if (publish) {
      const next = await apiRequest('/admin/themes', { method: 'PUT', body: draft.value })
      draft.value = next
      setCatalog({ ...next, items: next.items.filter((row) => row.published) })
      showToast(w('saved'))
    }
    const result = await apiRequest('/admin/themes')
    draft.value = result.catalog
    history.value = result.history
    preview.value = ''
  } catch (err) {
    error.value = err.status === 409 ? 'changed' : publish ? 'fail' : 'loadFailed'
  } finally {
    busy.value = false
  }
}
function move(index, by) {
  const list = draft.value.items
  list.splice(index + by, 0, ...list.splice(index, 1))
}
onMounted(() => sync())
</script>
<template>
  <div class="et-sheet et-stack">
    <h2>{{ w('adminTheme') }}</h2>
    <div class="et-alert" v-if="error" role="alert">
      {{ w(error) }} <button class="et-link" @click="sync()">{{ w('reset') }}</button>
    </div>
    <p v-if="busy">{{ w('loading') }}</p>
    <fieldset v-if="draft" class="et-stack" :disabled="busy">
      <div v-for="(item, index) in draft.items" :key="item.id" class="admin-theme-row">
        <button
          class="thumb"
          :aria-expanded="preview === item.id"
          @click="preview = preview === item.id ? '' : item.id"
        >
          <Scene small force-day :variant="item.id" :data-theme="item.id" /><strong>{{
            w(item.id)
          }}</strong>
          · {{ w('preview') }}
        </button>
        <div>
          <label class="et-check"
            ><input
              v-model="item.published"
              type="checkbox"
              :disabled="item.id === 'classic' || item.id === draft.defaultId"
            />{{ w(item.published ? 'published' : 'unpublished') }}</label
          >
          <label class="et-check"
            ><input
              type="radio"
              name="defaultTheme"
              v-model="draft.defaultId"
              :value="item.id"
              :disabled="!item.published"
            />{{ w('defaultLabel') }}</label
          >
        </div>
        <div class="sort">
          <button
            class="et-square"
            :aria-label="w('up') + ' ' + w(item.id)"
            :disabled="!index"
            @click="move(index, -1)"
          >
            <van-icon name="arrow-up" />
          </button>
          <button
            class="et-square"
            :aria-label="w('down') + ' ' + w(item.id)"
            :disabled="index === draft.items.length - 1"
            @click="move(index, 1)"
          >
            <van-icon name="arrow-down" />
          </button>
        </div>
        <ThemeDemo v-if="preview === item.id" :variant="item.id" class="wide" />
      </div>
      <div class="et-actions">
        <button class="et-secondary" @click="sync()">{{ w('cancel') }}</button
        ><button class="et-primary" :disabled="error === 'changed'" @click="sync(true)">
          {{ w('publish') }}
        </button>
      </div>
    </fieldset>
    <h3>{{ w('history') }}</h3>
    <details v-for="row in history" :key="row.at">
      <summary>
        #{{ row.details.revision }} · {{ new Date(row.at).toLocaleString(locale) }} ·
        {{ w('admin') }} #{{ row.admin }}
      </summary>
      <p v-for="item in row.details.items" :key="item.id">
        {{ w(item.id) }} · {{ w(item.published ? 'published' : 'unpublished') }}
        {{ item.id === row.details.defaultId ? w('defaultLabel') : '' }}
      </p>
    </details>
  </div>
</template>
<style scoped>
fieldset {
  border: none;
  min-width: 0;
  padding: 0;
  margin: 0;
}
.admin-theme-row {
  display: grid;
  grid-template-columns: 1.1fr 1fr auto;
  gap: 12px;
  align-items: center;
  border-bottom: 1px solid var(--et-line);
  padding-bottom: 12px;
}
.thumb {
  font-size: 13px;
  line-height: 1.5;
  min-width: 0;
}
.thumb .et-scene {
  border-radius: 9px;
  margin-bottom: 6px;
}
.sort {
  display: grid;
}
.wide {
  grid-column: 1/-1;
}
summary {
  min-height: 44px;
  cursor: pointer;
}
</style>
