<script setup>
// 首頁「本週生活費」：每週預算、已花、剩餘與本週納入預算的明細。
// 一律以 AUD 計算與顯示（不跟著首頁顯示幣別換算），計算口徑見 domain/weeklyBudget.js。
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatDateRange, formatMonthDay } from '../i18n/format.js'
import { WEEKLY_BUDGET } from '../domain/weeklyBudget.js'
import { parseQuickMoney } from '../domain/quickEstimate.js'
import { maskAmount } from '../domain/displayCurrency.js'

const props = defineProps({
  /** null＝尚未設定（或已停用） */
  budgetCents: { type: Number, default: null },
  /** 第一次讀取完成前不顯示任何金額，避免誤顯「花了 A$0」 */
  loaded: { type: Boolean, default: false },
  /** 從來沒讀到資料就失敗 */
  loadFailed: { type: Boolean, default: false },
  /** 已有資料，但背景更新失敗：保留數字並標記 */
  stale: { type: Boolean, default: false },
  /** 部分來源讀取失敗（例如手動交易），金額可能不完整 */
  partial: { type: Boolean, default: false },
  /** @type {import('vue').PropType<ReturnType<typeof import('../domain/weeklyBudget.js').summarizeWeeklyBudget> | null>} */
  summary: { type: Object, default: null },
  /** @type {import('vue').PropType<import('../domain/weeklyBudget.js').BudgetLine[]>} */
  lines: { type: Array, default: () => [] },
  missingConversionCount: { type: Number, default: 0 },
  /** @type {import('vue').PropType<{ start: string, end: string } | null>} */
  range: { type: Object, default: null },
  mask: { type: Boolean, default: false },
  /** 儲存預算：回傳實際保存的值；失敗時丟錯 */
  /** @type {import('vue').PropType<(cents: number | null) => Promise<unknown>>} */
  saveBudget: { type: Function, required: true },
})
const emit = defineEmits(['add-expense', 'open-line', 'retry'])
const { t } = useI18n()

const money = (/** @type {number} */ cents) => {
  const text = `A$${(cents / 100).toLocaleString('en-AU', {
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`
  return props.mask ? maskAmount(text) : text
}

const editing = ref(false)
const amountText = ref('')
const amountError = ref(false)
const saving = ref(false)
const detailsOpen = ref(false)

function startEdit() {
  amountText.value = ((props.budgetCents ?? WEEKLY_BUDGET.suggestedCents) / 100).toFixed(2)
  amountError.value = false
  editing.value = true
}
watch(
  () => props.budgetCents,
  () => {
    if (!saving.value) editing.value = false
  },
)
async function submit(/** @type {boolean} */ disable = false) {
  let cents = null
  if (!disable) {
    cents = parseQuickMoney(amountText.value, { minCents: 0, maxCents: Number.MAX_SAFE_INTEGER })
    amountError.value =
      cents === null || cents < WEEKLY_BUDGET.minCents || cents > WEEKLY_BUDGET.maxCents
    if (amountError.value) return
  }
  saving.value = true
  try {
    await props.saveBudget(cents)
    editing.value = false
  } catch {
    // 錯誤訊息由父層提示；留在表單保留輸入
  } finally {
    saving.value = false
  }
}

const statusText = computed(() => {
  const summary = props.summary
  if (!summary) return ''
  if (summary.status === 'over') return t('weeklyBudget.over', { amount: money(summary.overCents) })
  if (summary.status === 'reached') return t('weeklyBudget.reached')
  if (summary.status === 'warning') return t('weeklyBudget.warning')
  return ''
})
const periodLabel = computed(() => (props.range ? formatDateRange(props.range) : ''))
</script>

