<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { apiRequest, authEmail, authToken, hasPassword } from '../../services/authSession.js'
import { emailMessages } from './emailMessages.js'

const props = defineProps({ compact: Boolean })
const emit = defineEmits(['verified', 'changed', 'dismiss'])
const { t, locale } = useI18n({ useScope: 'local', messages: emailMessages })
const status = ref(null)
const loading = ref(false)
const busy = ref(false)
const editing = ref(false)
const error = ref('')
const notice = ref('')
const address = ref('')
const password = ref('')
const firstInput = ref(null)
const seconds = ref(0)
const path = '/email-verifications/'
const needsConfirmation = computed(() => !status.value?.verified || status.value?.pendingChange)
const shown = computed(() => Boolean(authToken.value) && (!props.compact || needsConfirmation.value))
const waiting = computed(() => ['SENT', 'DELIVERED', 'DELAYED', 'QUEUED'].includes(status.value?.delivery))
const hint = computed(() => {
  const delivery = status.value?.delivery
  return { QUEUED: 'queued', DELAYED: 'delayed', BOUNCED: 'bounced', FAILED: 'failed', EXPIRED: 'expiredHint' }[delivery] ||
    (waiting.value ? 'pendingHelp' : '')
})
let sequence = 0
let poll
let timer

function countdown(delay) {
  clearInterval(timer)
  const end = Date.now() + Math.max(0, delay) * 1000
  function tick() {
    seconds.value = Math.max(0, Math.ceil((end - Date.now()) / 1000))
    if (!seconds.value) clearInterval(timer)
  }
  tick()
  if (seconds.value) timer = setInterval(tick, 1000)
}

function stopEditing() {
  editing.value = false
  address.value = ''
  password.value = ''
  error.value = ''
  notice.value = ''
}

function startEditing() {
  if (!hasPassword.value) return
  stopEditing()
  editing.value = true
  nextTick(() => firstInput.value?.focus())
}

function reset() {
  sequence++
  clearTimeout(poll)
  countdown(0)
  loading.value = false
  busy.value = false
  status.value = null
  stopEditing()
}

function displayError(failure) {
  if (failure?.status === 429) return 'restricted'
  if (failure?.status === 503 && failure?.message === 'DISABLED') return 'unavailable'
  if (failure?.status === 400) return failure.message?.includes('密碼') ? 'passwordError' : 'invalidAddress'
  return 'network'
}

async function refresh(manual = false) {
  if (!authToken.value || loading.value) return
  clearTimeout(poll)
  const request = ++sequence
  loading.value = true
  error.value = ''
  if (manual) notice.value = ''
  try {
    const result = await apiRequest(path + 'status')
    if (request !== sequence) return
    const old = status.value
    status.value = result
    countdown(result.resendAfterSeconds || 0)
    if (result.verified && !old?.verified && (old || props.compact || manual)) {
      emit('verified')
    } else if (old?.pendingChange && !result.pendingChange) {
      emit('changed')
    }
    if (manual && needsConfirmation.value && waiting.value) notice.value = 'pending'
    // Poll briefly to surface a dispatch failure. Waiting for a click needs no background traffic.
    if (result.delivery === 'QUEUED') poll = setTimeout(refreshIfVisible, 3000)
  } catch (failure) {
    if (request === sequence) error.value = displayError(failure)
  } finally {
    if (request === sequence) loading.value = false
  }
}

function refreshIfVisible() {
  if (document.visibilityState === 'visible' && !busy.value && !editing.value && needsConfirmation.value) {
    refresh()
  }
}

async function submit(action) {
  if (!authToken.value || busy.value || loading.value) return
  if (action !== 'cancel' && seconds.value > 0) return
  error.value = ''
  notice.value = ''
  const body = { locale: locale.value }
  if (action === 'change') {
    const email = address.value.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 100 || email.toLowerCase() === authEmail.value?.toLowerCase()) {
      error.value = 'invalidAddress'
      return
    }
    if (!password.value) {
      error.value = 'passwordError'
      return
    }
    body.newEmail = email
    body.currentPassword = password.value
  }
  busy.value = true
  const request = ++sequence
  try {
    await apiRequest(path + (action === 'cancel' ? 'cancel' : 'request'), {
      method: 'POST', body: action === 'cancel' ? {} : body,
    })
    if (request !== sequence) return
    stopEditing()
    if (action !== 'cancel') countdown(60)
    emit('changed')
  } catch (failure) {
    if (request !== sequence) return
    error.value = displayError(failure)
    password.value = ''
    return
  } finally {
    if (request === sequence) busy.value = false
  }
  await refresh()
}

function dismiss() {
  stopEditing()
  emit('dismiss')
}
watch(authToken, () => { reset(); refresh() }, { immediate: true })
onMounted(() => {
  document.addEventListener('visibilitychange', refreshIfVisible)
  window.addEventListener('focus', refreshIfVisible)
})
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', refreshIfVisible)
  window.removeEventListener('focus', refreshIfVisible)
  reset()
})
defineExpose({ refresh })
</script>

