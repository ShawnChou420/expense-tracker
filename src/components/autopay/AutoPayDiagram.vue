<script setup>
import { computed } from 'vue'
import { useAutoPayText } from './text.js'
const props = defineProps({ step: { type: Number, required: true } })
const { t } = useAutoPayText()
const first = computed(
  () =>
    ['ET AutoPay', t('link'), t('automation'), t('demoCard'), t('run'), t('testAction')][
      props.step - 1
    ],
)
const second = computed(
  () =>
    [t('add'), 'apc_•••••', t('transaction'), t('runNow'), 'ET AutoPay', t('check')][
      props.step - 1
    ],
)
</script>

<template>
  <span class="ap-art" role="img" :aria-label="t('s' + step) + ' · ' + first + ' · ' + second">
    <span class="ap-art-panel" aria-hidden="true">
      <span class="ap-art-toolbar">
        <svg viewBox="0 0 48 44" width="40" height="38" fill="none">
          <path d="M24 11 44 22Q48 25 44 28L25 39Q24 40 22 39L4 28Q0 25 4 22Z" fill="#006a86" />
          <path d="M24 3 44 14Q48 17 44 20L25 31Q24 32 22 31L4 20Q0 17 4 14Z" fill="#e26b43" />
          <path
            d="m14 17 8 5 12-9"
            stroke="#fff"
            stroke-width="3.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        <strong>{{ first }}</strong>
        <span v-if="step === 3" class="ap-art-plus">＋</span>
      </span>
      <svg v-if="step === 4" width="100%" height="48" viewBox="0 0 220 48" aria-hidden="true">
        <rect x="40" y="1" width="140" height="64" rx="9" fill="#163f55" />
        <rect x="50" y="11" width="20" height="15" rx="3" fill="#f2d188" />
        <path d="M94 46Q130 40 139 1H180V46Z" fill="#427c84" opacity=".85" />
        <path d="M130 46Q160 35 164 1" stroke="#c4dfce" stroke-width="2" fill="none" />
      </svg>
      <span v-if="step === 5" class="ap-art-input">{{ t('input') }} ↓</span>
      <span class="ap-art-focus">
        <span>{{ second }}</span>
        <svg width="31" height="31" viewBox="0 0 32 32" fill="none">
          <path
            d="M3 3 28 14 18 17 25 26 20 30 13 21 9 29Z"
            fill="#fff"
            stroke="#1a3442"
            stroke-width="2"
            stroke-linejoin="round"
          />
        </svg>
      </span>
    </span>
    <span class="ap-art-badge" aria-hidden="true">{{ String(step).padStart(2, '0') }}</span>
  </span>
</template>

<style scoped>
.ap-art {
  position: relative;
  display: flex;
  justify-content: center;
  padding: 1.15em 0.9em 1em;
  background: repeating-linear-gradient(150deg, #e8f1f0 0 1px, #dcebef 1px 20px);
  border-radius: 12px;
  color: #102938;
  width: 100%;
  font-size: 1em;
}
.ap-art-panel {
  display: grid;
  gap: 0.6em;
  width: min(94%, 19em);
  border: 1px solid #8aa7ad;
  background: #fff;
  padding: 0.9em 0.8em 1.05em;
  border-radius: 1.1em;
  box-shadow: 0 0.25em 0 #11354c16;
}
.ap-art-toolbar {
  display: flex;
  align-items: center;
  gap: 0.4em;
  justify-content: center;
}
.ap-art-toolbar svg {
  flex: none;
}
.ap-art-plus {
  border-radius: 50%;
  padding: 0.12em 0.25em;
  color: #fff;
  background: #0c5e83;
  line-height: 1.25;
}
.ap-art-input {
  font-size: 0.88em;
  color: #405f6c;
}
.ap-art-focus {
  background: #0c5e83;
  color: white;
  position: relative;
  display: block;
  padding: 0.5em 0.75em;
  border-radius: 0.5em;
  outline: 2px solid #cf6025;
  outline-offset: 2px;
}
.ap-art-focus svg {
  position: absolute;
  right: -0.2em;
  bottom: -0.84em;
}
.ap-art-badge {
  position: absolute;
  left: 0.45em;
  top: 0.45em;
  background: #143e4e;
  color: white;
  font-size: 0.8em;
  padding: 0.15em 0.48em;
  border-radius: 1.5em;
}
</style>
