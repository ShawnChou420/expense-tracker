<script setup>
// 帳號頁「Apple Pay 自動記帳」：兩步完成設定（安裝捷徑 → 連結帳號），金鑰不顯示、不用複製貼上。
// 進階區塊保留手動複製網址／金鑰的方式（iOS 17–18 或想自己設定的人）。
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { showConfirmDialog, showToast } from 'vant'
import { useI18n } from 'vue-i18n'
import { localizeMessage } from '../i18n/messages.js'
import { accountRepository } from '../repositories/accountRepository.js'
import { merchantRuleRepository } from '../repositories/appRepositories.js'
import { expenseCategoryLabel } from '../i18n/labels.js'
import { getExpenseCategory } from '../domain/expenses.js'
import { absoluteEndpoint } from '../services/authSession.js'
import {
  authorizationHeader,
  isAppleMobile,
  isRecentlyLinked,
  maskKey,
  reusableKey,
  shortcutRunUrl,
} from '../domain/quickEntry.js'
import {
  forgetQuickEntryKey,
  loadQuickEntryKey,
  saveQuickEntryKey,
} from '../services/quickEntryKeyStore.js'
import { QUICK_ENTRY_SHORTCUT_NAME, QUICK_ENTRY_SHORTCUT_URL } from '../config/quickEntry.js'

const { t, locale } = useI18n()
const status = ref(null)
const newKey = ref('')
const busy = ref(false)
const advancedOpen = ref(false)
const linkRequestedAt = ref(0)
const iphone = isAppleMobile()
const shortcutUrl = QUICK_ENTRY_SHORTCUT_URL

const endpointUrl = computed(() => {
  try {
    return absoluteEndpoint('/quick-expense')
  } catch {
    return ''
  }
})
const lastUsed = computed(() => {
  if (!status.value?.lastUsedAt) return t('quickEntry.neverUsed')
  const time = new Date(status.value.lastUsedAt).toLocaleString(locale.value, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
  return t('quickEntry.lastUsed', { time })
})
// 最後一次成功入帳（lastUsedAt 只代表金鑰被用過，失敗的請求也會更新）
const lastEntry = computed(() => {
  if (!status.value?.lastEntryAt) return t('quickEntry.noEntry')
  const time = new Date(status.value.lastEntryAt).toLocaleString(locale.value, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
  return t('quickEntry.lastEntry', { time })
})
// 個人商家分類規則（在支出詳情改分類時建立）
const rules = ref([])
async function loadRules() {
  try {
    rules.value = await merchantRuleRepository.list()
  } catch {
    rules.value = []
  }
}
function ruleCategory(rule) {
  return expenseCategoryLabel(
    rule.category,
    getExpenseCategory(rule.group, rule.category)?.label || rule.category,
  )
}
async function removeRule(rule) {
  try {
    await merchantRuleRepository.remove(rule.id)
    rules.value = rules.value.filter((item) => item.id !== rule.id)
    showToast(t('quickEntry.ruleDeleted'))
  } catch (error) {
    showToast(localizeMessage(error.message))
  }
}
// 按「連結我的帳號」後，捷徑會打 ping，後端更新最後使用時間：據此顯示已連結
const justLinked = computed(
  () =>
    Boolean(linkRequestedAt.value) &&
    isRecentlyLinked(status.value?.lastUsedAt, linkRequestedAt.value),
)

async function load() {
  try {
    status.value = await accountRepository.quickEntryStatus()
  } catch (error) {
    status.value = { active: false }
    showToast(localizeMessage(error.message))
  }
}
// 從捷徑 App 切回來時重新讀狀態
function onVisible() {
  if (document.visibilityState === 'visible' && linkRequestedAt.value) load()
}
onMounted(() => {
  load()
  loadRules()
  document.addEventListener('visibilitychange', onVisible)
})
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisible))

/**
 * 第 2 步：把金鑰交給已安裝的捷徑存起來，畫面上不顯示金鑰。
 * 這台裝置已經有目前有效的金鑰就沿用同一把（重新連結不會讓捷徑裡的金鑰失效）；沒有才產生新的。
 */
async function linkAccount() {
  busy.value = true
  try {
    let key = reusableKey(loadQuickEntryKey(), status.value)
    if (!key) {
      key = (await accountRepository.issueQuickEntryKey()).token
      saveQuickEntryKey(key)
    }
    newKey.value = ''
    linkRequestedAt.value = Date.now()
    await load()
    window.location.href = shortcutRunUrl(QUICK_ENTRY_SHORTCUT_NAME, key)
  } catch (error) {
    showToast(localizeMessage(error.message))
  } finally {
    busy.value = false
  }
}

/** 進階：產生金鑰並顯示，讓使用者自己貼到捷徑 */
async function generateManual() {
  if (status.value?.active) {
    try {
      await showConfirmDialog({
        title: t('quickEntry.regenerateConfirmTitle'),
        message: t('quickEntry.regenerateConfirmMessage'),
      })
    } catch {
      return
    }
  }
  busy.value = true
  try {
    const issued = await accountRepository.issueQuickEntryKey()
    newKey.value = issued.token
    saveQuickEntryKey(issued.token)
    await load()
    await copy(authorizationHeader(issued.token))
  } catch (error) {
    showToast(localizeMessage(error.message))
  } finally {
    busy.value = false
  }
}

