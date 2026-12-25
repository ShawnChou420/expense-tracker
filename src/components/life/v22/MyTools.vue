<script setup>
import { computed, ref } from 'vue'
import { showToast, showConfirmDialog } from 'vant'
import {
  toolState,
  toolsRevision,
  saveTools,
  loadPreferences,
} from '../../../services/lifePreferences.js'
import { matchText } from '../../../domain/customCategories.js'
import { EXPENSE_GROUPS } from '../../../domain/expenses.js'
import { expenseGroupLabel } from '../../../i18n/labels.js'
import { toHundredths } from '../../../domain/landing.js'
import { formatAud } from '../../../domain/money.js'
import { amountsHidden } from '../../../services/amountPrivacy.js'
import { useWords } from './words.js'
const props = defineProps({ kind: String })
const emit = defineEmits(['busy', 'cancel'])
const w = useWords()
const jobs = props.kind === 'jobs'
const rows = computed(() => toolState.value[props.kind])
const busy = ref(false),
  error = ref(''),
  version = ref(toolsRevision.value),
  draft = ref(null)
function edit(item) {
  draft.value = item
    ? { ...item, rate: item.rateCents ? String(item.rateCents / 100) : '' }
    : {
        name: '',
        group: 'FOOD',
        keyword: '',
        rate: '',
        startTime: '',
        endTime: '',
        breakMinutes: 0,
      }
  version.value = toolsRevision.value
  error.value = ''
}
async function persist(list) {
  if (busy.value) return
  busy.value = true
  emit('busy', true)
  error.value = ''
  try {
    await saveTools({ [props.kind]: list }, version.value)
    version.value = toolsRevision.value
    draft.value = null
    showToast(w('saved'))
  } catch (err) {
    error.value = err.status === 409 ? 'changed' : 'fail'
  } finally {
    busy.value = false
    emit('busy', false)
  }
}
function save() {
  const x = draft.value
  const id = x.id || (jobs ? 'job-' : 'custom-') + crypto.randomUUID()
  const name = x.name.trim()
  const rateCents = toHundredths(x.rate, 100000)
  if (
    !name ||
    rows.value.some(
      (r) =>
        r.id !== id &&
        (matchText(r.name) === matchText(name) ||
          (!jobs && matchText(x.keyword) && matchText(x.keyword) === matchText(r.keyword))),
    )
  ) {
    error.value = 'fieldError'
    return
  }
  if (
    jobs &&
    (!rateCents ||
      !x.startTime ||
      !x.endTime ||
      x.startTime === x.endTime ||
      !Number.isInteger(x.breakMinutes) ||
      x.breakMinutes < 0 ||
      x.breakMinutes > 240)
  ) {
    error.value = 'fieldError'
    return
  }
  const item = jobs
    ? {
        id,
        name,
        rateCents,
        startTime: x.startTime,
        endTime: x.endTime,
        breakMinutes: x.breakMinutes,
      }
    : { id, name, group: x.group, keyword: x.keyword.trim() }
  persist(x.id ? rows.value.map((row) => (row.id === id ? item : row)) : [...rows.value, item])
}
async function remove() {
  try {
    await showConfirmDialog({
      message: w('confirmDelete'),
      confirmButtonText: w('delete'),
      cancelButtonText: w('cancel'),
    })
  } catch {
    return
  }
  await persist(rows.value.filter((row) => row.id !== draft.value.id))
}
async function reload() {
  if (await loadPreferences()) {
    draft.value = null
    error.value = ''
    version.value = toolsRevision.value
  }
}
if (!rows.value.length) edit()
</script>
<template>
  <div class="et-stack">
    <p class="et-note">{{ w(jobs ? 'rateHint' : 'ruleHint') }}</p>
    <template v-if="!draft">
      <button v-for="item in rows" :key="item.id" class="et-row" @click="edit(item)">
        <span>{{ item.name }}</span>
        <span
          >{{
            jobs
              ? (amountsHidden ? '••••' : formatAud(item.rateCents)) +
                ' · ' +
                item.startTime +
                '–' +
                item.endTime
              : expenseGroupLabel(item.group)
          }}
          <van-icon name="edit"
        /></span>
      </button>
      <button
        type="button"
        class="et-primary"
        :disabled="rows.length >= (jobs ? 24 : 64)"
        @click="edit()"
      >
        {{ w('add') }}
      </button>
    </template>
    <form v-else class="et-stack" @submit.prevent="save">
      <label
        >{{ w(jobs ? 'jobName' : 'categoryName')
        }}<input name="name" v-model="draft.name" required maxlength="60"
      /></label>
      <template v-if="jobs">
        <div class="et-fields">
          <label
            >{{ w('startShift')
            }}<input name="start" type="time" v-model="draft.startTime" required
          /></label>
          <label
            >{{ w('endShift') }}<input name="end" type="time" v-model="draft.endTime" required
          /></label>
          <label
            >{{ w('rate') }}<input name="rate" v-model="draft.rate" inputmode="decimal" required
          /></label>
          <label
            >{{ w('break')
            }}<input
              name="break"
              v-model.number="draft.breakMinutes"
              inputmode="numeric"
              type="number"
              min="0"
              max="240"
              step="1"
              required
          /></label>
        </div>
      </template>
      <template v-else>
        <label
          >{{ w('group')
          }}<select v-model="draft.group">
            <option v-for="group in EXPENSE_GROUPS" :key="group.id" :value="group.id">
              {{ expenseGroupLabel(group.id) }}
            </option>
          </select></label
        >
        <label
          >{{ w('keyword') }}<input name="keyword" v-model="draft.keyword" maxlength="60"
        /></label>
      </template>
      <button
        v-if="draft.id"
        type="button"
        class="et-link et-error"
        :disabled="busy"
        @click="remove"
      >
        {{ w('delete') }}
      </button>
      <div class="et-actions">
        <button
          type="button"
          class="et-secondary"
          :disabled="busy"
          @click="rows.length ? (draft = null) : emit('cancel')"
        >
          {{ w('cancel') }}
        </button>
        <button type="submit" class="et-primary" :disabled="busy">
          {{ w(busy ? 'loading' : 'save') }}
        </button>
      </div>
    </form>
    <p v-if="error" role="alert" class="et-error">
      {{ w(error) }}
      <button type="button" v-if="error === 'changed'" class="et-link" @click="reload">
        {{ w('reset') }}
      </button>
    </p>
  </div>
</template>
