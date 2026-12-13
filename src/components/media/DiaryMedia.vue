<script setup>
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { mediaMessages, mediaError } from './mediaMessages.js'
import { isVideo } from './mediaFiles.js'
import { useDiaryMedia } from './useDiaryMedia.js'
import MediaTile from './MediaTile.vue'
import MediaViewer from './MediaViewer.vue'

const props = defineProps({
  date: { type: String, required: true },
  privateMode: Boolean,
  verified: Boolean,
  beforeUpload: { type: Function, default: null },
})
const emit = defineEmits(['changed', 'needs-verification', 'busy'])
const { t, locale } = useI18n({ useScope: 'local', messages: mediaMessages })
const {
  album,
  loading,
  checking,
  uploading,
  modifying,
  error,
  issues,
  viewing,
  saved,
  local,
  drafts,
  locked,
  canUpload,
  canMove,
  move,
  refresh,
  choose,
  upload,
  remove,
  confirmLeave,
} = useDiaryMedia(props, emit, t)
defineExpose({ confirmLeave, refresh })
const gallery = ref(null)
const camera = ref(null)
const recorder = ref(null)
const ready = computed(() => saved.value.filter((item) => item.status === 'ready'))
const pending = computed(() => saved.value.filter((item) => item.status !== 'ready'))
const mb = (bytes) =>
  new Intl.NumberFormat(locale.value, { maximumFractionDigits: 2 }).format(bytes / 1_000_000)
const meter = computed(() =>
  t('used', { used: mb(album.value.usedBytes), total: mb(album.value.quotaBytes) }),
)
const status = (item) => {
  if (item.status === 'error') return t(item.error)
  if (item.status === 'failed') return t(mediaError(item.failure)) + ' ' + t('selectAgain')
  if (item.status === 'uploading') return item.progress + '%'
  return t(item.status)
}
</script>
<template>
  <section class="diary-media" :aria-label="t('today')">
    <header>
      <h3><van-icon name="photo-o" aria-hidden="true" /> {{ t('today') }}</h3>
      <button
        type="button"
        class="media-action"
        :aria-label="t('reload')"
        :disabled="locked || loading"
        @click="refresh()"
      >
        <van-icon name="replay" size="18" aria-hidden="true" />
      </button>
    </header>
    <p v-if="loading" role="status">{{ t('loading') }}</p>
    <p v-if="error" role="alert" class="media-error">
      {{ t(error) }}
      <button type="button" class="media-action" :disabled="locked || loading" @click="refresh()">
        {{ t('retry') }}
      </button>
    </p>

    <template v-if="album.quotaBytes">
      <label class="media-meter">
        <progress :value="album.usedBytes" :max="album.quotaBytes" :aria-label="meter"></progress>
        {{ meter }}
      </label>
      <div v-if="ready.length" class="media-ready">
        <MediaTile
          v-for="(item, index) in ready"
          :key="item.id"
          :item="item"
          :index="index"
          :private-mode="privateMode"
          @preview="viewing = $event"
        />
      </div>
      <div v-for="item in pending" :key="item.id" class="pending-row">
        <van-icon :name="isVideo(item) ? 'video-o' : 'photo-o'" size="21" aria-hidden="true" />
        <span role="status" :class="{ 'media-error': item.status === 'failed' }">{{
          status(item)
        }}</span>
        <button type="button" class="media-action" :disabled="modifying" @click="remove(item)">
          {{ t('remove') }}
        </button>
      </div>

      <p v-if="!album.uploadsEnabled" class="media-note">
        {{ t('cloudOff') }}
      </p>
      <button
        v-else-if="!verified"
        type="button"
        class="media-action verify"
        @click="emit('needs-verification')"
      >
        <van-icon name="envelop-o" aria-hidden="true" /> {{ t('verify') }}
      </button>
      <template v-else>
        <div class="media-pick">
          <button type="button" :disabled="locked" @click="gallery.click()">
            <van-icon name="photo-o" aria-hidden="true" /> {{ t('pick') }}
          </button>
          <button type="button" :disabled="locked" @click="camera.click()">
            <van-icon name="photograph" aria-hidden="true" /> {{ t('take') }}
          </button>
          <button type="button" :disabled="locked" @click="recorder.click()">
            <van-icon name="video-o" aria-hidden="true" /> {{ t('record') }}
          </button>
        </div>
        <input
          ref="gallery"
          type="file"
          hidden
          multiple
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,video/mp4,video/quicktime,.heic,.heif,.mov"
          @change="choose"
        />
        <input
          ref="camera"
          type="file"
          hidden
          accept="image/*"
          capture="environment"
          @change="choose"
        />
        <input
          ref="recorder"
          type="file"
          hidden
          accept="video/*"
          capture="environment"
          @change="choose"
        />
        <p class="media-note">{{ t('limit') }}</p>
        <details>
          <summary>{{ t('details') }}</summary>
          <p>{{ t('support') }}</p>
          <p>{{ t('private') }}</p>
        </details>
      </template>
    </template>

    <p v-if="checking" role="status">{{ t('checking') }}</p>
    <div v-if="issues.length" role="alert" class="media-error">
      <p v-for="(issue, index) in issues" :key="index">
        {{ privateMode ? t('hidden') : issue.name }} · {{ t(issue.key) }}
      </p>
    </div>

    <div v-for="(item, index) in local" :key="item.clientId" class="draft-row">
      <MediaTile
        :item="item"
        :index="index"
        :private-mode="privateMode"
        @preview="viewing = $event"
      />
      <div class="draft-label">
        <span>{{ privateMode ? t('hidden') : item.file.name }}</span>
        <span role="status" :class="{ 'media-error': item.status === 'error' }">{{
          status(item)
        }}</span>
        <progress
          v-if="item.status === 'uploading'"
          :value="item.progress"
          :aria-label="status(item)"
          max="100"
        ></progress>
      </div>
      <button
        type="button"
        class="media-action"
        :aria-label="item.status === 'uploading' ? t('cancel') : t('remove')"
        :disabled="modifying"
        @click="remove(item)"
      >
        <van-icon name="cross" aria-hidden="true" />
      </button>
      <div
        v-if="!locked && (item.status === 'error' || (local.length > 1 && !item.id))"
        class="draft-controls"
      >
        <template v-if="local.length > 1 && !item.id">
          <button
            type="button"
            class="media-action"
            :disabled="!canMove(item, -1)"
            :aria-label="t('previous')"
            @click="move(item, -1)"
          >
            <van-icon name="arrow-up" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="media-action"
            :disabled="!canMove(item, 1)"
            :aria-label="t('next')"
            @click="move(item, 1)"
          >
            <van-icon name="arrow-down" aria-hidden="true" />
          </button>
        </template>
        <button
          v-if="item.status === 'error'"
          type="button"
          class="media-action"
          :disabled="!canUpload"
          @click="upload(item)"
        >
          {{ t('retry') }}
        </button>
      </div>
    </div>
    <button
      v-if="drafts.length && !uploading"
      type="button"
      class="media-upload"
      :disabled="locked || !canUpload"
      @click="upload()"
    >
      <van-icon name="upgrade" aria-hidden="true" />
      {{ t('upload', { count: drafts.length }) }}
    </button>

    <MediaViewer :item="viewing" @close="viewing = null">
      <template v-if="viewing">
        <template v-if="canMove(viewing, 1) || canMove(viewing, -1)">
          <button
            type="button"
            :disabled="!canMove(viewing, -1)"
            :aria-label="t('previous')"
            @click="move(viewing, -1)"
          >
            <van-icon name="arrow-left" aria-hidden="true" />
          </button>
          <button
            type="button"
            :disabled="!canMove(viewing, 1)"
            :aria-label="t('next')"
            @click="move(viewing, 1)"
          >
            <van-icon name="arrow" aria-hidden="true" />
          </button>
        </template>
        <button type="button" :disabled="modifying" @click="remove(viewing)">
          <van-icon name="delete-o" aria-hidden="true" />
          {{ viewing.file ? t('remove') : t('delete') }}
        </button>
      </template>
    </MediaViewer>
  </section>