<template>
  <section v-if="shown" class="email-panel" :class="{ 'email-panel--compact': compact }" :aria-label="t('verify')">
    <div class="email-panel__title">
      <van-icon :name="status?.verified ? 'passed' : 'envelop-o'" aria-hidden="true" />
      <h3>{{ t(status?.verified ? 'verified' : 'verify') }}</h3>
      <button v-if="compact" type="button" class="email-panel__later" :disabled="busy" @click="dismiss">{{ t('later') }}</button>
    </div>
    <p v-if="!status && loading" role="status">{{ t('loading') }}</p>
    <template v-if="status">
      <p v-if="status.maskedEmail" class="email-panel__address" dir="ltr">{{ status.maskedEmail }}</p>
      <p v-if="!status.available && needsConfirmation">{{ t('unavailable') }}</p>
      <template v-else-if="status.available">
        <p v-if="!status.verified && !editing">{{ t('verifyWhy') }}</p>
        <div v-if="!editing && hint" class="email-panel__notice" :class="{ 'email-panel__problem': !waiting }" role="status">
          <strong v-if="waiting">{{ t('sentTo', { email: status.pendingEmail }) }}</strong>
          <p>{{ t(hint) }}</p>
          <p v-if="status.pendingChange">{{ t('changeInfo') }}</p>
        </div>
        <form v-if="editing" novalidate @submit.prevent="submit('change')" @keydown.esc.prevent="stopEditing">
          <p>{{ t('changeInfo') }}</p>
          <label>
            {{ t('newEmail') }}
            <input ref="firstInput" v-model="address" type="email" inputmode="email" autocomplete="email"
              maxlength="100" required spellcheck="false" autocapitalize="none" :disabled="busy" />
          </label>
          <label>
            {{ t('password') }}
            <input v-model="password" type="password" required autocomplete="current-password" maxlength="128" :disabled="busy" />
          </label>
          <div class="email-panel__actions">
            <button type="submit" class="email-panel__primary" :disabled="busy || loading || seconds > 0">
              {{ busy ? t('saving') : seconds ? t('resendIn', { seconds }) : t('send') }}
            </button>
            <button type="button" :disabled="busy" @click="stopEditing">{{ t('cancel') }}</button>
          </div>
        </form>
        <div v-else class="email-panel__actions">
          <button v-if="needsConfirmation && status.maskedEmail" type="button" class="email-panel__primary"
            :disabled="busy || seconds > 0 || loading" @click="status.pendingChange ? startEditing() : submit('verify')">
            {{ busy ? t('saving') : seconds ? t('resendIn', { seconds }) : (status.delivery === 'NONE' ? t('send') : t('resend')) }}
          </button>
          <button v-if="waiting" type="button" :disabled="busy || loading" @click="refresh(true)">{{ t('check') }}</button>
          <button v-if="status.pendingChange" type="button" :disabled="busy || loading" @click="submit('cancel')">{{ t('cancelChange') }}</button>
          <button v-if="hasPassword" type="button" :disabled="busy" :class="{ 'email-panel__primary': !status.maskedEmail }" @click="startEditing">
            {{ t(status.maskedEmail ? 'change' : 'add') }}
          </button>
        </div>
      </template>
    </template>
    <p v-if="notice && !error && waiting" role="status">{{ t(notice) }}</p>
    <div v-if="error" role="alert" class="email-panel__problem">
      {{ t(error) }}
      <button v-if="error === 'network'" type="button" :disabled="loading" @click="refresh(true)">{{ t('retry') }}</button>
    </div>
  </section>
</template>

<style scoped>
.email-panel {
  display:grid;
  gap:10px;
  padding:16px;
  background:var(--et-surface,#fff);
  color:var(--et-text,#183d34);
  border:1px solid var(--et-line,#d7e1db);
  border-radius:var(--et-radius,14px);
  overflow-wrap:anywhere;
  container-type:inline-size;
}
.email-panel__title {display:flex; align-items:center; gap:10px}
.email-panel__title .van-icon {font-size:22px;color:var(--et-primary,#234c43)}
.email-panel h3 { margin:0; flex:1; font-size:17px; line-height:1.35 }
.email-panel p {margin:0; font-size:15px; line-height:1.55;color:var(--et-muted,#435850)}
.email-panel .email-panel__address {font-weight:600; color:var(--et-text,#183d34)}
.email-panel .email-panel__later {max-width:38%;margin-block:-8px;color:var(--et-muted,#435850)}
.email-panel__notice {display:grid;gap:6px;background:var(--et-soft,#edf5ef);padding:12px;border-radius:var(--et-radius,12px)}
.email-panel .email-panel__problem,.email-panel .email-panel__problem p {color:var(--et-danger,#a23324);font-size:15px;line-height:1.5}
.email-panel form,.email-panel label {display:grid;gap:8px;min-width:0}
.email-panel label {font-weight:600;font-size:15px}
.email-panel input {
  width:100%;min-width:0;min-height:46px;
  padding:10px 12px;box-sizing:border-box;
  border:1px solid var(--et-line,#ccd6cf);
  border-radius:var(--et-radius,10px);
  color:var(--et-text,#183d34);
  background:var(--et-bg,#f8faf9);
  font:inherit;font-size:16px;font-weight:400;
  scroll-margin-block:100px 32dvh;
}
.email-panel__actions {display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center}
.email-panel button {
  display:inline-flex;justify-content:center;align-items:center;
  font:inherit;font-size:15px;font-weight:650;
  color:var(--et-primary,#234c43);background:transparent;border:0;
  min-height:44px;white-space:normal;line-height:1.4;
  padding:8px 6px;border-radius:var(--et-radius,10px);cursor:pointer;
}
.email-panel button.email-panel__primary {background:var(--et-primary,#234c43);color:var(--et-on-primary,#fff);padding-inline:16px}
.email-panel button:disabled {opacity:.65;cursor:default}
.email-panel :is(button,input):focus-visible {outline:2px solid var(--et-primary,#234c43);outline-offset:2px}
@container (max-width: 340px) {
  .email-panel__actions .email-panel__primary {width:100%}
}
</style>
