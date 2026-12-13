<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { showConfirmDialog } from 'vant'
import { authToken } from '../../services/authSession.js'
import { amountsHidden } from '../../services/amountPrivacy.js'
import { accountRepository } from '../../repositories/accountRepository.js'
import { merchantRuleRepository } from '../../repositories/appRepositories.js'
import { autoPayRepository as api } from '../../repositories/autoPayRepository.js'
import { expenseCategoryLabel } from '../../i18n/labels.js'
import { deviceState, payErrorKey } from '../../domain/autoPay.js'
import { useAutoPayText } from './text.js'
import AutoPayGuide from './AutoPayGuide.vue'
import AutoPayInbox from './AutoPayInbox.vue'
import './autopay.css'

const props = defineProps({
  verified: Boolean,
  weeklyBudgetRemainingCents: { type: Number, default: null },
})
const emit = defineEmits(['needs-verification', 'changed', 'manual', 'back'])
const { t, locale } = useAutoPayText()
const status = ref(null)
const error = ref('')
const notice = ref('')
const busy = ref(false)
const loading = ref(false)
const rules = ref(null)
const inbox = ref(null)
const guide = ref(null)
const verified = computed(() => status.value?.verified ?? props.verified)
const devices = computed(() => status.value?.devices || [])
const active = computed(() => devices.value.filter((item) => !item.revokedAt && !item.expired))
const past = computed(() => devices.value.filter((item) => item.revokedAt || item.expired))
const current = computed(() =>
  active.value.length
    ? deviceState(active.value[0])
    : past.value.length
      ? deviceState(past.value[0])
      : 'notLinked',
)
const hasEntries = computed(
  () => status.value?.pendingCount > 0 || devices.value.some((item) => item.firstEventAt),
)
let generation = 0

function time(value) {
  return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  )
}
async function load(withInbox = false) {
  if (!authToken.value || loading.value || busy.value) return
  const request = ++generation
  if (withInbox) inbox.value?.refresh()
  error.value = ''
  loading.value = true
  try {
    const next = await api.status()
    if (request === generation) status.value = next
  } catch (err) {
    if (request === generation) error.value = payErrorKey(err)
  } finally {
    if (request === generation) loading.value = false
  }
}
function notify() {
  emit('changed')
  load()
}
async function update(action, item) {
  if (busy.value || loading.value) return
  const request = generation
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    const direct = action === 'direct'
    if (!direct || !item.directBook) {
      const name = action === 'legacy' ? t('legacy') : item.label
      const ok = await showConfirmDialog({
        title: direct ? t('direct') : t('revoke'),
        message: direct ? t('directHint') : t('revokePrompt', { name }),
        confirmButtonText: direct ? t('next') : t('revoke'),
        cancelButtonText: t('cancel'),
      })
        .then(() => true)
        .catch(() => false)
      if (!ok || request !== generation) return
    }
    if (direct) await api.direct(item.id, !item.directBook)
    else if (action === 'legacy') await accountRepository.revokeQuickEntryKey()
    else await api.revoke(item.id)
    if (request !== generation) return
    if (!direct) notice.value = action === 'legacy' ? 'legacyDone' : 'revokeDone'
    busy.value = false
    notify()
  } catch (err) {
    if (request === generation) error.value = payErrorKey(err)
  } finally {
    if (request === generation) busy.value = false
  }
}

