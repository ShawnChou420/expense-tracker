<script setup>
// Apple Pay 自動記帳設定精靈（四步驟）：安裝捷徑 → 一鍵連結帳號 → 設定交易自動化 → 完成與驗證。
// 全頁顯示（不疊多層 popup）。完成狀態以後端為準：只有後端確認配對才顯示已連結，收到真實消費才顯示運作正常。
// 瀏覽器無法查詢使用者裝了哪些捷徑，所以「已安裝」只靠使用者確認與後續配對結果判斷。
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { showImagePreview, showToast } from 'vant'
import { useI18n } from 'vue-i18n'
import { localizeMessage } from '../i18n/messages.js'
import { accountRepository } from '../repositories/accountRepository.js'
import { authEmail, authToken } from '../services/authSession.js'
import { useQuickEntryWizard } from '../composables/useQuickEntryWizard.js'
import { loadSetupProgress, saveSetupProgress } from '../services/quickEntrySetupStore.js'
import {
  AUTO_CHECK_INTERVAL_MS,
  firstAutoExpense,
  isAppleMobile,
  isSetupConfirmed,
  pairingOutcome,
  pairingRunUrl,
  shouldKeepAutoChecking,
  wizardStartStep,
} from '../domain/quickEntry.js'
import { expenseRepository } from '../repositories/appRepositories.js'
import { expenseCategoryLabel } from '../i18n/labels.js'
import { formatAud } from '../domain/money.js'
import { QUICK_ENTRY_SHORTCUT_NAME, QUICK_ENTRY_SHORTCUT_URL } from '../config/quickEntry.js'

const emit = defineEmits(['done'])
const { t } = useI18n()
const wizard = useQuickEntryWizard()
const iphone = isAppleMobile()
const shortcutUrl = QUICK_ENTRY_SHORTCUT_URL
const shortcutName = QUICK_ENTRY_SHORTCUT_NAME
const IMAGE_BASE = `${import.meta.env.BASE_URL || '/'}images/quick-entry/`

const step = ref(1)
const status = ref(null)
const statusFailed = ref(false)
const installOpened = ref(false)
const busy = ref(false)
/** 這次配對：網址只在記憶體，不存配對碼 */
const pairing = ref(/** @type {null | { id: string, url: string }} */ (null))
/** waiting | linked | expired | failed | unknown | network */
const pairResult = ref('')
const checking = ref(false)
const automationIndex = ref(0)

const confirmed = computed(() => isSetupConfirmed(status.value))
const verified = computed(() => status.value?.setupState === 'VERIFIED')
const hadKey = computed(() => Boolean(status.value?.active))

const AUTOMATION_STEPS = [
  { image: '03-open-automation', text: 'automation1' },
  { image: '03-open-automation', text: 'automation2' },
  { image: '04-select-transaction', text: 'automation3' },
  { image: '04-select-transaction', text: 'automation4' },
  { image: '05-select-card', text: 'automation5' },
  { image: '06-run-immediately', text: 'automation6' },
  { image: '07-select-shortcut', text: 'automation7' },
  { image: '08-completed', text: 'automation8' },
]
const automationStep = computed(() => AUTOMATION_STEPS[automationIndex.value])
const imageSrc = (name) => `${IMAGE_BASE}${name}.svg`
function preview(name) {
  showImagePreview({ images: [imageSrc(name)], closeable: true })
}

async function loadStatus() {
  if (!authToken.value) return
  try {
    status.value = await accountRepository.quickEntryStatus()
    statusFailed.value = false
  } catch {
    statusFailed.value = true
  }
}

async function start() {
  installOpened.value = false
  pairing.value = null
  pairResult.value = ''
  automationIndex.value = 0
  await loadStatus()
  step.value = wizardStartStep(status.value, loadSetupProgress(authEmail.value))
}
watch(
  () => wizard.isOpen.value,
  (open) => {
    if (open) start()
  },
)
// 切換帳號或登出：關掉精靈，避免沿用上一位使用者的狀態
watch(authToken, () => {
  if (wizard.isOpen.value) wizard.close()
  status.value = null
  pairing.value = null
})

function back() {
  if (step.value > 1) step.value -= 1
  else wizard.close()
}
function goto(next) {
  step.value = next
}

// ---- Step 1：安裝捷徑 ----
function openInstall() {
  installOpened.value = true
}
function confirmInstalled() {
  saveSetupProgress(authEmail.value, { installed: true })
  goto(2)
}

