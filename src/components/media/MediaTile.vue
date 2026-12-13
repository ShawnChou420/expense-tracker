<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { apiRequest, authToken } from '../../services/authSession.js'
import { isVideo } from './mediaFiles.js'
import { mediaMessages } from './mediaMessages.js'
const props = defineProps({
  item: { type: Object, required: true },
  privateMode: Boolean,
  index: { type: Number, required: true },
})
defineEmits(['preview'])
const { t } = useI18n({ useScope: 'local', messages: mediaMessages })
const failed = ref(false)
const renewed = ref('')
const src = computed(() => renewed.value || props.item.thumbnailUrl || props.item.preview)
const video = computed(() => isVideo(props.item))
const title = computed(() =>
  props.privateMode
    ? t('hidden')
    : [props.item.date, t(video.value ? 'video' : 'photo'), props.index + 1]
        .filter(Boolean)
        .join(' '),
)
watch(
  () => props.item.thumbnailUrl,
  () => {
    failed.value = false
    renewed.value = ''
  },
)
// A lazy thumbnail can scroll into view after its five-minute URL has expired.
async function recover() {
  if (
    !authToken.value ||
    !props.item.id ||
    props.item.preview ||
    renewed.value ||
    props.privateMode
  ) {
    failed.value = true
    return
  }
  const token = authToken.value
  const id = props.item.id
  try {
    const link = await apiRequest('/media/' + id + '/url?variant=thumb')
    if (id === props.item.id && token === authToken.value) {
      if (link.url === src.value) failed.value = true
      else renewed.value = link.url
    }
  } catch {
    failed.value = true
  }
}
</script>
<template>
  <button
    class="media-tile"
    type="button"
    :aria-label="title"
    :disabled="privateMode"
    :class="{ obscured: privateMode }"
    @click="$emit('preview', item)"
  >
    <img
      v-if="src && !failed && (!item.preview || !video)"
      :src="src"
      alt=""
      referrerpolicy="no-referrer"
      loading="lazy"
      decoding="async"
      @error="recover"
    />
    <van-icon v-else :name="video ? 'video-o' : 'photo-o'" size="26px" aria-hidden="true" />
    <span v-if="video && !privateMode" class="duration">
      <van-icon name="play" aria-hidden="true" />
      <template v-if="item.durationMs">{{ Math.ceil(item.durationMs / 1000) }}s</template>
    </span>
    <span v-if="privateMode" class="hidden"><van-icon name="closed-eye" aria-hidden="true" /></span>
  </button>
</template>
<style scoped>
.media-tile {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  min-width: 44px;
  min-height: 44px;
  aspect-ratio: 1;
  padding: 0;
  border: 0;
  border-radius: var(--et-radius, 12px);
  overflow: hidden;
  cursor: pointer;
  background: var(--et-soft, #e8efeb);
  color: var(--et-text, #202d29);
}
.media-tile:focus-visible {
  outline: 2px solid var(--et-primary, #126455);
  outline-offset: 2px;
}
.media-tile img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  position: absolute;
  inset: 0;
}
.obscured img {
  filter: blur(14px);
  transform: scale(1.5);
}
.duration,
.hidden {
  position: absolute;
  bottom: 4px;
  right: 4px;
  padding: 3px 5px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  color: white;
  background: #0d171aca;
  font: 600 12px/1.1 system-ui;
}
.hidden {
  inset: 0;
  justify-content: center;
  font-size: 24px;
  background: #0d171a82;
}
</style>
