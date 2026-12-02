<script setup>
// 帳號頁「Apple Pay 自動記帳」：產生／停用快速記帳金鑰，並帶使用者設定 iPhone 捷徑。
import { computed, onMounted, ref } from 'vue'
import { showConfirmDialog, showToast } from 'vant'
import { useI18n } from 'vue-i18n'
import { localizeMessage } from '../i18n/messages.js'
import { accountRepository } from '../repositories/accountRepository.js'
import { absoluteEndpoint } from '../services/authSession.js'
import { authorizationHeader, isAppleMobile, maskKey } from '../domain/quickEntry.js'

const { t, locale } = useI18n()
const status = ref(null)
const newKey = ref('')
const busy = ref(false)
const stepsOpen = ref(false)
const iphone = isAppleMobile()
const shortcutUrl = import.meta.env?.VITE_QUICK_ENTRY_SHORTCUT_URL || ''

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

async function load() {
  try {
    status.value = await accountRepository.quickEntryStatus()
  } catch (error) {
    status.value = { active: false }
    showToast(localizeMessage(error.message))
  }
}
onMounted(load)

async function generate() {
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
    stepsOpen.value = true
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
    newKey.value = ''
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

    <dl v-if="status?.active" class="quick-entry__facts">
      <div>
        <dt>{{ t('quickEntry.keyLabel') }}</dt>
        <dd>{{ maskKey(status.prefix) }}</dd>
      </div>
      <div>
        <dt>&nbsp;</dt>
        <dd>{{ lastUsed }}</dd>
      </div>
    </dl>

    <div v-if="newKey" class="quick-entry__secret" role="status">
      <strong>{{ t('quickEntry.newKeyTitle') }}</strong>
      <small>{{ t('quickEntry.newKeyHint') }}</small>
    </div>

    <div v-if="newKey || status?.active" class="quick-entry__copy">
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

    <div class="quick-entry__actions">
      <van-button
        block
        :type="status?.active ? 'default' : 'primary'"
        :loading="busy"
        :disabled="busy || !status"
        @click="generate"
        >{{ status?.active ? t('quickEntry.regenerate') : t('quickEntry.generate') }}</van-button
      >
      <van-button v-if="shortcutUrl && iphone" block plain type="primary" :url="shortcutUrl">{{
        t('quickEntry.installShortcut')
      }}</van-button>
      <van-button v-if="iphone" block plain type="primary" url="shortcuts://">{{
        t('quickEntry.openShortcuts')
      }}</van-button>
    </div>

    <button
      type="button"
      class="quick-entry__toggle"
      :aria-expanded="stepsOpen"
      @click="stepsOpen = !stepsOpen"
    >
      {{ t('quickEntry.stepsTitle') }}
      <van-icon :name="stepsOpen ? 'arrow-up' : 'arrow-down'" />
    </button>
    <ol v-if="stepsOpen" class="quick-entry__steps">
      <li>{{ t('quickEntry.step1') }}</li>
      <li>{{ t('quickEntry.step2') }}</li>
      <li>{{ t('quickEntry.step3') }}</li>
      <li>{{ t('quickEntry.step4') }}</li>
      <li>{{ t('quickEntry.step5') }}</li>
    </ol>
    <small>{{ t('quickEntry.privacy') }}</small>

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
</style>
