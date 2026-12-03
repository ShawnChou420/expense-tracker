<script setup>
// 訪客儲存第一班或第一筆支出後的註冊邀請。可關閉，本次訪客期間不再出現；帳號頁仍是手動入口。
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { authToken } from '../services/authSession.js'
import { useSignupHandoff } from '../composables/useSignupHandoff.js'

const emit = defineEmits(['create'])
const { t } = useI18n()
const { invite, dismissed, dismiss } = useSignupHandoff()
const visible = computed(() => !authToken.value && !dismissed.value && Boolean(invite.value))
</script>

<template>
  <section v-if="visible && invite" class="signup-invite" aria-labelledby="signup-invite-title">
    <h2 id="signup-invite-title">{{ t('signup.title') }}</h2>
    <p>{{ invite.source === 'shift' ? t('signup.bodyShift') : t('signup.bodyExpense') }}</p>
    <p class="signup-invite__note">{{ t('signup.temporaryNote') }}</p>
    <div class="signup-invite__actions">
      <van-button type="primary" round size="small" @click="emit('create')">{{ t('signup.create') }}</van-button>
      <button type="button" class="signup-invite__dismiss" @click="dismiss">{{ t('signup.continueGuest') }}</button>
    </div>
  </section>
</template>

<style scoped>
.signup-invite {
  display: grid;
  gap: 8px;
  padding: 16px;
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-large);
  background: var(--color-surface);
}
.signup-invite h2 {
  margin: 0;
  color: var(--color-heading);
  font-size: 16px;
}
.signup-invite p {
  margin: 0;
  color: var(--color-muted);
  font-size: 14px;
  line-height: 1.5;
}
.signup-invite .signup-invite__note {
  font-size: var(--font-caption);
}
.signup-invite__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
}
.signup-invite__dismiss {
  min-height: var(--touch-target);
  border: 0;
  background: none;
  color: var(--color-primary);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}
</style>
