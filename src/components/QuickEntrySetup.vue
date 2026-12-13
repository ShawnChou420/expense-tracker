<script setup>
import { useI18n } from 'vue-i18n'
import { useQuickEntryWizard } from '../composables/useQuickEntryWizard.js'

const { t } = useI18n()
const wizard = useQuickEntryWizard()
</script>

<template>
  <section class="account-card-block quick-entry">
    <h3>{{ t('quickEntry.title') }}</h3>
    <button type="button" data-testid="quick-entry-open-wizard" @click="wizard.open()">
      ET AutoPay · {{ t('quickEntry.manageSetup') }}
      <van-icon name="arrow" />
    </button>
  </section>
</template>
<style scoped>
.quick-entry {
  display: grid;
  gap: 8px;
  padding: 16px;
  color: var(--et-text, #162d42);
}
.quick-entry h3 {
  font-size: 1rem;
  margin: 0;
}
.quick-entry button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  min-height: 44px;
  color: var(--et-primary, #1268da);
  background: var(--et-soft, #edf4fc);
  font: inherit;
  border: none;
  border-radius: var(--et-radius, 12px);
}
</style>