async function revoke() {
  try {
    await showConfirmDialog({
      title: t('quickEntry.revokeConfirmTitle'),
      message: t('quickEntry.revokeConfirmMessage'),
      confirmButtonColor: '#ee0a24',
    })
  } catch {
    return
  }
  busy.value = true
  try {
    await accountRepository.revokeQuickEntryKey()
    forgetQuickEntryKey()
    newKey.value = ''
    linkRequestedAt.value = 0
    await load()
    showToast(t('quickEntry.revoked'))
  } catch (error) {
    showToast(localizeMessage(error.message))
  } finally {
    busy.value = false
  }
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
    showToast(t('quickEntry.copied'))
  } catch {
    showToast(t('quickEntry.copyFailed'))
  }
}
</script>

<template>
  <section class="account-card-block quick-entry" aria-labelledby="quick-entry-title">
    <div class="quick-entry__head">
      <h3 id="quick-entry-title">{{ t('quickEntry.title') }}</h3>
      <span v-if="status" :class="['quick-entry__state', { 'is-on': status.active }]">{{
        status.active ? t('quickEntry.active') : t('quickEntry.notSetUp')
      }}</span>
    </div>
    <small>{{ t('quickEntry.intro') }}</small>
    <small v-if="!iphone" class="quick-entry__warn">{{ t('quickEntry.iphoneOnly') }}</small>

    <div v-if="justLinked" class="quick-entry__linked" role="status">
      <van-icon name="passed" />
      <span>{{ t('quickEntry.linkedNow') }}</span>
    </div>

    <dl v-if="status?.active" class="quick-entry__facts">
      <div>
        <dt>{{ t('quickEntry.keyLabel') }}</dt>
        <dd>{{ maskKey(status.prefix) }}</dd>
      </div>
      <div>
        <dt>&nbsp;</dt>
        <dd>{{ lastEntry }}</dd>
      </div>
      <div>
        <dt>&nbsp;</dt>
        <dd>{{ lastUsed }}</dd>
      </div>
    </dl>

    <div v-if="rules.length" class="quick-entry__rules">
      <strong>{{ t('quickEntry.rulesTitle') }}</strong>
      <small>{{ t('quickEntry.rulesHint') }}</small>
      <ul>
        <li v-for="rule in rules" :key="rule.id">
          <span>{{ rule.merchant }} → {{ ruleCategory(rule) }}</span>
          <button
            type="button"
            :aria-label="t('quickEntry.ruleDelete', { merchant: rule.merchant })"
            @click="removeRule(rule)"
          >
            <van-icon name="delete-o" />
          </button>
        </li>
      </ul>
    </div>

    <ol class="quick-entry__oneTap">
      <li>
        <div>
          <strong>{{ t('quickEntry.installStepTitle') }}</strong>
          <small>{{ t('quickEntry.installStepHint') }}</small>
        </div>
        <van-button
          size="small"
          type="primary"
          plain
          :disabled="!shortcutUrl"
          :url="shortcutUrl || undefined"
          data-testid="quick-entry-install"
          >{{ t('quickEntry.installShortcut') }}</van-button
        >
      </li>
      <li>
        <div>
          <strong>{{ t('quickEntry.linkStepTitle') }}</strong>
          <small>{{ t('quickEntry.linkStepHint') }}</small>
        </div>
        <van-button
          size="small"
          type="primary"
          :loading="busy"
          :disabled="busy || !status"
          data-testid="quick-entry-link"
          @click="linkAccount"
          >{{ status?.active ? t('quickEntry.relink') : t('quickEntry.link') }}</van-button
        >
      </li>
    </ol>
    <small>{{ t('quickEntry.oneTapNote') }}</small>
    <small>{{ t('quickEntry.privacy') }}</small>

    <button
      type="button"
      class="quick-entry__toggle"
      :aria-expanded="advancedOpen"
      @click="advancedOpen = !advancedOpen"
    >
      {{ t('quickEntry.advancedTitle') }}
      <van-icon :name="advancedOpen ? 'arrow-up' : 'arrow-down'" />
    </button>
    <template v-if="advancedOpen">
      <small>{{ t('quickEntry.advancedIntro') }}</small>
      <div v-if="newKey" class="quick-entry__secret" role="status">
        <strong>{{ t('quickEntry.newKeyTitle') }}</strong>
        <small>{{ t('quickEntry.newKeyHint') }}</small>
      </div>
      <div class="quick-entry__copy">
        <label>{{ t('quickEntry.urlLabel') }}</label>
        <div class="quick-entry__row">
          <code>{{ endpointUrl }}</code>
          <button type="button" @click="copy(endpointUrl)">{{ t('quickEntry.copy') }}</button>
        </div>
        <template v-if="newKey">
          <label>{{ t('quickEntry.headerLabel') }}</label>
          <div class="quick-entry__row">
            <code class="quick-entry__key">{{ authorizationHeader(newKey) }}</code>
            <button type="button" @click="copy(authorizationHeader(newKey))">
              {{ t('quickEntry.copy') }}
            </button>
          </div>
        </template>
      </div>
      <van-button block plain :disabled="busy || !status" @click="generateManual">{{
        status?.active ? t('quickEntry.regenerate') : t('quickEntry.generate')
      }}</van-button>
      <ol class="quick-entry__steps">
        <li>{{ t('quickEntry.step1') }}</li>
        <li>{{ t('quickEntry.step2') }}</li>
        <li>{{ t('quickEntry.step3') }}</li>
        <li>{{ t('quickEntry.step4') }}</li>
        <li>{{ t('quickEntry.step5') }}</li>
      </ol>
      <van-button v-if="iphone" block plain type="primary" url="shortcuts://">{{
        t('quickEntry.openShortcuts')
      }}</van-button>
    </template>

    <button
      v-if="status?.active"
      type="button"
      class="quick-entry__revoke"
      :disabled="busy"
      @click="revoke"
    >
      {{ t('quickEntry.revoke') }}
    </button>
  </section>
