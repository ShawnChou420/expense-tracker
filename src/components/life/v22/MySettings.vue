<script setup>
import { computed } from 'vue'
import { authToken, isSuperAdmin, authEmail, emailVerified } from '../../../services/authSession.js'
import { themeId, journey } from '../../../services/lifePreferences.js'
import { amountsHidden } from '../../../services/amountPrivacy.js'
import { useWords } from './words.js'
import LanguageSwitcher from '../../LanguageSwitcher.vue'
import Glyph from './Glyph.vue'
const w = useWords()
const props = defineProps({ nickname: String, guestCount: Number, currency: Object })
const emit = defineEmits(['action'])
const sections = computed(() => [
  [
    ['appearance', 'brush-o', w(themeId.value)],
    ['profile', 'location-o', journey.value?.currentCity],
    ['change-currency', 'exchange', props.currency.requested || props.currency.code],
  ],
  [
    ['payroll', 'calendar-o'],
    ['jobs', 'bag-o'],
    ['rates', 'gold-coin-o'],
    ['work-setup', 'clock-o'],
    ['payslip', 'description-o'],
    ['visa', 'flag-o'],
  ],
  [
    ['autopay', 'credit-pay'],
    ['budget', 'after-sale'],
    ['goals', 'aim'],
    ['categories', 'label-o'],
    ['shopping', 'cart-o'],
    ['stats', 'chart-trending-o'],
  ],
  [
    authToken.value && ['account', 'user-circle-o'],
    authToken.value && ['email', 'envelop-o', emailVerified.value ? w('completed') : ''],
    authToken.value && props.guestCount && ['transfer', 'down', props.guestCount],
    isSuperAdmin.value && ['admin', 'manager-o'],
    ['privacy', 'shield-o'],
    ['terms', 'orders-o'],
    !authToken.value && ['welcome', 'home-o'],
    !authToken.value && ['clear', 'delete-o'],
  ].filter(Boolean),
])
</script>
<template>
  <div class="et-settings">
    <h1>{{ w('more') }}</h1>
    <section class="et-section">
      <div class="et-identity">
        <img src="/waypoint.svg" width="44" height="44" alt="" />
        <div>
          <b>{{ authToken ? nickname || w('account') : w('guest') }}</b>
          <small>{{
            authToken ? (amountsHidden ? w('private') : authEmail) : w('guestHint')
          }}</small>
        </div>
        <button
          v-if="authToken"
          class="et-square"
          :aria-label="w('account')"
          @click="emit('action', 'account')"
        >
          <Glyph name="right" :size="20" />
        </button>
      </div>
      <div class="et-actions" v-if="!authToken">
        <button class="et-secondary" @click="emit('action', 'login')">{{ w('login') }}</button
        ><button class="et-primary" @click="emit('action', 'register')">{{ w('register') }}</button>
      </div>
    </section>
    <section class="et-section" v-for="(section, i) in sections" :key="i">
      <button
        v-for="[key, icon, info] in section"
        :key="key"
        class="et-row"
        :data-open="key"
        @click="emit('action', key)"
      >
        <span><van-icon :name="icon" />{{ w(key) }}</span
        ><span>{{ info }} <Glyph name="right" :size="15" /></span>
      </button>
      <LanguageSwitcher v-if="i === 0" variant="cell" />
    </section>
    <small class="version">Expense Tracker · v2.2</small>
  </div>
</template>
<style scoped>
.et-identity {
  padding: 6px 0;
  overflow-wrap: anywhere;
}
.et-identity small {
  margin-top: 4px;
}
.et-actions {
  margin-top: 10px;
}
.et-row span:last-child {
  max-width: 49%;
  overflow-wrap: anywhere;
}
.et-row[data-open='clear'] span {
  color: var(--et-danger);
}
.version {
  text-align: center;
}
</style>
