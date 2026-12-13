<script setup>
import { computed, ref } from 'vue'
import { authToken, apiRequest, authEmail, emailVerified } from '../../../services/authSession.js'
import { guestItems, importDraft } from '../../../services/guestTransfer.js'
import { track } from '../../../services/analytics.js'
import { useWords } from './words.js'
const emit = defineEmits(['done', 'verify', 'cancel', 'busy'])
const w = useWords()
const local = guestItems()
const owner = authToken.value
const snapshot = ref(null)
const busy = ref(false)
const problem = ref('')
let draft
const label = (key) =>
  w(
    {
      savingGoal: 'goal',
      weeklyBudget: 'budget',
      payRates: 'rates',
      payProfile: 'work-setup',
      trip: 'trips',
    }[key] || key,
  )
const counts = computed(() => {
  const map = new Map()
  for (const { type } of local) map.set(type, (map.get(type) || 0) + 1)
  return [...map]
})
async function submit() {
  if (!owner || owner !== authToken.value || !emailVerified.value || busy.value) return
  busy.value = true
  emit('busy', true)
  problem.value = ''
  try {
    if (!snapshot.value) {
      draft = await importDraft()
      if (owner !== authToken.value) return
      if (
        draft.items.length > 400 ||
        new TextEncoder().encode(JSON.stringify(draft)).length > 256 * 1024
      ) {
        problem.value = 'tooMany'
        return
      }
      const result = await apiRequest('/life/import/preview', { method: 'POST', body: draft })
      if (owner === authToken.value) snapshot.value = result
    } else {
      const current = await importDraft()
      if (owner !== authToken.value) return
      if (
        current.requestId !== draft.requestId ||
        JSON.stringify(current.items) !== JSON.stringify(draft.items)
      ) {
        snapshot.value = null
        problem.value = 'changed'
        return
      }
      track('guest_import_started')
      const result = await apiRequest('/life/import', {
        method: 'POST',
        body: { ...draft, preview: snapshot.value.preview, consent: true },
      })
      if (owner === authToken.value) {
        track('guest_import_completed')
        emit('done', result)
      }
    }
  } catch (error) {
    if (error.status === 409) snapshot.value = null
    problem.value =
      error.status === 409
        ? 'changed'
        : error.status === 413
          ? 'tooMany'
          : error.status === 403
            ? 'verifyFirst'
            : 'fail'
    track('guest_import_failed')
  } finally {
    busy.value = false
    emit('busy', false)
  }
}
</script>
<template>
  <div class="et-stack">
    <b class="email">{{ authEmail }}</b>
    <p v-if="!local.length">{{ w('noImport') }}</p>
    <template v-else>
      <p>{{ w('transferAsk') }}</p>
      <div v-for="[key, n] in counts" class="et-row" :key="key">
        <span>{{ label(key) }}</span>
        <span v-if="snapshot"
          >{{ w('willAdd') }} {{ snapshot.byType[key] || 0 }} · {{ w('skipped') }}
          {{ snapshot.kept[key] || 0 }}</span
        ><b v-else>{{ n }}</b>
      </div>
      <p v-if="snapshot" role="status">
        {{ w(snapshot.replayed ? 'transferDone' : 'willAdd') }} {{ snapshot.imported }} ·
        {{ w('skipped') }} {{ snapshot.skipped }}
      </p>
      <p class="et-note" v-if="!emailVerified">{{ w('verifyFirst') }}</p>
      <p class="et-error" role="alert" v-if="problem">{{ w(problem) }}</p>
      <div class="et-actions">
        <button class="et-secondary" :disabled="busy" @click="emit('cancel')">
          {{ w('later') }}
        </button>
        <button v-if="!emailVerified" class="et-primary" @click="emit('verify')">
          {{ w('email') }}
        </button>
        <button v-else class="et-primary" :disabled="busy || problem === 'tooMany'" @click="submit">
          {{ w(busy ? 'loading' : snapshot ? 'import' : 'previewTransfer') }}
        </button>
      </div>
    </template>
  </div>
</template>
<style scoped>
.email {
  overflow-wrap: anywhere;
}
.et-row > span:first-child {
  flex: 0 0 33%;
}
.et-row {
  gap: 10px;
}
</style>
