<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  autoPayPlatform,
  autoPayGuideUrl,
  shortcutInstallUrl,
  payErrorKey,
  tutorialUrl,
} from '../../domain/autoPay.js'
import { autoPayRepository as api } from '../../repositories/autoPayRepository.js'
import { authEmail, authToken } from '../../services/authSession.js'
import { loadSetupProgress, saveSetupProgress } from '../../services/quickEntrySetupStore.js'
import { useAutoPayText } from './text.js'
import AutoPayDiagram from './AutoPayDiagram.vue'

const props = defineProps({
  status: Object,
  verified: Boolean,
  checking: Boolean,
  currentState: String,
})
const emit = defineEmits(['needs-verification', 'refresh', 'back', 'manual'])
const { t } = useAutoPayText()
const platform = autoPayPlatform()
const installUrl = shortcutInstallUrl(import.meta.env.VITE_AUTOPAY_SHORTCUT_URL)
const videoUrl = tutorialUrl(import.meta.env.VITE_AUTOPAY_VIDEO_URL)
const publicGuide = platform === 'desktop' ? autoPayGuideUrl(window.location.href) : ''
const qr = ref('')
const phone = platform === 'iphone'
const zoom = ref(null)
const panel = ref(null)
const title = ref(null)
const pairing = ref(null)
const label = ref('iPhone')
const replacing = ref(null)
const busy = ref(false)
const error = ref('')
const copied = ref(false)
const reveal = ref(false)
const now = ref(Date.now())
const step = ref(1)
const open = ref(false)
const viewId = ref(0)
let tick
let initialized = false
const secondsLeft = computed(() =>
  pairing.value
    ? Math.max(0, Math.ceil((Date.parse(pairing.value.expiresAt) - now.value) / 1000))
    : 0,
)
const remaining = computed(
  () => Math.floor(secondsLeft.value / 60) + ':' + String(secondsLeft.value % 60).padStart(2, '0'),
)
const canPair = computed(() => Boolean(props.status?.enabled && props.verified && authToken.value))

function clearCode() {
  window.clearInterval(tick)
  pairing.value = null
  copied.value = false
  reveal.value = false
}

function init() {
  if (initialized || (authToken.value && !props.status)) return
  const saved = loadSetupProgress(authEmail.value)?.guideStep
  const linked = ['received', 'tested'].includes(props.currentState)
  step.value = Number.isInteger(saved) && saved >= 1 && saved <= 6 ? saved : linked ? 6 : 1
  open.value = !linked || Boolean(props.status?.pairingId)
  initialized = true
}
watch(
  () => props.status,
  (status) => {
    init()
    if (pairing.value && status && status.pairingId !== pairing.value.id) {
      clearCode()
      replacing.value = null
    }
  },
  { immediate: true },
)
watch(authToken, () => {
  viewId.value++
  clearCode()
  initialized = false
  replacing.value = null
  label.value = 'iPhone'
  error.value = ''
  busy.value = false
  open.value = false
  step.value = 1
})
onMounted(async () => {
  if (!publicGuide) return
  try {
    const { default: QR } = await import('qrcode')
    qr.value = await QR.toDataURL(publicGuide, { width: 220, margin: 4 })
  } catch {
    qr.value = ''
  }
})
onBeforeUnmount(() => {
  viewId.value++
  clearCode()
})

async function navigate(n) {
  step.value = n
  error.value = ''
  reveal.value = false
  open.value = true
  if (authEmail.value) saveSetupProgress(authEmail.value, { guideStep: n })
  await nextTick()
  title.value?.focus({ preventScroll: true })
  panel.value?.scrollIntoView({ block: 'start' })
}

function rotate(device) {
  clearCode()
  replacing.value = device
  label.value = device.label
  navigate(2)
}
defineExpose({ rotate })

