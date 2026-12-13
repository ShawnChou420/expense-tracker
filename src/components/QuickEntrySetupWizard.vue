<script setup>
// Compatibility adapter for app shells that still mount the legacy wizard.
import { watch, defineAsyncComponent } from 'vue'
import { authToken } from '../services/authSession.js'
import { useQuickEntryWizard } from '../composables/useQuickEntryWizard.js'
const AutoPayPage = defineAsyncComponent(() => import('./autopay/AutoPayPage.vue'))
const wizard = useQuickEntryWizard()
const emit = defineEmits(['done', 'needs-verification', 'changed'])
function finish(destination) {
  wizard.close()
  emit(destination)
}
watch(authToken, () => {
  if (wizard.isOpen.value) wizard.close()
})
</script>
<template>
  <van-popup
    :show="wizard.isOpen.value"
    position="right"
    class="ap-wizard"
    :close-on-popstate="true"
    @update:show="(value) => !value && wizard.close()"
  >
    <AutoPayPage
      v-if="wizard.isOpen.value"
      @back="wizard.close()"
      @manual="finish('done')"
      @changed="emit('changed')"
      @needs-verification="finish('needs-verification')"
    />
  </van-popup>
</template>
<style scoped>
.ap-wizard {
  width: 100%;
  height: 100%;
  padding: env(safe-area-inset-top, 0px) 16px 0;
  background: var(--et-bg, #f6f8fa);
}
</style>
