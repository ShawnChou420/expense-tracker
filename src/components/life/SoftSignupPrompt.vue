<script setup>
// 第一次完成薪資費率後的柔性註冊提示：放在首頁頂端（不是彈窗），只出現一次，可略過。
// 照片功能尚未上線，不列為會員利益。
import { useI18n } from 'vue-i18n'
import { FEATURES } from '../../config/features.js'

const emit = defineEmits(['register', 'login', 'dismiss'])
const { t } = useI18n()
const benefits = ['dailyPay', 'saveSchedule', ...(FEATURES.MEDIA_UPLOAD_ENABLED ? ['photos'] : []), 'sync', 'noReentry']
</script>

<template>
  <section class="soft-signup" aria-labelledby="soft-signup-title">
    <h2 id="soft-signup-title">{{ t('life.softSignup.title') }}</h2>
    <p>{{ t('life.softSignup.body') }}</p>
    <ul>
      <li v-for="key in benefits" :key="key">{{ t(`life.softSignup.benefits.${key}`) }}</li>
    </ul>
    <van-button type="primary" round block @click="emit('register')">{{ t('life.softSignup.register') }}</van-button>
    <div class="soft-signup__secondary">
      <button type="button" @click="emit('login')">{{ t('life.softSignup.login') }}</button>
      <button type="button" class="is-muted" @click="emit('dismiss')">{{ t('life.softSignup.later') }}</button>
    </div>
  </section>
</template>

<style scoped>
.soft-signup {
  display: grid;
  gap: 10px;
  padding: 16px;
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-large);
  background: var(--color-surface);
}
.soft-signup h2 {
  margin: 0;
  color: var(--color-heading);
  font-size: 17px;
}
.soft-signup p {
  margin: 0;
  color: var(--color-muted);
  font-size: 14px;
  line-height: 1.5;
}
.soft-signup ul {
  display: grid;
  gap: 4px;
  margin: 0;
  padding-left: 18px;
  color: var(--color-heading);
  font-size: 14px;
}
.soft-signup__secondary {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 12px;
}
.soft-signup__secondary button {
  min-height: var(--touch-target);
  border: 0;
  background: none;
  color: var(--color-primary);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}
.soft-signup__secondary .is-muted {
  color: var(--color-muted);
  font-weight: 400;
}
</style>