async function readRules(event) {
  if (!event.target.open || rules.value || !authToken.value) return
  const identity = authToken.value
  try {
    const data = await merchantRuleRepository.list()
    if (authToken.value === identity) rules.value = data
  } catch (err) {
    if (authToken.value === identity) error.value = payErrorKey(err)
  }
}
async function forget(rule) {
  if (busy.value) return
  const identity = authToken.value
  busy.value = true
  try {
    const ok = await showConfirmDialog({
      title: t('rules'),
      message: t('forgetRule', { name: rule.merchant }),
      confirmButtonText: t('remove'),
      cancelButtonText: t('cancel'),
    })
      .then(() => true)
      .catch(() => false)
    if (!ok || identity !== authToken.value) return
    await merchantRuleRepository.remove(rule.id)
    if (identity === authToken.value)
      rules.value = rules.value.filter((item) => item.id !== rule.id)
  } catch (err) {
    if (identity === authToken.value) error.value = payErrorKey(err)
  } finally {
    if (identity === authToken.value) busy.value = false
  }
}
function visible() {
  if (document.visibilityState === 'visible') load()
}
watch(
  authToken,
  () => {
    generation++
    status.value = null
    rules.value = null
    error.value = ''
    notice.value = ''
    loading.value = false
    busy.value = false
    load()
  },
  { immediate: true },
)
onMounted(() => document.addEventListener('visibilitychange', visible))
onBeforeUnmount(() => {
  generation++
  document.removeEventListener('visibilitychange', visible)
})
</script>
<template>
  <section class="et-pay ap-page" data-testid="autopay-page">
    <header class="ap-row">
      <button type="button" class="ap-icon" :aria-label="t('back')" @click="emit('back')">
        <van-icon name="arrow-left" />
      </button>
      <h1 class="ap-grow">ET AutoPay</h1>
      <button
        v-if="authToken"
        type="button"
        class="ap-icon"
        :aria-label="t('refresh')"
        :disabled="loading || busy"
        @click="load(true)"
      >
        <van-icon name="replay" />
      </button>
    </header>
    <div class="ap-intro">
      <h2>{{ t('title') }}</h2>
      <p class="ap-sub">{{ t('intro') }}</p>
      <div class="ap-row">
        <strong v-if="status" role="status" class="ap-state">{{ t(current) }}</strong>
        <button type="button" class="ap-secondary" @click="emit('manual')">
          <van-icon name="plus" />{{ t('manual') }}
        </button>
      </div>
    </div>
    <p v-if="!authToken" class="ap-notice">{{ t('guest') }}</p>
    <p v-else-if="loading && !status" role="status" class="ap-sub">{{ t('loading') }}</p>
    <p v-else-if="status && !status.enabled" class="ap-notice">{{ t('paused') }}</p>
    <div v-else-if="status && !verified" class="ap-notice ap-row">
      <span>{{ t('needsEmail') }}</span>
      <button type="button" class="ap-cta" @click="emit('needs-verification')">
        {{ t('verify') }}
      </button>
    </div>
    <p v-if="error" role="alert" class="ap-error">
      {{ t(error) }} <button type="button" @click="load(true)">{{ t('retry') }}</button>
    </p>
    <p v-if="notice" role="status" class="ap-notice">{{ t(notice) }}</p>
    <AutoPayInbox
      v-if="authToken && hasEntries"
      ref="inbox"
      :compact="false"
      :weekly-budget-remaining-cents="weeklyBudgetRemainingCents"
      @changed="notify"
    />
    <section
      v-if="status && (devices.length || status.legacyActive)"
      class="ap-panel ap-stack"
      data-testid="autopay-devices"
    >
      <h2>{{ t('devices') }}</h2>
      <ul v-if="active.length">
        <li v-for="device in active" :key="device.id" class="ap-line">
          <strong>{{ device.label }}</strong>
          <p>{{ t(deviceState(device)) }}</p>
          <small v-if="device.testedAt">{{ t('lastTest') }} · {{ time(device.testedAt) }}</small>
          <small v-if="device.lastEventAt"
            >{{ t('lastEvent') }} · {{ time(device.lastEventAt) }}</small
          >
          <template v-if="device.testedAt">
            <button
              type="button"
              role="switch"
              class="ap-switch"
              :aria-checked="device.directBook"
              :disabled="busy || loading || (!device.directBook && (!status.enabled || !verified))"
              @click="update('direct', device)"
            >
              <van-icon :name="device.directBook ? 'checked' : 'circle'" />{{ t('direct') }}
            </button>
            <small>{{ t('directHint') }}</small>
          </template>
          <div class="ap-row">
            <button
              v-if="verified && status.enabled && device.testedAt"
              type="button"
              :disabled="busy || loading"
              @click="guide?.rotate(device)"
            >
              {{ t('rotate') }}
            </button>
            <button
              type="button"
              class="ap-danger"
              :disabled="busy || loading"
              @click="update('revoke', device)"
            >
              {{ t('revoke') }}
            </button>
          </div>
        </li>
      </ul>
      <div v-if="status.legacyActive" class="ap-line">
        <strong>{{ t('legacy') }}</strong>
        <small>{{ t('legacyHint') }}</small>
        <button
          type="button"
          class="ap-danger"
          :disabled="busy || loading"
          @click="update('legacy')"
        >
          {{ t('revoke') }}
        </button>
      </div>
      <details v-if="past.length">
        <summary>{{ t('history') }}</summary>
        <ul>
          <li v-for="device in past" :key="device.id" class="ap-line">
            <strong>{{ device.label }}</strong> · {{ t(deviceState(device)) }}
            <small>{{ time(device.revokedAt || device.pairedAt) }}</small>
          </li>
        </ul>
      </details>
    </section>
    <AutoPayGuide
      ref="guide"
      :status="status"
      :current-state="current"
      :verified="verified"
      :checking="loading || busy"
      @refresh="load(true)"
      @back="emit('back')"
      @needs-verification="emit('needs-verification')"
    />
    <section class="ap-panel">
      <details v-if="authToken && !amountsHidden" @toggle="readRules">
        <summary>{{ t('rules') }}</summary>
        <small v-if="rules && !rules.length">{{ t('noRules') }}</small>
        <ul v-if="rules">
          <li v-for="rule in rules" :key="rule.id" class="ap-line ap-row">
            <span class="ap-grow"
              >{{ rule.merchant }} · {{ expenseCategoryLabel(rule.category) }}</span
            >
            <button
              type="button"
              class="ap-danger"
              :aria-label="t('forgetRule', { name: rule.merchant })"
              :disabled="busy"
              @click="forget(rule)"
            >
              {{ t('remove') }}
            </button>
          </li>
        </ul>
      </details>
      <h2>{{ t('faq') }}</h2>
      <details v-for="n in 3" :key="n">
        <summary>{{ t('q' + n) }}</summary>
        <p class="ap-sub">{{ t('a' + n) }}</p>
      </details>
      <a
        href="https://support.apple.com/en-au/guide/shortcuts/apd690170742/ios"
        target="_blank"
        rel="noopener noreferrer"
        >{{ t('apple') }}<van-icon name="share-o"
      /></a>
    </section>
    <p class="ap-sub">{{ t('privacy') }}</p>
  </section>
</template>
<style scoped>
.ap-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: min(100%, 640px);
  margin: 0 auto;
  padding-block: 12px calc(92px + env(safe-area-inset-bottom, 0px));
}
.ap-intro {
  display: grid;
  gap: 8px;
}
.ap-state {
  display: inline-flex;
  gap: 8px;
  align-items: center;
  color: var(--pay-strong);
  font-size: 0.95rem;
}
.ap-state:before {
  content: '';
  width: 9px;
  height: 9px;
  flex: none;
  border-radius: 50%;
  background: currentColor;
}
.et-pay .ap-switch {
  padding: 10px 0;
  text-align: start;
}
.ap-switch .van-icon {
  font-size: 1.3em;
  flex-shrink: 0;
}
.ap-line small {
  margin-top: 4px;
}
.ap-line .ap-row {
  margin-top: 8px;
}
details[open] + h2 {
  margin-top: 16px;
}
</style>