async function issue() {
  if (!canPair.value || busy.value) return
  const run = viewId.value
  busy.value = true
  error.value = ''
  try {
    const created = await api.issue(label.value, replacing.value?.id)
    if (run !== viewId.value) return
    clearCode()
    pairing.value = created
    now.value = Date.now()
    tick = window.setInterval(() => {
      now.value = Date.now()
      if (!secondsLeft.value) {
        clearCode()
        error.value = 'expired'
        emit('refresh')
      }
    }, 1000)
  } catch (err) {
    if (run === viewId.value) error.value = payErrorKey(err)
  } finally {
    if (run === viewId.value) busy.value = false
  }
}
async function copy() {
  const code = pairing.value?.code
  if (!code || !secondsLeft.value) return
  try {
    await navigator.clipboard.writeText(code)
    if (pairing.value?.code === code) copied.value = true
  } catch {
    if (pairing.value?.code === code) reveal.value = true
  }
}
async function cancelCode() {
  const id = pairing.value?.id || props.status?.pairingId
  if (!id || busy.value) return
  const run = viewId.value
  busy.value = true
  error.value = ''
  try {
    await api.cancel(id)
    if (run !== viewId.value) return
    clearCode()
    replacing.value = null
    emit('refresh')
  } catch (err) {
    if (run === viewId.value) error.value = payErrorKey(err)
  } finally {
    if (run === viewId.value) busy.value = false
  }
}
function onInstall() {
  if (authToken.value) api.installOpened().catch(() => {})
}
</script>
<template>
  <section ref="panel" class="ap-panel ap-stack" data-testid="autopay-guide">
    <div class="ap-row">
      <h2>{{ t('guide') }}</h2>
      <button v-if="!open" type="button" class="ap-secondary" @click="navigate(step)">
        {{ t('openGuide') }}
      </button>
    </div>
    <p v-if="platform === 'android'" class="ap-notice">{{ t('android') }}</p>
    <template v-if="open">
      <div class="ap-steps">
        <span class="ap-caption">{{ t('guideProgress', { step }) }}</span>
        <div class="ap-step-track" aria-hidden="true">
          <i v-for="n in 6" :key="n" :class="{ past: n <= step }"></i>
        </div>
      </div>
      <h3 ref="title" tabindex="-1">{{ t('s' + step) }}</h3>
      <figure>
        <button
          type="button"
          class="ap-preview"
          :aria-label="t('zoom') + ' · ' + t('s' + step)"
          @click="zoom?.showModal()"
        >
          <AutoPayDiagram :step="step" />
        </button>
        <figcaption class="ap-caption">{{ t('diagram') }}</figcaption>
      </figure>
      <p>{{ t('d' + step) }}</p>
      <template v-if="step === 1">
        <a
          v-if="phone && installUrl && status?.enabled"
          class="ap-cta"
          :href="installUrl"
          target="_blank"
          rel="noopener noreferrer"
          data-testid="autopay-install"
          @click="onInstall"
          >{{ t('s1') }}</a
        >
        <p v-else-if="!installUrl && platform !== 'android'" class="ap-notice">{{ t('noLink') }}</p>
        <p v-if="platform !== 'android'" class="ap-sub">{{ t('native') }}</p>
        <div v-if="qr" class="ap-qr">
          <img :src="qr" width="112" height="112" :alt="t('desktop')" />
          <div><strong>{{ t('desktop') }}</strong><small>{{ t('qrHint') }}</small></div>
        </div>
      </template>
      <template v-if="step === 2 && platform !== 'android'">
        <p v-if="!authToken" class="ap-notice">{{ t('guest') }}</p>
        <template v-else-if="!verified">
          <p>{{ t('needsEmail') }}</p>
          <button type="button" class="ap-cta" @click="emit('needs-verification')">
            {{ t('verify') }}
          </button>
        </template>
        <template v-else-if="canPair">
          <p v-if="replacing" class="ap-notice">{{ t('rotateHint', { name: replacing.label }) }}</p>
          <form v-if="!pairing" class="ap-stack" @submit.prevent="issue">
            <p v-if="status?.pairingId" class="ap-sub">{{ t('activeCode') }}</p>
            <label
              >{{ t('label') }}<input v-model.trim="label" maxlength="40" autocomplete="off"
            /></label>
            <button
              type="submit"
              class="ap-cta"
              :disabled="busy || checking"
              data-testid="autopay-create-code"
            >
              {{ t('generate') }}
            </button>
          </form>
          <div v-else class="ap-stack" data-testid="autopay-pairing">
            <p class="ap-notice">{{ t('expires', { time: remaining }) }}</p>
            <button type="button" class="ap-cta" :disabled="!secondsLeft" @click="copy">
              {{ t('copy') }}
            </button>
            <span v-if="copied" role="status" class="ap-sub">{{ t('copied') }}</span>
            <label v-if="reveal"
              >{{ t('copyManual') }}
              <input
                :value="pairing.code"
                type="text"
                :aria-label="t('code')"
                readonly
                autocomplete="off"
                autocapitalize="off"
                spellcheck="false"
                @focus="$event.target.select()"
              />
            </label>
          </div>
          <button
            v-if="pairing || status?.pairingId"
            type="button"
            :disabled="busy"
            @click="cancelCode"
          >
            {{ t('cancelCode') }}
          </button>
        </template>
      </template>
      <a v-if="phone && step > 1" class="ap-secondary" href="shortcuts://">{{
        t('openShortcuts')
      }}</a>
      <template v-if="(step === 2 || step === 6) && authToken">
        <p v-if="currentState" class="ap-sub" role="status">{{ t(currentState) }}</p>
        <button
          type="button"
          class="ap-secondary"
          :disabled="checking || busy"
          @click="emit('refresh')"
        >
          <van-icon name="replay" />{{ t('check') }}
        </button>
      </template>
      <p v-if="error" class="ap-error" role="alert">{{ t(error) }}</p>
      <div class="ap-row">
        <button v-if="step > 1" type="button" :disabled="busy" @click="navigate(step - 1)">
          {{ t('previous') }}
        </button>
        <button v-else type="button" @click="emit('back')">{{ t('later') }}</button>
        <button
          v-if="step < 6"
          type="button"
          class="ap-cta"
          :disabled="busy"
          data-testid="autopay-next"
          @click="navigate(step + 1)"
        >
          {{ t('next') }}<van-icon name="arrow" />
        </button>
        <button v-else type="button" class="ap-cta" @click="open = false">{{ t('close') }}</button>
      </div>
      <dialog ref="zoom" class="ap-dialog">
        <AutoPayDiagram :step="step" class="ap-large" />
        <button type="button" class="ap-close" autofocus @click="zoom?.close()">
          {{ t('close') }}
        </button>
      </dialog>
    </template>
    <a v-if="videoUrl" :href="videoUrl" target="_blank" rel="noreferrer noopener">{{
      t('video')
    }}</a>
  </section>
</template>

<style scoped>
.ap-steps {
  display: grid;
  gap: 8px;
}
.ap-step-track {
  display: flex;
  gap: 6px;
}
.ap-step-track i {
  background: var(--pay-rule);
  flex: 1;
  height: 5px;
  border-radius: 4px;
}
.ap-step-track .past {
  background: var(--pay-strong);
}
.et-pay .ap-preview {
  padding: 0;
  width: 100%;
  font-weight: 500;
}
.ap-preview + figcaption {
  margin-top: 8px;
}
.ap-large {
  font-size: 1.3rem;
}
.ap-close {
  width: 100%;
}
.ap-qr {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}
.ap-qr div {
  flex: 1 1 110px;
}
.ap-qr img {
  image-rendering: pixelated;
}
</style>