// ---- Step 2：一鍵連結 ----
async function startPairing() {
  if (busy.value || !iphone) return
  busy.value = true
  pairResult.value = ''
  try {
    const created = await accountRepository.pairQuickEntry()
    const url = pairingRunUrl(shortcutName, created.pairingCode)
    pairing.value = { id: created.pairingId, url }
    saveSetupProgress(authEmail.value, { pairingId: created.pairingId, installed: true })
    pairResult.value = 'waiting'
    // 非同步後才跳轉，Safari 可能擋下：畫面同時提供需要點擊的「開啟捷徑」按鈕
    window.location.href = url
  } catch (error) {
    showToast(localizeMessage(error instanceof Error ? error.message : String(error)))
  } finally {
    busy.value = false
  }
}

async function checkPairing({ quiet = false } = {}) {
  const pairingId = pairing.value?.id || loadSetupProgress(authEmail.value)?.pairingId
  if (!pairingId || checking.value) return
  checking.value = true
  try {
    const result = await accountRepository.quickEntryPairStatus(pairingId)
    pairResult.value = pairingOutcome(result.state)
    if (pairResult.value === 'linked') {
      await loadStatus()
      wizard.changed()
      showToast(t('quickEntryWizard.linkedToast'))
      goto(3)
    }
  } catch (error) {
    pairResult.value = 'network'
    if (!quiet) showToast(localizeMessage(error instanceof Error ? error.message : String(error)))
  } finally {
    checking.value = false
  }
}

// 從捷徑 App 切回來：重新讀配對與設定狀態（只在精靈開著時，最多 5 次、間隔 2 秒）
let pollTimer = 0
function onVisible() {
  if (document.visibilityState !== 'visible' || !wizard.isOpen.value) return
  loadStatus()
  if (step.value !== 2 || !pairing.value) return
  let attempts = 0
  window.clearInterval(pollTimer)
  const tick = async () => {
    attempts += 1
    await checkPairing({ quiet: true })
    if (pairResult.value !== 'waiting' || attempts >= 5) window.clearInterval(pollTimer)
  }
  tick()
  pollTimer = window.setInterval(tick, 2000)
}
onMounted(() => document.addEventListener('visibilitychange', onVisible))
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisible)
  window.clearInterval(pollTimer)
})

// ---- Step 3：自動化 ----
function automationDone() {
  saveSetupProgress(authEmail.value, { automationDone: true })
  goto(4)
}

// ---- Step 4：等待並確認第一筆消費 ----
// 使用者通常會離開去付款：回到這個畫面時立刻檢查，停留時每幾秒檢查一次，最多 10 分鐘
const firstEntry = ref(/** @type {any} */ (null))
const autoCheckStopped = ref(false)
const waitingFirst = computed(
  () => wizard.isOpen.value && step.value === 4 && confirmed.value && !verified.value,
)
let autoCheckTimer = /** @type {ReturnType<typeof setInterval> | null} */ (null)
function stopAutoCheck() {
  if (autoCheckTimer) clearInterval(autoCheckTimer)
  autoCheckTimer = null
}
async function loadFirstEntry() {
  try {
    firstEntry.value = firstAutoExpense(await expenseRepository.list())
  } catch {
    firstEntry.value = null
  }
}
async function checkFirstPayment() {
  if (checking.value) return
  checking.value = true
  try {
    await loadStatus()
  } finally {
    checking.value = false
  }
}
watch(
  waitingFirst,
  (waiting) => {
    stopAutoCheck()
    if (!waiting) return
    autoCheckStopped.value = false
    const startedAt = Date.now()
    autoCheckTimer = setInterval(() => {
      if (!shouldKeepAutoChecking({ startedAt, now: Date.now() })) {
        stopAutoCheck()
        autoCheckStopped.value = true
        return
      }
      if (document.visibilityState === 'visible') checkFirstPayment()
    }, AUTO_CHECK_INTERVAL_MS)
  },
  { immediate: true },
)
function onVisibilityChange() {
  if (document.visibilityState === 'visible' && waitingFirst.value) checkFirstPayment()
}
onMounted(() => document.addEventListener('visibilitychange', onVisibilityChange))
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibilityChange)
  stopAutoCheck()
})
// 收到第一筆：顯示使用者自己的那一筆，讓他確認分類（不是範例）
watch(
  () => [verified.value, step.value, wizard.isOpen.value],
  ([isVerified, current, open]) => {
    if (isVerified && current === 4 && open) loadFirstEntry()
    if (!open) firstEntry.value = null
  },
)