</template>

<style scoped>
.diary-media {
  color: var(--et-text, #152723);
  min-width: 0;
  line-height: 1.5;
  overflow-wrap: anywhere;
  text-align: start;
}
.diary-media input[hidden] {
  display: none;
}
.diary-media header,
.diary-media h3,
.media-meter,
.pending-row,
.draft-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}
.diary-media header {
  justify-content: space-between;
}
.diary-media h3 {
  font-size: 1rem;
  line-height: 1.3;
  font-weight: 650;
  margin: 0;
}
.diary-media p {
  margin: 6px 0;
}
.diary-media .media-note,
details,
.media-meter,
.draft-label,
.pending-row {
  color: var(--et-muted, #515f58);
  font-size: 0.875rem;
}
.diary-media button,
summary {
  min-width: 44px;
  min-height: 44px;
  font: inherit;
  cursor: pointer;
  line-height: 1.35;
  touch-action: manipulation;
}
.diary-media button:focus-visible,
summary:focus-visible {
  outline: 2px solid var(--et-primary, #215649);
  outline-offset: 2px;
}
.diary-media button:disabled {
  cursor: default;
  opacity: 0.5;
}
.diary-media .media-action,
summary {
  border: 0;
  background: none;
  color: var(--et-primary, #215649);
  padding: 8px;
}
summary {
  padding: 12px 0;
  box-sizing: border-box;
}
details p {
  padding: 0 0 4px;
}
.media-meter {
  margin: 0 0 12px;
  flex-wrap: wrap;
}
.diary-media progress {
  width: 100%;
  min-width: 0;
  height: 8px;
  accent-color: var(--et-primary, #215649);
}
.media-meter progress {
  flex: 1 1 48px;
}
.media-ready {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 72px), 1fr));
  gap: 6px;
  margin: 8px 0 14px;
}
.media-pick {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 10px 0;
}
.media-pick button,
.media-upload {
  display: flex;
  justify-content: center;
  align-items: center;
  flex: 1 1 66px;
  gap: 6px;
  border: 1px solid var(--et-line, #cad5d0);
  border-radius: var(--et-radius, 12px);
  background: var(--et-soft, #edf4f0);
  color: var(--et-primary, #215649);
  padding: 10px 6px;
  font-weight: 600;
}
.media-pick button {
  flex-direction: column;
  font-size: 0.875rem;
}
.media-pick .van-icon {
  font-size: 22px;
}
.media-upload {
  width: 100%;
  background: var(--et-primary, #215649);
  color: var(--et-on-primary, #fff);
  border: 0;
  margin-top: 12px;
}
.draft-row {
  display: grid;
  grid-template-columns: 56px minmax(0, 1fr) auto;
  align-items: center;
  gap: 4px 8px;
  border-top: 1px solid var(--et-line, #ccd4d1);
  padding-top: 10px;
  margin: 10px 0;
}
.draft-controls {
  grid-column: 2/-1;
  flex-wrap: wrap;
}
.draft-label span {
  display: block;
}
.draft-label span:first-child {
  color: var(--et-text, #152723);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pending-row span {
  flex: 1;
}
.media-error {
  color: var(--et-danger, #a63028);
}
</style>
