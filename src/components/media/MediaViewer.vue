<script setup>
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import { apiRequest, authToken } from '../../services/authSession.js'
import { isVideo } from './mediaFiles.js'
import { mediaMessages } from './mediaMessages.js'

const props = defineProps({ item: { type: Object, default: null } })
const emit = defineEmits(['close'])
const { t } = useI18n({ useScope: 'local', messages: mediaMessages })
const src = ref('')
const failed = ref(false)
const downloading = ref(false)
const label = computed(() => props.item && t(isVideo(props.item) ? 'video' : 'photo'))
let version = 0

async function load() {
  const current = ++version
  src.value = ''
  failed.value = downloading.value = false
  if (!props.item || !authToken.value) return
  if (props.item.preview) {
    src.value = props.item.preview
    return
  }
  try {
    const result = await apiRequest('/media/' + props.item.id + '/url')
    if (current === version) src.value = result.url
  } catch {
    if (current === version) failed.value = true
  }
}

async function original() {
  const current = version
  if (downloading.value || !props.item?.id) return
  downloading.value = true
  try {
    const link = await apiRequest('/media/' + props.item.id + '/url?variant=source')
    if (current !== version) return
    const anchor = document.createElement('a')
    anchor.href = link.url
    anchor.download = 'diary-' + props.item.date
    anchor.rel = 'noopener noreferrer'
    anchor.referrerPolicy = 'no-referrer'
    anchor.click()
  } catch {
    if (current === version) failed.value = true
  } finally {
    if (current === version) downloading.value = false
  }
}
watch([() => props.item?.id, () => props.item?.preview, authToken], load, {
  immediate: true,
  flush: 'sync',
})
onBeforeUnmount(() => {
  version++
})
</script>

<template>
  <van-popup
    :show="!!item"
    teleport="body"
    class="media-lightbox"
    :close-on-popstate="false"
    @update:show="
      (value) => {
        if (!value) emit('close')
      }
    "
    @keydown.esc="emit('close')"
  >
    <section v-if="item" class="lightbox-inner" :aria-label="label">
      <header>
        <span>{{ item.date || label }}</span>
        <button type="button" :aria-label="t('close')" @click="emit('close')">
          <van-icon name="cross" size="22" />
        </button>
      </header>
      <div v-if="failed" role="alert" class="lightbox-status">
        <span>{{ t('noPreview') }}</span>
        <button v-if="!item.preview" type="button" @click="load">{{ t('retry') }}</button>
      </div>
      <div v-else-if="!src" role="status" class="lightbox-status">{{ t('loading') }}</div>
      <video
        v-else-if="isVideo(item)"
        controls
        playsinline
        preload="metadata"
        :aria-label="label"
        :src="src"
        @error="failed = true"
      ></video>
      <img v-else :src="src" referrerpolicy="no-referrer" :alt="label" @error="failed = true" />
      <footer>
        <slot />
        <button
          v-if="item.status === 'ready'"
          type="button"
          :disabled="downloading"
          @click="original"
        >
          <van-icon name="down" aria-hidden="true" /> {{ t('saveOriginal') }}
        </button>
      </footer>
    </section>
  </van-popup>
</template>

<style scoped>
.media-lightbox {
  width: min(100%, 920px);
  max-height: 100dvh;
  background: #101719;
  color: #fbfbf8;
  color-scheme: dark;
}
.lightbox-inner {
  padding: max(8px, env(safe-area-inset-top)) 12px max(10px, env(safe-area-inset-bottom));
}
header,
footer {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
header {
  justify-content: space-between;
  padding-left: 8px;
}
footer {
  justify-content: center;
  padding-top: 10px;
}
video,
img {
  display: block;
  width: 100%;
  height: min(64dvh, 700px);
  object-fit: contain;
  background: #0a0c0e;
}
.lightbox-status {
  min-height: 200px;
  display: grid;
  align-content: center;
  text-align: center;
  gap: 12px;
}
.lightbox-inner :deep(button) {
  background: transparent;
  color: inherit;
  border: 1px solid #667174;
  border-radius: 8px;
  padding: 8px 10px;
  min-width: 44px;
  min-height: 44px;
  font: inherit;
  cursor: pointer;
}
.lightbox-inner :deep(button:disabled) {
  opacity: 0.4;
}
.lightbox-inner :deep(button:focus-visible) {
  outline: 2px solid #fff;
}
</style>