function finish() {
  wizard.close()
  emit('done')
}
</script>

<template>
  <van-popup
    :show="wizard.isOpen.value"
    position="right"
    class="qe-wizard"
    :style="{ width: '100%', height: '100%' }"
    :close-on-popstate="true"
    @update:show="(value) => !value && wizard.close()"
  >
    <div class="qe-wizard__frame" role="dialog" aria-modal="true" aria-labelledby="qe-wizard-title">
      <header class="qe-wizard__head">
        <button
          type="button"
          class="qe-wizard__back"
          :aria-label="t('quickEntryWizard.back')"
          @click="back"
        >
          <van-icon name="arrow-left" />
        </button>
        <span class="qe-wizard__brand">{{ t('quickEntry.title') }}</span>
        <button
          type="button"
          class="qe-wizard__close"
          :aria-label="t('quickEntryWizard.close')"
          @click="wizard.close()"
        >
          <van-icon name="cross" />
        </button>
      </header>
      <div
        class="qe-wizard__progress"
        :aria-label="t('quickEntryWizard.progress', { step, total: 4 })"
      >
        <span>{{ t('quickEntryWizard.progress', { step, total: 4 }) }}</span>
        <div class="qe-wizard__bar"><i :style="{ width: `${step * 25}%` }" /></div>
      </div>

      <main class="qe-wizard__body">
        <p v-if="!iphone" class="qe-wizard__notice">{{ t('quickEntryWizard.iphoneOnly') }}</p>
        <p v-if="statusFailed" class="qe-wizard__notice">
          {{ t('quickEntryWizard.statusFailed') }}
        </p>

        <!-- Step 1：安裝捷徑 -->
        <section v-if="step === 1" class="qe-wizard__step">
          <h2 id="qe-wizard-title">{{ t('quickEntryWizard.installTitle') }}</h2>
          <p>{{ t('quickEntryWizard.installBody') }}</p>
          <div class="qe-wizard__shortcut">
            <van-icon name="apps-o" />
            <div>
              <strong>{{ shortcutName }}</strong>
              <small>{{ t('quickEntryWizard.shortcutCard') }}</small>
            </div>
          </div>
          <figure class="qe-wizard__figure">
            <button
              type="button"
              :aria-label="t('quickEntryWizard.enlarge')"
              @click="preview('01-install-shortcut')"
            >
              <img
                :src="imageSrc('01-install-shortcut')"
                :alt="t('quickEntryWizard.alt.install')"
                loading="lazy"
                width="240"
                height="420"
              />
            </button>
            <figcaption>{{ t('quickEntryWizard.illustration') }}</figcaption>
          </figure>
          <p v-if="!shortcutUrl" class="qe-wizard__notice">
            {{ t('quickEntryWizard.notOpenYet') }}
          </p>
          <p v-else-if="installOpened" class="qe-wizard__hint">
            {{ t('quickEntryWizard.installReturned') }}
          </p>
        </section>

        <!-- Step 2：連結帳號 -->
        <section v-else-if="step === 2" class="qe-wizard__step">
          <h2 id="qe-wizard-title">{{ t('quickEntryWizard.linkTitle') }}</h2>
          <p>{{ t('quickEntryWizard.linkBody') }}</p>
          <figure class="qe-wizard__figure">
            <button
              type="button"
              :aria-label="t('quickEntryWizard.enlarge')"
              @click="preview('02-link-account')"
            >
              <img
                :src="imageSrc('02-link-account')"
                :alt="t('quickEntryWizard.alt.link')"
                loading="lazy"
                width="240"
                height="420"
              />
            </button>
            <figcaption>{{ t('quickEntryWizard.illustration') }}</figcaption>
          </figure>
          <p v-if="hadKey && !pairing" class="qe-wizard__hint">
            {{ t('quickEntryWizard.relinkWarning') }}
          </p>
          <div v-if="pairing" class="qe-wizard__pairing" role="status" aria-live="polite">
            <p v-if="pairResult === 'waiting'">
              {{ t('quickEntryWizard.waiting', { name: shortcutName }) }}
            </p>
            <template v-else-if="pairResult === 'expired'">
              <strong>{{ t('quickEntryWizard.expiredTitle') }}</strong>
              <ul>
                <li>{{ t('quickEntryWizard.troubleInstalled', { name: shortcutName }) }}</li>
                <li>{{ t('quickEntryWizard.troubleName', { name: shortcutName }) }}</li>
                <li>{{ t('quickEntryWizard.troubleAllow') }}</li>
              </ul>
            </template>
            <p v-else-if="pairResult === 'failed'">{{ t('quickEntryWizard.failed') }}</p>
            <p v-else-if="pairResult === 'network'">{{ t('quickEntryWizard.network') }}</p>
            <a class="qe-wizard__link-button" :href="pairing.url">{{
              t('quickEntryWizard.openShortcut')
            }}</a>
            <button
              type="button"
              class="qe-wizard__text-button"
              :disabled="checking"
              @click="checkPairing()"
            >
              {{ checking ? t('quickEntryWizard.checking') : t('quickEntryWizard.recheck') }}
            </button>
          </div>
        </section>

        <!-- Step 3：交易自動化 -->
        <section v-else-if="step === 3" class="qe-wizard__step">
          <h2 id="qe-wizard-title">{{ t('quickEntryWizard.automationTitle') }}</h2>
          <p>{{ t('quickEntryWizard.automationBody') }}</p>
          <div class="qe-wizard__carousel">
            <figure class="qe-wizard__figure">
              <button
                type="button"
                :aria-label="t('quickEntryWizard.enlarge')"
                @click="preview(automationStep.image)"
              >
                <img
                  :src="imageSrc(automationStep.image)"
                  :alt="t(`quickEntryWizard.${automationStep.text}`, { name: shortcutName })"
                  loading="lazy"
                  width="240"
                  height="420"
                />
              </button>
              <figcaption>{{ t('quickEntryWizard.illustration') }}</figcaption>
            </figure>
            <p class="qe-wizard__sub-step">
              <b>{{ automationIndex + 1 }} / {{ AUTOMATION_STEPS.length }}</b>
              {{ t(`quickEntryWizard.${automationStep.text}`, { name: shortcutName }) }}
            </p>
            <div class="qe-wizard__carousel-nav">
              <button type="button" :disabled="automationIndex === 0" @click="automationIndex -= 1">
                <van-icon name="arrow-left" /> {{ t('quickEntryWizard.previous') }}
              </button>
              <button
                type="button"
                :disabled="automationIndex === AUTOMATION_STEPS.length - 1"
                @click="automationIndex += 1"
              >
                {{ t('quickEntryWizard.next') }} <van-icon name="arrow" />
              </button>
            </div>
          </div>
          <details class="qe-wizard__alt">
            <summary>{{ t('quickEntryWizard.altTitle') }}</summary>
            <ol>
              <li>{{ t('quickEntryWizard.alt1') }}</li>
              <li>{{ t('quickEntryWizard.alt2', { name: shortcutName }) }}</li>
              <li>{{ t('quickEntryWizard.alt3') }}</li>
            </ol>
          </details>
          <p class="qe-wizard__hint">{{ t('quickEntryWizard.audOnly') }}</p>
        </section>

        <!-- Step 4：完成 -->
        <section v-else class="qe-wizard__step">
          <h2 id="qe-wizard-title">
            {{
              verified
                ? t('quickEntryWizard.verifiedTitle')
                : confirmed
                  ? t('quickEntryWizard.waitingTitle')
                  : t('quickEntryWizard.notLinkedTitle')
            }}
          </h2>
          <p>
            {{
              verified
                ? t('quickEntryWizard.verifiedBody')
                : confirmed
                  ? t('quickEntryWizard.waitingBody')
                  : t('quickEntryWizard.notLinkedBody')
            }}
          </p>
          <div :class="['qe-wizard__result', { 'is-ok': verified }]" role="status">
            <van-icon :name="verified ? 'passed' : confirmed ? 'clock-o' : 'warning-o'" />
            <span>{{
              verified
                ? t('quickEntryWizard.verifiedState')
                : confirmed
                  ? t('quickEntryWizard.waitingState')
                  : t('quickEntryWizard.notLinkedState')
            }}</span>
          </div>
          <div v-if="verified && firstEntry" class="qe-wizard__sample qe-wizard__first">
            <small>{{ t('quickEntryWizard.firstEntryLabel') }}</small>
            <div>
              <span
                ><strong>{{ firstEntry.title || firstEntry.merchant }}</strong
                ><em>{{ expenseCategoryLabel(firstEntry.category) }} · {{ firstEntry.date }}</em></span
              >
              <b>−{{ formatAud(firstEntry.amountCents) }}</b>
            </div>
            <button type="button" class="qe-wizard__text-button" @click="finish">
              {{ t('quickEntryWizard.firstEntryReview') }}
            </button>
          </div>
          <div v-else class="qe-wizard__sample" aria-hidden="true">
            <small>{{ t('quickEntryWizard.sampleLabel') }}</small>
            <div>
              <span
                ><strong>Coles</strong><em>{{ t('quickEntryWizard.sampleMeta') }}</em></span
              >
              <b>−A$43.54</b>
            </div>
          </div>
          <button v-if="!confirmed" type="button" class="qe-wizard__text-button" @click="goto(2)">
            {{ t('quickEntryWizard.backToLink') }}
          </button>
          <template v-else-if="!verified">
            <p class="qe-wizard__hint" role="status">
              {{
                autoCheckStopped
                  ? t('quickEntryWizard.autoCheckStopped')
                  : t('quickEntryWizard.autoChecking')
              }}
            </p>
            <button
              type="button"
              class="qe-wizard__text-button"
              :disabled="checking"
              @click="checkFirstPayment"
            >
              {{ t('quickEntryWizard.recheck') }}
            </button>
          </template>
        </section>
      </main>

      <footer class="qe-wizard__foot">
        <template v-if="step === 1">
          <van-button
            v-if="shortcutUrl && iphone"
            type="primary"
            block
            round
            :url="shortcutUrl"
            @click="openInstall"
            >{{
              installOpened ? t('quickEntryWizard.reopenInstall') : t('quickEntryWizard.install')
            }}</van-button
          >
          <van-button v-else type="primary" block round disabled>{{
            t('quickEntryWizard.install')
          }}</van-button>
          <button type="button" class="qe-wizard__text-button" @click="confirmInstalled">
            {{ t('quickEntryWizard.installed') }}
          </button>
        </template>
        <template v-else-if="step === 2">
          <van-button
            type="primary"
            block
            round
            :loading="busy"
            :disabled="busy || !iphone"
            data-testid="quick-entry-pair"
            @click="startPairing"
            >{{
              pairing ? t('quickEntryWizard.linkAgain') : t('quickEntryWizard.link')
            }}</van-button
          >
        </template>
        <template v-else-if="step === 3">
          <van-button v-if="iphone" type="primary" block round url="shortcuts://">{{
            t('quickEntryWizard.openShortcutsApp')
          }}</van-button>
          <van-button v-else type="primary" block round disabled>{{
            t('quickEntryWizard.openShortcutsApp')
          }}</van-button>
          <button type="button" class="qe-wizard__text-button" @click="automationDone">
            {{ t('quickEntryWizard.automationDone') }}
          </button>
        </template>
        <template v-else>
          <van-button type="primary" block round @click="finish">{{
            t('quickEntryWizard.finish')
          }}</van-button>
        </template>
      </footer>
    </div>
  </van-popup>
