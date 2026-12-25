<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { renderGoogleButton } from '../services/googleIdentity.js'

const props = defineProps({ clientId: { type: String, required: true }, disabled: Boolean })
const emit = defineEmits(['credential', 'error'])
const { t, locale } = useI18n()
const host = ref(null)
const width = ref(0)
const failed = ref(false)
const retry = ref(0)
let observer

function measure() {
  width.value = Math.min(host.value?.clientWidth || 0, 400)
}
onMounted(() => {
  measure()
  observer = new ResizeObserver(measure)
  observer.observe(host.value)
})
onBeforeUnmount(() => observer?.disconnect())

watch(
  [width, locale, () => props.clientId, () => props.disabled, retry],
  async (_, __, onCleanup) => {
    const element = host.value
    if (!element || !width.value || props.disabled || !props.clientId) return
    const controller = new AbortController()
    const { signal } = controller
    onCleanup(() => controller.abort())
    failed.value = false
    function fail() {
      if (signal.aborted) return
      element.replaceChildren()
      failed.value = true
      emit('error')
    }
    try {
      await renderGoogleButton(element, {
        clientId: props.clientId,
        width: width.value,
        locale: locale.value,
        signal,
        onError: fail,
        onCredential(credential) {
          if (!signal.aborted && !props.disabled) emit('credential', credential)
        },
      })
    } catch {
      fail()
    }
  },
  { flush: 'post' },
)
</script>

<template>
  <div class="google-button" :inert="disabled" :aria-disabled="disabled">
    <div ref="host" class="google-button__host" :class="{ 'is-empty': failed }"></div>
    <div v-if="failed" class="google-button__problem" role="status">
      <span>{{ t('auth.googleUnavailable') }}</span>
      <button type="button" :disabled="disabled" @click="retry++">{{ t('common.retry') }}</button>
    </div>
  </div>
</template>

<style scoped>
.google-button {
  min-width: 0;
  width: 100%;
}
.google-button[aria-disabled='true'] {
  opacity: 0.55;
  pointer-events: none;
}
.google-button__host {
  display: grid;
  place-items: center;
  width: 100%;
  min-width: 0;
  min-height: 44px;
}
.google-button__host.is-empty {
  min-height: 0;
}
.google-button__problem {
  display: flex;
  gap: 10px;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  line-height: 1.5;
  color: var(--et-accent);
}
.google-button__problem button {
  flex: none;
  min-height: 44px;
  min-width: 44px;
  background: transparent;
  border: 0;
  font: inherit;
  font-weight: bold;
  color: var(--et-primary, #1463b6);
}
</style>
