<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { showConfirmDialog } from 'vant'
import { authToken } from '../../services/authSession.js'
import { amountsHidden } from '../../services/amountPrivacy.js'
import { expenseCategoryLabel } from '../../i18n/labels.js'
import { autoPayRepository as api } from '../../repositories/autoPayRepository.js'
import {
  AUTO_PAY_CURRENCIES,
  REVIEW_CATEGORIES,
  confirmationBody,
  reviewDraft,
  payErrorKey,
} from '../../domain/autoPay.js'
import { useAutoPayText } from './text.js'
import './autopay.css'

const props = defineProps({
  compact: { type: Boolean, default: true },
  weeklyBudgetRemainingCents: { type: Number, default: null },
})
const emit = defineEmits(['changed', 'open'])
const { t, locale } = useAutoPayText()
const result = ref(null)
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const feedback = ref('')
const review = ref(null)
const draft = ref(null)
const offset = ref(0)
const pending = computed(() => result.value?.pendingCount || 0)
const items = computed(() => result.value?.items || [])
const recent = computed(() => result.value?.recent || [])
const body = computed(() => draft.value && confirmationBody(draft.value))
let epoch = 0

function money(cents, currency) {
  if (!Number.isSafeInteger(cents) || amountsHidden.value) return '•••'
  if (!AUTO_PAY_CURRENCIES.includes(currency)) return t(currency ? 'whyFOREIGN' : 'whyCURRENCY')
  return new Intl.NumberFormat(locale.value, {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100)
}

function cancel() {
  review.value = null
  draft.value = null
}
function start(item) {
  review.value = item
  draft.value = reviewDraft(item)
  feedback.value = ''
  error.value = ''
}

async function refresh(page = offset.value) {
  if (!authToken.value || busy.value) return
  const generation = ++epoch
  loading.value = true
  error.value = ''
  try {
    const data = await api.inbox(page, props.compact)
    if (generation !== epoch) return
    if (!props.compact && page > 0 && !data.items.length) return refresh(0)
    result.value = data
    offset.value = page
    if (review.value && !data.items?.some((i) => i.id === review.value.id)) cancel()
  } catch (err) {
    if (generation === epoch) error.value = payErrorKey(err)
  } finally {
    if (generation === epoch) loading.value = false
  }
}
defineExpose({ refresh })

async function decide(item, choice) {
  if (busy.value || loading.value || amountsHidden.value) return
  const generation = epoch
  busy.value = true
  error.value = ''
  feedback.value = ''
  try {
    if (choice !== 'confirm') {
      const action = choice === 'undo' ? 'undo' : 'discard'
      const consent = await showConfirmDialog({
        title: t(action),
        message: t(action + 'Prompt'),
        confirmButtonText: t(action),
        cancelButtonText: t('cancel'),
      })
        .then(() => true)
        .catch(() => false)
      if (!consent || generation !== epoch) return
    }
    if (choice === 'confirm') {
      if (!body.value) {
        error.value = 'invalid'
        return
      }
      await api.confirm(item.id, body.value)
    } else if (choice === 'undo') await api.undo(item.id)
    else await api.dismiss(item.id)
    if (generation !== epoch) return
    cancel()
    feedback.value = choice === 'confirm' ? 'booked' : choice === 'undo' ? 'undone' : 'skipped'
    busy.value = false
    emit('changed')
    await refresh()
  } catch (err) {
    if (generation === epoch) error.value = payErrorKey(err)
  } finally {
    if (generation === epoch) busy.value = false
  }
}
function visible() {
  if (document.visibilityState === 'visible' && !review.value) refresh()
}
watch(
  authToken,
  () => {
    epoch++
    cancel()
    busy.value = false
    loading.value = false
    result.value = null
    feedback.value = ''
    error.value = ''
    refresh(0)
  },
  { immediate: true },
)
watch(amountsHidden, (hidden) => {
  if (hidden) cancel()
})
onMounted(() => document.addEventListener('visibilitychange', visible))
onBeforeUnmount(() => {
  epoch++
  document.removeEventListener('visibilitychange', visible)
})
</script>

<template>
  <section
    v-if="authToken && (!compact || pending)"
    class="et-pay ap-inbox"
    data-testid="autopay-inbox"
  >
    <button v-if="compact" type="button" class="ap-summary ap-secondary" @click="emit('open')">
      <van-icon name="envelop-o" /><span class="ap-grow">{{ t('count', { count: pending }) }}</span
      ><van-icon name="arrow" />
    </button>
    <div v-else class="ap-panel ap-stack">
      <div class="ap-row">
        <h2>{{ t('inbox') }}</h2>
        <button
          type="button"
          class="ap-icon"
          :aria-label="t('refresh')"
          :disabled="loading || busy"
          @click="refresh()"
        >
          <van-icon name="replay" />
        </button>
      </div>
      <p v-if="error" class="ap-error" role="alert">
        {{ t(error) }} <button type="button" @click="refresh()">{{ t('retry') }}</button>
      </p>
      <p v-else-if="feedback" class="ap-notice" role="status">{{ t(feedback) }}</p>
      <p v-if="loading && !result" class="ap-sub" role="status">{{ t('loading') }}</p>
      <template v-if="result">
        <div v-if="pending">
          <strong>{{ t('count', { count: pending }) }}</strong>
          <small>{{ t('excluded') }}</small>
        </div>
        <p v-else-if="!recent.length" class="ap-sub">{{ t('empty') }}</p>
        <p v-if="amountsHidden && (pending || recent.length)" class="ap-private">
          {{ t('private') }}
        </p>
        <template v-else>
          <ul v-if="items.length">
            <li v-for="item in items" :key="item.id" class="ap-line ap-stack">
              <div>
                <div class="ap-row">
                  <strong>{{ item.merchant || t('unknown') }}</strong>
                  <span class="ap-numeric">{{
                    item.amountMinor ? money(item.amountMinor, item.currency) : t('whyAMOUNT')
                  }}</span>
                </div>
                <small>{{ item.date }} · {{ t('why' + item.reason) }}</small>
              </div>
              <form
                v-if="review?.id === item.id"
                class="ap-stack"
                data-testid="autopay-review"
                @submit.prevent="decide(item, 'confirm')"
              >
                <p
                  v-if="item.currency && !AUTO_PAY_CURRENCIES.includes(item.currency)"
                  class="ap-notice"
                >
                  {{ t('unsupported', { code: item.currency }) }}
                </p>
                <label
                  >{{ t('date')
                  }}<input
                    v-model="draft.date"
                    type="date"
                    min="2000-01-01"
                    max="2100-12-31"
                    required
                /></label>
                <div class="ap-amount">
                  <label
                    >{{ t('amount')
                    }}<input
                      v-model="draft.amount"
                      type="text"
                      inputmode="decimal"
                      autocomplete="off"
                      maxlength="10"
                      placeholder="0.00"
                      required
                  /></label>
                  <label
                    >{{ t('currency')
                    }}<select
                      v-model="draft.currency"
                      required
                      @change="
                        item.currency && item.currency !== draft.currency && (draft.amount = '')
                      "
                    >
                      <option value="" disabled>{{ t('choose') }}</option>
                      <option v-for="code in AUTO_PAY_CURRENCIES" :key="code" :value="code">
                        {{ code }}
                      </option>
                    </select></label
                  >
                </div>
                <small v-if="draft.currency && draft.currency !== 'AUD'">{{
                  t('foreignHint')
                }}</small>
                <label
                  >{{ t('merchant')
                  }}<input
                    v-model.trim="draft.merchant"
                    type="text"
                    autocomplete="off"
                    maxlength="120"
                /></label>
                <label class="ap-check"
                  ><input v-model="draft.refund" type="checkbox" />{{ t('refund') }}</label
                >
                <label v-if="!draft.refund"
                  >{{ t('category')
                  }}<select v-model="draft.category">
                    <option v-for="code in REVIEW_CATEGORIES" :key="code" :value="code">
                      {{ expenseCategoryLabel(code) }}
                    </option>
                  </select></label
                >
                <label v-if="draft.merchant && !draft.refund" class="ap-check"
                  ><input v-model="draft.remember" type="checkbox" />{{ t('remember') }}</label
                >
                <small v-if="!body">{{ t('invalid') }}</small>
                <div class="ap-row">
                  <button type="button" :disabled="busy" @click="cancel">{{ t('cancel') }}</button>
                  <button type="submit" class="ap-cta" :disabled="!body || busy || loading">
                    {{ t(item.reason === 'DUPLICATE' ? 'keepBoth' : 'book') }}
                  </button>
                </div>
              </form>
              <div v-else-if="!review" class="ap-row">
                <button type="button" :disabled="busy || loading" @click="decide(item, 'dismiss')">
                  {{ t('discard') }}
                </button>
                <button
                  type="button"
                  class="ap-secondary"
                  :disabled="busy || loading"
                  data-testid="autopay-open-review"
                  @click="start(item)"
                >
                  {{ t('action') }}
                </button>
              </div>
            </li>
          </ul>
          <div v-if="pending > 20 && !review" class="ap-row">
            <button
              type="button"
              :disabled="offset === 0 || loading || busy"
              @click="refresh(offset - 20)"
            >
              {{ t('prev') }}
            </button>
            <button
              type="button"
              :disabled="offset + 20 >= pending || loading || busy"
              @click="refresh(offset + 20)"
            >
              {{ t('more') }}
            </button>
          </div>
          <template v-if="recent.length">
            <h3>{{ t('recent') }}</h3>
            <p v-if="Number.isSafeInteger(weeklyBudgetRemainingCents)" class="ap-sub">
              {{ t('remaining', { amount: money(weeklyBudgetRemainingCents, 'AUD') }) }}
            </p>
            <ul>
              <li v-for="item in recent" :key="item.id" class="ap-line">
                <div class="ap-row">
                  <strong>{{ item.merchant }}</strong>
                  <span class="ap-numeric"
                    >{{ item.refund ? '+' : '−' }}{{ money(item.amountMinor, item.currency) }}</span
                  >
                </div>
                <div class="ap-row">
                  <small>{{ item.date }}</small>
                  <button
                    v-if="item.canUndo"
                    type="button"
                    :disabled="busy || loading || !!review"
                    @click="decide(item, 'undo')"
                  >
                    {{ t('undo') }}
                  </button>
                  <small v-else>{{ t('editLedger') }}</small>
                </div>
              </li>
            </ul>
          </template>
        </template>
      </template>
    </div>
  </section>
</template>
<style scoped>
.ap-summary {
  width: 100%;
  padding-block: 12px;
  justify-content: flex-start;
  text-align: start;
}
.ap-summary .van-icon {
  font-size: 1.2rem;
}
.ap-amount {
  display: grid;
  gap: 10px;
  grid-template-columns: repeat(auto-fit, minmax(min(122px, 100%), 1fr));
}
.ap-amount label {
  align-content: end;
}
</style>
