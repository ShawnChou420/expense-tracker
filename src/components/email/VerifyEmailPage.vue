<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { absoluteEndpoint } from '../../services/authSession.js'
import LanguageSwitcher from '../LanguageSwitcher.vue'
import { emailMessages } from './emailMessages.js'
import { postConfirmation, takeVerificationLink } from './verificationLink.js'

const emit = defineEmits(['verified', 'done'])
const { t } = useI18n({ useScope: 'local', messages: emailMessages })
let token = takeVerificationLink()
const state = ref(token ? 'ready' : 'invalid')
const busy = ref(false)
const success = computed(() => ['success', 'changed'].includes(state.value))
const retry = computed(() => ['offline', 'limited'].includes(state.value))
let controller

async function confirm() {
  if (busy.value || !token) return
  busy.value = true
  const active = new AbortController()
  controller = active
  const timeout = setTimeout(() => active.abort(), 25_000)
  try {
    const endpoint = absoluteEndpoint('/email-verifications/confirm')
    const result = await postConfirmation(endpoint, token, active.signal)
    if (controller !== active) return
    state.value = result
    if (!retry.value) token = ''
    if (success.value) emit('verified', { changed: result === 'changed' })
  } catch {
    state.value = 'offline'
  } finally {
    clearTimeout(timeout)
    busy.value = false
  }
}

function leave() {
  token = ''
  controller?.abort()
  controller = undefined
  emit('done', { changed: state.value === 'changed', retryVerification: !success.value })
}
onBeforeUnmount(() => {
  token = ''
  controller?.abort()
  controller = undefined
})
</script>

<template>
  <main class="verify-page">
    <header>
      <strong>Expense Tracker</strong>
      <LanguageSwitcher />
    </header>
    <section aria-labelledby="verify-heading">
      <svg class="verify-page__art" viewBox="0 0 120 92" fill="none" aria-hidden="true">
        <path d="M20 26 57 6q3-2 6 0l37 20v50H20Z" stroke="currentColor" stroke-width="2" />
        <rect x="31" y="15" width="58" height="48" rx="3" fill="var(--et-surface, #fff)" stroke="currentColor" stroke-width="2" />
        <path d="M42 26h35M42 34h30M42 42h18" stroke="currentColor" stroke-linecap="round" stroke-width="2" opacity=".55"/>
        <path d="M20 27 60 54l40-27v44q0 5-5 5H25q-5 0-5-5Z" fill="var(--et-soft,#f0f5f1)" stroke="currentColor" stroke-width="2" />
        <path d="m21 73 30-25m18 0 30 25" stroke="currentColor" stroke-width="2" />
        <circle cx="94" cy="66" r="18" fill="currentColor" />
        <g stroke="var(--et-on-primary,#fff)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">
          <path v-if="success" d="m86 66 6 6 10-12" />
          <path v-else-if="state === 'ready'" d="M87 66h14m-6-6 6 6-6 6" />
          <path v-else d="M94 58v9m0 6v.5" />
        </g>
      </svg>
      <div aria-live="polite" aria-atomic="true">
        <h1 id="verify-heading">{{ t(state + 'Title') }}</h1>
        <p>{{ t(state + 'Text') }}</p>
      </div>
      <button v-if="state === 'ready' || retry" type="button" class="verify-page__main" :disabled="busy" @click="confirm">
        {{ busy ? t('saving') : retry ? t('retry') : t('verify') }}
      </button>
      <button type="button" :class="{ 'verify-page__main': !token }" @click="leave">
        {{ t('back') }}
      </button>
    </section>
  </main>
</template>

<style scoped>
.verify-page {
  display: grid;
  grid-template-rows: auto 1fr;
  min-height: 100dvh;
  padding: max(16px,env(safe-area-inset-top)) 20px max(20px,env(safe-area-inset-bottom));
  box-sizing: border-box;
  background: var(--et-bg,#f8f6f0);
  color: var(--et-text,#183d34);
  overflow-wrap: anywhere;
}
.verify-page header {
  width:min(100%, 880px);
  margin:auto;
  display:flex;
  justify-content:space-between;
  align-items:center;
  gap:12px;
}
.verify-page header strong {
  font-size:18px;
}
.verify-page section {
  max-width:410px;
  justify-self:center;
  align-self:center;
  text-align:center;
  padding:28px 0 44px;
}
.verify-page__art {
  width:120px;
  color:var(--et-primary,#234c43);
}
.verify-page h1 {
  font-size:clamp(24px,6vw,32px);
  line-height:1.25;
  text-wrap:balance;
  margin:15px 0 12px;
}
.verify-page p {
  color:var(--et-muted,#445b53);
  line-height:1.65;
  font-size:16px;
  margin:0 0 22px;
}
.verify-page section button {
  border:0;
  display:block;
  width:100%;
  padding:12px 16px;
  font:inherit;
  font-size:16px;
  font-weight:650;
  min-height:48px;
  border-radius:var(--et-radius,12px);
  color:var(--et-primary,#234c43);
  background:transparent;
  cursor:pointer;
  margin-top:8px;
}
.verify-page section .verify-page__main {
  background:var(--et-primary,#234c43);
  color:var(--et-on-primary,#fff);
}
.verify-page section button:disabled { opacity:.7; cursor:wait }
.verify-page section button:focus-visible { outline:3px solid var(--et-primary,#234c43); outline-offset:3px }
</style>