</template>

<style scoped>
.qe-wizard__frame {
  display: grid;
  grid-template-rows: auto auto 1fr auto;
  height: 100%;
  padding-top: env(safe-area-inset-top, 0px);
  background: var(--color-background, #f5f7fa);
}
.qe-wizard__head {
  display: grid;
  grid-template-columns: 44px 1fr 44px;
  align-items: center;
  padding: 4px 8px;
}
.qe-wizard__head button {
  width: 44px;
  height: 44px;
  border: 0;
  background: transparent;
  color: var(--color-heading, #1c2b3a);
  font-size: 20px;
}
.qe-wizard__brand {
  text-align: center;
  font-size: 15px;
  font-weight: 700;
}
.qe-wizard__progress {
  display: grid;
  gap: 6px;
  padding: 0 20px 8px;
  color: var(--color-muted, #657588);
  font-size: 12px;
  font-weight: 700;
}
.qe-wizard__bar {
  height: 4px;
  overflow: hidden;
  border-radius: 4px;
  background: #e2e8f0;
}
.qe-wizard__bar i {
  display: block;
  height: 100%;
  background: var(--color-primary, #1268da);
  transition: width 0.2s ease;
}
.qe-wizard__body {
  overflow-y: auto;
  padding: 8px 20px 16px;
}
.qe-wizard__step {
  display: grid;
  gap: 12px;
}
.qe-wizard__step h2 {
  margin: 0;
  color: var(--color-heading, #1c2b3a);
  font-size: 22px;
}
.qe-wizard__step p {
  margin: 0;
  color: var(--color-text, #34465a);
  font-size: 14px;
  line-height: 1.6;
}
.qe-wizard__notice {
  margin: 0 0 12px;
  padding: 10px 12px;
  border-radius: 12px;
  background: #fff6e5;
  color: #8a5a00;
  font-size: 13px;
  line-height: 1.5;
}
.qe-wizard__step .qe-wizard__notice {
  margin: 0;
}
.qe-wizard__step .qe-wizard__hint {
  color: var(--color-muted, #657588);
  font-size: 12px;
}
.qe-wizard__shortcut {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border-radius: 14px;
  background: var(--color-surface, #fff);
}
.qe-wizard__shortcut .van-icon {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: linear-gradient(135deg, #1268da, #6a5cff);
  color: #fff;
  font-size: 22px;
}
.qe-wizard__shortcut div {
  display: grid;
}
.qe-wizard__shortcut small {
  color: var(--color-muted, #657588);
  font-size: 12px;
}
.qe-wizard__figure {
  display: grid;
  justify-items: center;
  gap: 4px;
  margin: 0;
}
.qe-wizard__figure button {
  padding: 0;
  border: 0;
  background: transparent;
}
.qe-wizard__figure img {
  display: block;
  width: min(200px, 56vw);
  height: auto;
  border-radius: 18px;
  box-shadow: 0 6px 20px #1d426a1f;
}
.qe-wizard__figure figcaption {
  color: var(--color-muted, #657588);
  font-size: 11px;
}
.qe-wizard__pairing {
  display: grid;
  gap: 8px;
  padding: 12px;
  border-radius: 14px;
  background: var(--color-surface, #fff);
  font-size: 13px;
}
.qe-wizard__pairing ul {
  margin: 0;
  padding-left: 18px;
  line-height: 1.6;
}
.qe-wizard__link-button {
  display: grid;
  place-items: center;
  min-height: 44px;
  border: 1px solid var(--color-primary, #1268da);
  border-radius: 999px;
  color: var(--color-primary, #1268da);
  font-weight: 700;
  text-decoration: none;
}
.qe-wizard__text-button {
  min-height: 44px;
  border: 0;
  background: transparent;
  color: var(--color-primary, #1268da);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
}
.qe-wizard__text-button:disabled {
  opacity: 0.5;
}
.qe-wizard__sub-step {
  min-height: 3em;
}
.qe-wizard__sub-step b {
  margin-right: 6px;
  color: var(--color-primary, #1268da);
}
.qe-wizard__carousel {
  display: grid;
  gap: 8px;
}
.qe-wizard__carousel-nav {
  display: flex;
  justify-content: space-between;
}
.qe-wizard__carousel-nav button {
  min-height: 44px;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: var(--color-primary, #1268da);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
}
.qe-wizard__carousel-nav button:disabled {
  color: #b5c0cc;
}
.qe-wizard__alt {
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--color-surface, #fff);
  font-size: 13px;
}
.qe-wizard__alt summary {
  min-height: 24px;
  font-weight: 700;
}
.qe-wizard__alt ol {
  margin: 8px 0 0;
  padding-left: 18px;
  line-height: 1.6;
}
.qe-wizard__result {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px;
  border-radius: 14px;
  background: #eef4fc;
  color: var(--color-primary, #1268da);
  font-size: 14px;
  font-weight: 700;
}
.qe-wizard__result.is-ok {
  background: #e8f6ee;
  color: #1a7f4b;
}
.qe-wizard__sample {
  display: grid;
  gap: 6px;
  padding: 12px;
  border: 1px dashed #c9d5e3;
  border-radius: 14px;
  background: var(--color-surface, #fff);
}
.qe-wizard__sample small {
  color: var(--color-muted, #657588);
  font-size: 11px;
}
.qe-wizard__sample div {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.qe-wizard__sample span {
  display: grid;
}
.qe-wizard__first {
  border-style: solid;
  border-color: var(--color-income, #1a9b5b);
}
.qe-wizard__sample em {
  color: var(--color-muted, #657588);
  font-size: 12px;
  font-style: normal;
}
.qe-wizard__foot {
  display: grid;
  gap: 4px;
  padding: 12px 20px calc(12px + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid #e5ebf2;
  background: var(--color-surface, #fff);
}
</style>