<template>
  <section
    class="budget-card"
    :class="summary ? `is-${summary.status}` : ''"
    aria-labelledby="weekly-budget-title"
  >
    <header class="budget-card__header">
      <h2 id="weekly-budget-title">{{ t('weeklyBudget.title') }}</h2>
      <span v-if="periodLabel" class="budget-card__period">{{ periodLabel }}</span>
    </header>

    <!-- 設定／編輯預算：同一張卡內切換，不另開彈窗 -->
    <form v-if="editing" class="budget-card__form" @submit.prevent="submit(false)">
      <label for="weekly-budget-amount">{{ t('weeklyBudget.amountLabel') }}</label>
      <div class="budget-card__input">
        <span aria-hidden="true">A$</span>
        <input
          id="weekly-budget-amount"
          v-model="amountText"
          inputmode="decimal"
          autocomplete="off"
          enterkeyhint="done"
          :aria-invalid="amountError"
          aria-describedby="weekly-budget-hint"
        />
      </div>
      <p id="weekly-budget-hint" class="budget-card__hint" :class="{ 'is-error': amountError }">
        {{ amountError ? t('weeklyBudget.rangeError') : t('weeklyBudget.setBody') }}
      </p>
      <div class="budget-card__actions">
        <van-button type="primary" size="small" round native-type="submit" :loading="saving">
          {{ t('common.save') }}
        </van-button>
        <van-button size="small" round plain :disabled="saving" @click="editing = false">
          {{ t('common.cancel') }}
        </van-button>
        <button
          v-if="budgetCents !== null"
          type="button"
          class="budget-card__link budget-card__link--danger"
          :disabled="saving"
          @click="submit(true)"
        >
          {{ t('weeklyBudget.disable') }}
        </button>
      </div>
    </form>

    <template v-else-if="!loaded">
      <p v-if="loadFailed" class="budget-card__notice" role="alert">
        {{ t('weeklyBudget.loadFailed') }}
        <button type="button" class="budget-card__link" @click="emit('retry')">
          {{ t('common.retry') }}
        </button>
      </p>
      <p v-else class="budget-card__muted" aria-live="polite">{{ t('weeklyBudget.loading') }}</p>
    </template>

    <template v-else-if="budgetCents === null">
      <p class="budget-card__muted">{{ t('weeklyBudget.setBody') }}</p>
      <van-button type="primary" size="small" round icon="balance-o" @click="startEdit">
        {{ t('weeklyBudget.setTitle') }}
      </van-button>
    </template>

    <template v-else-if="summary">
      <p class="budget-card__headline" aria-live="polite">
        <template v-if="summary.status === 'over'">{{
          t('weeklyBudget.over', { amount: money(summary.overCents) })
        }}</template>
        <template v-else>{{
          t('weeklyBudget.remaining', { amount: money(summary.remainingCents) })
        }}</template>
      </p>
      <p class="budget-card__sub">
        {{
          t('weeklyBudget.spentOfBudget', {
            spent: money(summary.spentCents),
            budget: money(summary.budgetCents),
          })
        }}
        <span class="budget-card__percent">{{ summary.percent }}%</span>
      </p>
      <div
        class="budget-card__bar"
        role="progressbar"
        :aria-valuenow="summary.percent"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuetext="`${summary.percent}%`"
        :aria-label="t('weeklyBudget.title')"
      >
        <span :style="{ width: `${summary.barPercent}%` }"></span>
      </div>
      <p v-if="statusText && summary.status !== 'over'" class="budget-card__status">
        <van-icon name="warning-o" aria-hidden="true" /> {{ statusText }}
      </p>
      <p v-if="summary.remainingCents > 0" class="budget-card__muted">
        {{
          t('weeklyBudget.daily', {
            days: summary.daysLeft,
            amount: money(summary.dailyAllowanceCents),
          })
        }}
      </p>
      <p class="budget-card__muted budget-card__small">{{ t('weeklyBudget.excludesNote') }}</p>
      <p v-if="stale" class="budget-card__notice" role="status">
        {{ t('weeklyBudget.refreshFailed') }}
        <button type="button" class="budget-card__link" @click="emit('retry')">
          {{ t('common.retry') }}
        </button>
      </p>
      <p v-if="partial" class="budget-card__notice">{{ t('weeklyBudget.partial') }}</p>
      <p v-if="missingConversionCount" class="budget-card__notice">
        {{ t('weeklyBudget.missingConversion', { count: missingConversionCount }) }}
      </p>
      <p v-if="summary.reviewCount" class="budget-card__muted budget-card__small">
        {{ t('weeklyBudget.reviewHint', { count: summary.reviewCount }) }}
      </p>

      <div class="budget-card__actions">
        <van-button type="primary" size="small" round icon="plus" @click="emit('add-expense')">
          {{ t('weeklyBudget.addExpense') }}
        </van-button>
        <button
          type="button"
          class="budget-card__link"
          :aria-expanded="detailsOpen"
          aria-controls="weekly-budget-lines"
          @click="detailsOpen = !detailsOpen"
        >
          {{ detailsOpen ? t('weeklyBudget.hideDetails') : t('weeklyBudget.viewDetails') }}
        </button>
        <button type="button" class="budget-card__link" @click="startEdit">
          {{ t('weeklyBudget.edit') }}
        </button>
      </div>

      <div v-if="detailsOpen" id="weekly-budget-lines" class="budget-card__lines">
        <p v-if="!lines.length" class="budget-card__muted">{{ t('weeklyBudget.noLines') }}</p>
        <ul v-else>
          <li v-for="line in lines" :key="line.key">
            <button type="button" @click="emit('open-line', line)">
              <span class="budget-card__line-date">{{ formatMonthDay(line.date) }}</span>
              <span class="budget-card__line-title">
                {{
                  line.title || line.customCategoryName || t(`expenseCategories.${line.category}`)
                }}
                <small v-if="line.needsReview" class="budget-card__review">{{
                  t('weeklyBudget.needsReview')
                }}</small>
                <small v-if="line.currency">{{ line.currency }}</small>
              </span>
              <span class="budget-card__line-amount">−{{ money(line.amountCents) }}</span>
            </button>
          </li>
        </ul>
        <p class="budget-card__muted budget-card__small">{{ t('weeklyBudget.excludedDetail') }}</p>
      </div>
    </template>
  </section>
