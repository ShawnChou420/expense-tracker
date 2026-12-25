<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { CONTACT_EMAIL, PRIVACY_UPDATED } from '../../../config/beta.js'
import LanguageSwitcher from '../../LanguageSwitcher.vue'
import Glyph from './Glyph.vue'
import { useWords } from './words.js'
const w = useWords()
const { t } = useI18n()
const props = defineProps({ page: String, modal: Boolean })
const emit = defineEmits(['close'])
const sections = computed(() =>
  props.page === 'terms'
    ? [
        ['legalEstimate', 'purpose'],
        ['legalRecords', 'respect'],
        ['legalUpload', 'optional'],
      ]
    : [
        ['legalDevice', 'localDisclosure'],
        ['legalRecords', 'memberDisclosure'],
        ['legalUpload', 'vendorDisclosure'],
        ['legalAccess', 'deleteDisclosure'],
      ],
)
</script>
<template>
  <article class="et-sheet et-stack" :class="{ 'public-page': !modal }">
    <header class="et-sheet-title">
      <h2>{{ w(page) }}</h2>
      <LanguageSwitcher />
      <button v-if="modal" class="et-square" :aria-label="w('close')" @click="emit('close')">
        <Glyph name="close" />
      </button>
      <a v-else href="/" class="et-square" :aria-label="w('back')"><Glyph name="left" /></a>
    </header>
    <small>Expense Tracker · {{ PRIVACY_UPDATED }}</small>
    <section v-for="[heading, body] in sections" :key="heading">
      <h3>{{ w(heading) }}</h3>
      <p>{{ w(body) }}</p>
      <template v-if="body === 'memberDisclosure'">
        <p>{{ t('privacy.saved.google') }}</p>
        <p>{{ t('privacy.saved.fuel') }}</p>
      </template>
      <p v-if="body === 'deleteDisclosure'">{{ t('privacy.delete.account') }}</p>
    </section>
    <a v-if="CONTACT_EMAIL" :href="'mailto:' + CONTACT_EMAIL">{{ CONTACT_EMAIL }}</a>
  </article>
</template>
<style scoped>
.public-page {
  padding-top: env(safe-area-inset-top, 0px);
  background: var(--et-surface);
  min-height: 100dvh;
}
.et-sheet-title {
  margin-bottom: 0;
  gap: 6px;
}
.et-sheet-title h2 {
  flex: 1;
}
p {
  margin-top: 6px !important;
  line-height: 1.8;
  overflow-wrap: anywhere;
}
a {
  color: var(--et-primary);
}
</style>
