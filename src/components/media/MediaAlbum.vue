<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { apiRequest, authToken } from '../../services/authSession.js'
import { mediaMessages, mediaError } from './mediaMessages.js'
import MediaTile from './MediaTile.vue'
import MediaViewer from './MediaViewer.vue'

const props = defineProps({
  month: { type: String, required: true },
  privateMode: Boolean,
  refreshKey: { type: Number, default: 0 },
  items: { type: Array, default: null },
})
const emit = defineEmits(['open-date', 'loaded'])
const { t, locale } = useI18n({ useScope: 'local', messages: mediaMessages })
const loading = ref(false)
const error = ref('')
const viewing = ref(null)
const entries = ref([])
const days = computed(() => {
  const map = new Map()
  for (const item of entries.value) {
    if (item.status !== 'ready' || !item.date.startsWith(props.month + '-')) continue
    if (!map.has(item.date)) map.set(item.date, [])
    map.get(item.date).push(item)
  }
  const formatter = new Intl.DateTimeFormat(locale.value, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
  return [...map]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, items]) => ({
      date,
      items,
      title: formatter.format(new Date(date + 'T12:00:00Z')),
    }))
})
let sequence = 0
// Never render a parent-supplied snapshot retained by the previous account.
let account = authToken.value
let staleItems = null
async function load() {
  const id = ++sequence
  error.value = ''
  entries.value = []
  viewing.value = null
  loading.value = false
  if (authToken.value !== account) {
    account = authToken.value
    staleItems = props.items
  }
  if (!authToken.value || !props.month) return
  if (props.items != null && props.items !== staleItems) {
    entries.value = props.items
    return
  }
  loading.value = true
  try {
    const result = await apiRequest('/media?month=' + encodeURIComponent(props.month))
    if (id !== sequence) return
    entries.value = result.items
    emit('loaded', entries.value)
  } catch (e) {
    if (id === sequence) error.value = mediaError(e)
  } finally {
    if (id === sequence) loading.value = false
  }
}
watch([() => props.month, () => props.items, () => props.refreshKey, authToken], load, {
  immediate: true,
  flush: 'sync',
})
watch(
  () => props.privateMode,
  () => {
    viewing.value = null
  },
)
onBeforeUnmount(() => {
  sequence++
})
</script>
<template>
  <section class="media-album" :aria-label="t('title')">
    <p v-if="loading" role="status">{{ t('loading') }}</p>
    <p v-else-if="error" role="alert">
      {{ t(error) }} <button type="button" @click="load">{{ t('retry') }}</button>
    </p>
    <p v-else-if="days.length === 0" class="empty">
      <van-icon name="photo-o" size="28" aria-hidden="true" /> {{ t('empty') }}
    </p>
    <div v-for="day in days" :key="day.date" class="album-day">
      <button type="button" class="album-date" @click="emit('open-date', day.date)">
        <time :datetime="day.date">{{ day.title }}</time>
        <van-icon name="arrow" aria-hidden="true" />
      </button>
      <div class="media-grid">
        <MediaTile
          v-for="(item, index) in day.items"
          :key="item.id"
          :item="item"
          :index="index"
          :private-mode="privateMode"
          @preview="viewing = $event"
        />
      </div>
    </div>
    <MediaViewer :item="viewing" @close="viewing = null" />
  </section>
</template>
<style scoped>
.media-album {
  color: var(--et-text, #152723);
  min-width: 0;
}
.media-album p {
  color: var(--et-muted, #59665e);
  line-height: 1.5;
}
.media-album .empty {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 0;
}
.media-album button {
  min-height: 44px;
  border: none;
  background: none;
  color: var(--et-primary, #215649);
  cursor: pointer;
  font: inherit;
}
.album-day + .album-day {
  margin-top: 16px;
}
.media-album .album-date {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  font-weight: 650;
  padding: 0;
}
.media-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 78px), 1fr));
  gap: 8px;
}
@media (min-width: 500px) {
  .media-grid {
    grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
  }
}
</style>