</template>

<style scoped>
.budget-card {
  display: grid;
  gap: 8px;
  padding: 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-large);
  background: var(--color-surface);
}
.budget-card__header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.budget-card__header h2 {
  margin: 0;
  color: var(--color-heading);
  font-size: 15px;
  font-weight: 700;
}
.budget-card__period {
  color: var(--color-muted);
  font-size: var(--font-caption);
}
.budget-card__headline {
  margin: 0;
  color: var(--color-heading);
  font-size: clamp(24px, 7vw, 30px);
  font-weight: 800;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}
.budget-card.is-over .budget-card__headline {
  color: var(--color-expense);
}
.budget-card__sub {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin: 0;
  color: var(--color-muted);
  font-size: 14px;
  font-variant-numeric: tabular-nums;
}
.budget-card__percent {
  font-weight: 700;
}
.budget-card__bar {
  height: 8px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--color-border);
}
.budget-card__bar span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--color-primary);
}
.budget-card.is-warning .budget-card__bar span,
.budget-card.is-reached .budget-card__bar span {
  background: #d97706;
}
.budget-card.is-over .budget-card__bar span {
  background: var(--color-expense);
}
.budget-card__status {
  margin: 0;
  color: #b45309;
  font-size: 14px;
  font-weight: 700;
}
.budget-card__muted {
  margin: 0;
  color: var(--color-muted);
  font-size: 14px;
  line-height: 1.5;
}
.budget-card__small {
  font-size: var(--font-caption);
}
.budget-card__notice {
  margin: 0;
  color: #b45309;
  font-size: 13px;
  line-height: 1.5;
}
.budget-card__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
  margin-top: 4px;
}
.budget-card__link {
  min-height: var(--touch-target);
  padding: 0 2px;
  border: 0;
  background: none;
  color: var(--color-primary);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}
.budget-card__link--danger {
  color: var(--color-expense);
}
.budget-card__form {
  display: grid;
  gap: 8px;
}
.budget-card__form label {
  color: var(--color-heading);
  font-size: 14px;
  font-weight: 700;
}
.budget-card__input {
  display: flex;
  align-items: baseline;
  gap: 4px;
  font-size: 22px;
  font-weight: 800;
}
.budget-card__input input {
  width: 8ch;
  padding: 2px 4px;
  border: 0;
  border-bottom: 2px dashed var(--color-border);
  background: transparent;
  color: inherit;
  font: inherit;
  font-variant-numeric: tabular-nums;
}
.budget-card__input input:focus {
  border-bottom-color: var(--color-primary);
  outline: none;
}
.budget-card__hint {
  margin: 0;
  color: var(--color-muted);
  font-size: var(--font-caption);
}
.budget-card__hint.is-error {
  color: var(--color-expense);
  font-weight: 700;
}
.budget-card__lines ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.budget-card__lines li + li {
  border-top: 1px solid var(--color-border);
}
.budget-card__lines button {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: var(--touch-target);
  padding: 6px 0;
  border: 0;
  background: none;
  color: var(--color-heading);
  font: inherit;
  font-size: 14px;
  text-align: left;
  cursor: pointer;
}
.budget-card__line-date {
  min-width: 4.5em;
  color: var(--color-muted);
  font-size: 13px;
}
.budget-card__line-title {
  flex: 1;
  display: flex;
  flex-wrap: wrap;
  gap: 4px 6px;
  align-items: baseline;
}
.budget-card__line-title small {
  color: var(--color-muted);
  font-size: 12px;
}
.budget-card__review {
  padding: 0 6px;
  border-radius: 999px;
  background: #fef3c7;
  color: #92400e !important;
  font-weight: 700;
}
.budget-card__line-amount {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
</style>