</template>

<style scoped>
/* 外框沿用帳號頁的卡片樣式（根元素會吃到父層的 .account-card-block），內部文字在這裡定義 */
.quick-entry {
  display: grid;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--color-border, #e3ebf5);
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 6px 18px rgba(29, 66, 106, 0.05);
}
.quick-entry h3 {
  color: #1b2a3b;
  font-size: 16px;
  font-weight: 800;
}
.quick-entry small {
  color: #657588;
  font-size: 12px;
  line-height: 1.5;
}
.quick-entry__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.quick-entry__head h3 {
  margin: 0;
}
.quick-entry__state {
  flex: none;
  padding: 3px 8px;
  border-radius: 999px;
  background: #eef2f7;
  color: #657588;
  font-size: 12px;
  font-weight: 700;
}
.quick-entry__state.is-on {
  background: #e7f7ee;
  color: #15803d;
}
.quick-entry .quick-entry__warn {
  color: #b45309;
}
.quick-entry__facts {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 12px;
  margin: 0;
  font-size: 13px;
}
.quick-entry__facts dt {
  color: #657588;
  font-size: 12px;
}
.quick-entry__facts dd {
  margin: 2px 0 0;
  color: #1b2a3b;
  font-weight: 600;
}
.quick-entry__secret {
  display: grid;
  gap: 4px;
  padding: 10px 12px;
  border-radius: 12px;
  background: #fff7e6;
  color: #92400e;
}
.quick-entry .quick-entry__secret small {
  color: #92400e;
}
.quick-entry__copy {
  display: grid;
  gap: 6px;
}
.quick-entry__copy label {
  color: #657588;
  font-size: 12px;
}
.quick-entry__row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.quick-entry__row code {
  flex: 1;
  min-width: 0;
  padding: 8px 10px;
  overflow-x: auto;
  border-radius: 8px;
  background: #f1f5f9;
  color: #1b2a3b;
  font-size: 12px;
  white-space: nowrap;
  user-select: all;
}
.quick-entry__row button,
.quick-entry__toggle,
.quick-entry__revoke {
  min-height: 40px;
  border: 0;
  background: none;
  color: var(--color-primary, #1989fa);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
}
.quick-entry__actions {
  display: grid;
  gap: 8px;
}
.quick-entry__toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0;
  color: #1b2a3b;
}
.quick-entry__steps {
  display: grid;
  gap: 8px;
  margin: 0;
  padding-left: 20px;
  color: #334155;
  font-size: 13px;
  line-height: 1.5;
}
.quick-entry__revoke {
  justify-self: start;
  padding: 0;
  color: #ee0a24;
}
.quick-entry__linked {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 12px;
  background: #e7f7ee;
  color: #15803d;
  font-size: 13px;
  font-weight: 700;
}
.quick-entry__oneTap {
  display: grid;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
  counter-reset: step;
}
.quick-entry__oneTap li {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px;
  border-radius: 12px;
  background: #f6f8fb;
  counter-increment: step;
}
.quick-entry__oneTap li::before {
  content: counter(step);
  display: grid;
  flex: none;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--color-primary, #1989fa);
  color: #fff;
  font-size: 13px;
  font-weight: 800;
}
.quick-entry__oneTap li > div {
  display: grid;
  flex: 1;
  gap: 2px;
  min-width: 0;
}
.quick-entry__oneTap strong {
  color: #1b2a3b;
  font-size: 14px;
}
.quick-entry__oneTap .van-button {
  flex: none;
}
.quick-entry__rules {
  display: grid;
  gap: 4px;
  margin-top: 12px;
}
.quick-entry__rules small {
  color: var(--color-muted, #657588);
  font-size: 12px;
}
.quick-entry__rules ul {
  margin: 4px 0 0;
  padding: 0;
  list-style: none;
}
.quick-entry__rules li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 44px;
  border-bottom: 1px solid #edf1f5;
  font-size: 13px;
}
.quick-entry__rules li button {
  width: 44px;
  height: 44px;
  border: 0;
  background: transparent;
  color: #c25050;
}
</style>
