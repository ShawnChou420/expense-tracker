<script setup>
// 隱私說明：寫實際的做法，不寫還沒做的事。內容變更時要更新 PRIVACY_UPDATED。
// 文字在語系檔 privacy.*，四種語言內容必須一致。
import { useI18n } from 'vue-i18n'
import { CONTACT_EMAIL, FEEDBACK_URL, PRIVACY_UPDATED } from '../config/beta.js'

defineProps({ show: Boolean })
const emit = defineEmits(['update:show'])
const { t } = useI18n()

const SECTIONS = [
  { id: 'saved', items: ['email', 'google', 'fuel', 'ownData', 'payslip', 'guest', 'guestMemory'] },
  { id: 'where', items: ['hosting', 'ownOnly', 'developer', 'noSell', 'fx'] },
  { id: 'session', items: ['remember', 'shared', 'password'] },
  { id: 'delete', items: ['account', 'backup', 'guest'] },
  { id: 'beta', items: ['estimate', 'changes'] },
]
</script>

<template>
  <van-popup
    :show="show"
    position="bottom"
    round
    safe-area-inset-bottom
    @update:show="emit('update:show', $event)"
  >
    <article class="privacy">
      <header class="privacy__header">
        <div>
          <h2>{{ t('privacy.title') }}</h2>
          <small>{{ t('privacy.updated', { date: PRIVACY_UPDATED }) }}</small>
        </div>
        <button type="button" :aria-label="t('common.close')" @click="emit('update:show', false)">
          <van-icon name="cross" />
        </button>
      </header>

      <section v-for="section in SECTIONS" :key="section.id">
        <h3>{{ t(`privacy.${section.id}.title`) }}</h3>
        <ul>
          <li v-for="item in section.items" :key="item">{{ t(`privacy.${section.id}.${item}`) }}</li>
        </ul>
      </section>

      <section v-if="CONTACT_EMAIL || FEEDBACK_URL">
        <h3>{{ t('privacy.contact.title') }}</h3>
        <ul>
          <li v-if="CONTACT_EMAIL">
            {{ t('privacy.contact.email') }}<a :href="`mailto:${CONTACT_EMAIL}`">{{ CONTACT_EMAIL }}</a>
          </li>
          <li v-if="FEEDBACK_URL">
            <a :href="FEEDBACK_URL" target="_blank" rel="noopener noreferrer">{{ t('privacy.contact.feedback') }}</a>
          </li>
        </ul>
      </section>
    </article>
  </van-popup>
</template>

<style scoped>
.privacy {
  display: grid;
  gap: 16px;
  max-height: min(88dvh, 820px);
  overflow-y: auto;
  padding: 20px var(--page-horizontal-padding, 18px) calc(24px + env(safe-area-inset-bottom));
  background: #fff;
  color: #1b2a3b;
}
.privacy__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.privacy__header h2 {
  margin: 0;
  font-size: 20px;
}
.privacy__header small {
  color: #657588;
  font-size: 12px;
}
.privacy__header button {
  flex: none;
  width: 40px;
  height: 40px;
  border: 0;
  background: transparent;
  color: #657588;
}
.privacy h3 {
  margin: 0 0 6px;
  font-size: 15px;
  font-weight: 800;
}
.privacy ul {
  display: grid;
  gap: 6px;
  margin: 0;
  padding-left: 18px;
  color: #3d4b5c;
  font-size: 14px;
  line-height: 1.55;
}
.privacy a {
  color: #166dd1;
  font-weight: 700;
}
</style>
