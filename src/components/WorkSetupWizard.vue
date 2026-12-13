<script setup>
// 工作設定精靈：Step 1 薪資費率 → Step 2 班別與每週排班 → Step 3 Smoko 與預覽 → 完成。
// 這裡只負責收集與顯示；保存、試算都交給 App（費率、計算引擎在那裡）。
import { computed, ref, watch } from 'vue'
import { formatAud } from '../domain/money.js'
import { RATE_FIELDS, getDefaultDerivedRate } from '../domain/payslip/rates.js'
import {
  LOADING_KEYS,
  PAY_STATUS,
  SHIFT_PRESETS,
  WEEKDAYS,
  createShiftTemplate,
  crossesMidnight,
  describeSmoko,
  shiftDayKind,
  describeWeekPlan,
  getTemplateTimes,
  getWeekdayShift,
  setWeekdayShifts,
} from '../domain/workProfile.js'
import { showToast } from 'vant'
import { useI18n } from 'vue-i18n'
import { formatHoursLabel as formatHours, joinList } from '../i18n/format.js'
import { rateFlagLabels, rateLabel, shiftNameLabel } from '../i18n/labels.js'

const { t } = useI18n()
const props = defineProps({
  show: Boolean,
  step: { type: Number, default: 1 },
  // 直接打開手動輸入表單（例如薪資單讀不到時改手動設定）
  manual: Boolean,
  profile: { type: Object, required: true },
  // 目前保存的費率：{ baseRate, ppeAllowance, withholdingTaxRate, loadings: { key: value } }
  pay: { type: Object, required: true },
  latestPayslip: { type: Object, default: null },
  pendingAction: { type: Object, default: null },
  // (draftProfile) => { days: [...], summary } | null；用目前費率試算一週
  previewWeek: { type: Function, required: true },
  // 保存由 App 處理（回傳 Promise），成功後才前往下一步
  savePay: { type: Function, required: true },
  saveSchedule: { type: Function, required: true },
})
const emit = defineEmits(['update:show', 'upload-payslip', 'continue'])

// Vue 的 reactive proxy 不能用 structuredClone，設定都是純 JSON 資料
const clonePlain = (value) => JSON.parse(JSON.stringify(value))

const current = ref(1) // 1 | 2 | 3 | 4（完成）
const manualMode = ref(false)
const saving = ref(false)
const manual = ref({ baseRate: '', ppeAllowance: '', withholdingPercent: '', loadings: {}, allowProvisional: false })
const draft = ref({ shiftTemplates: [], weekPlan: {}, cleaningDays: {}, offDayRule: 'SKIP', smoko: { mode: 'AUTO', count: 1, minutes: 30, paid: false } })
const smokoChoice = ref('AUTO') // AUTO | 0 | 1 | 2 | CUSTOM

const payConfigured = computed(() => props.profile.payStatus !== PAY_STATUS.NOT_CONFIGURED && props.pay.baseRate > 0)
const steps = [{ id: 1 }, { id: 2 }, { id: 3 }]

function initialise() {
  current.value = props.step
  manualMode.value = props.manual && props.step === 1
  const loadings = {}
  for (const key of LOADING_KEYS) {
    if (props.profile.confirmedRateKeys.includes(key) && props.pay.loadings?.[key] != null) {
      loadings[key] = String(props.pay.loadings[key])
    }
  }
  manual.value = {
    baseRate: props.pay.baseRate > 0 ? String(props.pay.baseRate) : '',
    ppeAllowance: props.pay.ppeAllowance > 0 ? String(props.pay.ppeAllowance) : '',
    withholdingPercent:
      props.pay.withholdingTaxRate > 0 ? String(Math.round(props.pay.withholdingTaxRate * 10000) / 100) : '',
    loadings,
    allowProvisional: props.profile.allowProvisionalRates,
  }
  draft.value = clonePlain({
    shiftTemplates: props.profile.shiftTemplates,
    weekPlan: props.profile.weekPlan,
    // 不再另外設定清潔日：舊的固定清潔日轉成那天自己的時間，結果不變
    cleaningDays: {},
    dayTimes: legacyDayTimes(props.profile),
    offDayRule: props.profile.offDayRule,
    smoko: props.profile.smoko,
  })
  const { mode, count } = draft.value.smoko
  smokoChoice.value = mode === 'AUTO' ? 'AUTO' : count <= 2 ? String(count) : 'CUSTOM'
}
watch(
  () => props.show,
  (show) => {
    if (show) initialise()
  },
  { immediate: true },
)
// 薪資單匯入完成後 App 會把精靈帶到 Step 2
watch(
  () => props.step,
  (step) => {
    if (props.show) current.value = step
  },
)

const close = () => emit('update:show', false)

// ---------- Step 1：薪資 ----------
const loadingFields = RATE_FIELDS.filter((field) => LOADING_KEYS.includes(field.key))
const manualBase = computed(() => Number(manual.value.baseRate))
const manualErrors = computed(() => {
  const errors = {}
  if (!(manualBase.value > 0) || manualBase.value > 1000) errors.baseRate = t('wizard.errorBaseRate')
  const ppe = manual.value.ppeAllowance === '' ? 0 : Number(manual.value.ppeAllowance)
  if (!Number.isFinite(ppe) || ppe < 0) errors.ppeAllowance = t('wizard.errorAmount')
  const tax = manual.value.withholdingPercent === '' ? 0 : Number(manual.value.withholdingPercent)
  if (!Number.isFinite(tax) || tax < 0 || tax > 60) errors.withholdingPercent = t('wizard.errorPercent')
  for (const key of LOADING_KEYS) {
    const raw = manual.value.loadings[key]
    if (raw === undefined || raw === '') continue
    const value = Number(raw)
    if (!Number.isFinite(value) || value < 0 || value > 1000) errors[key] = t('wizard.errorRate')
  }
  return errors
})
const unfilledLoadings = computed(() =>
  loadingFields.filter((field) => (manual.value.loadings[field.key] ?? '') === ''),
)
const suggestion = (key) => {
  const value = manualBase.value > 0 ? getDefaultDerivedRate(key, manualBase.value) : null
  return value === null ? '' : t('wizard.defaultSuggestion', { amount: `$${value.toFixed(2)}` })
}
const round = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits

async function saveManualPay() {
  if (Object.keys(manualErrors.value).length) return
  const confirmed = {}
  for (const key of LOADING_KEYS) {
    const raw = manual.value.loadings[key]
    if (raw !== undefined && raw !== '') confirmed[key] = round(Number(raw), 4)
  }
  saving.value = true
  try {
    await props.savePay({
      baseRate: round(manualBase.value, 4),
      ppeAllowance: manual.value.ppeAllowance === '' ? 0 : round(Number(manual.value.ppeAllowance), 2),
      withholdingTaxRate:
        manual.value.withholdingPercent === '' ? 0 : round(Number(manual.value.withholdingPercent) / 100, 4),
      confirmed,
      allowProvisional: manual.value.allowProvisional,
    })
    manualMode.value = false
    current.value = 2
  } finally {
    saving.value = false
  }
}

const paySourceLabel = computed(() => {
  if (props.profile.payStatus === PAY_STATUS.PAYSLIP_CONFIRMED) {
    return props.latestPayslip ? t('wizard.fromPayslipOn', { date: props.latestPayslip.payDate }) : t('wizard.fromPayslip')
  }
  return t('work.manualRates')
})
const confirmedLoadingLabels = computed(() =>
  loadingFields.filter((field) => props.profile.confirmedRateKeys.includes(field.key)).map((field) => rateLabel(field.key, field.label)),
)
const unconfirmedLoadingLabels = computed(() =>
  loadingFields.filter((field) => !props.profile.confirmedRateKeys.includes(field.key)).map((field) => rateLabel(field.key, field.label)),
)

/** 舊設定的固定清潔日 → 那天自己的上下班時間 */
function legacyDayTimes(profile) {
  const result = { ...(profile.dayTimes ?? {}) }
  for (const { day } of WEEKDAYS) {
    const shift = getWeekdayShift(profile, day)
    if (shift?.isCleaningDay && !result[day]) result[day] = { startTime: shift.startTime, endTime: shift.endTime }
  }
  return clonePlain(result)
}

// ---------- Step 2：班別 ----------
// 預設班別名稱依目前語言建立（使用者之後可以改名）
const presetChoices = [...SHIFT_PRESETS.map((preset) => ({ ...preset, name: shiftNameLabel(preset.name, preset.preset) })), { preset: 'CUSTOM', name: t('wizard.customShift'), startTime: '', endTime: '', cleaningStartTime: null, cleaningEndTime: null }]
const hasPreset = (preset) => draft.value.shiftTemplates.some((item) => item.preset === preset)
function togglePreset(choice) {
  if (choice.preset !== 'CUSTOM' && hasPreset(choice.preset)) {
    const template = draft.value.shiftTemplates.find((item) => item.preset === choice.preset)
    removeTemplate(template.id)
    return
  }
  const id = crypto.randomUUID().slice(0, 8)
  // 不再帶入清潔日時間；時間特別的日子（例如清潔日）請新增自訂班別
  draft.value.shiftTemplates.push(
    createShiftTemplate(
      id,
      choice.preset === 'CUSTOM' ? { name: '' } : { ...choice, cleaningStartTime: null, cleaningEndTime: null },
    ),
  )
}
function removeTemplate(id) {
  draft.value.shiftTemplates = draft.value.shiftTemplates.filter((item) => item.id !== id)
  for (const { day } of WEEKDAYS) {
    if (draft.value.weekPlan[day] === id) setDay(day, null)
  }
}
function setDay(day, templateId) {
  Object.assign(draft.value, setWeekdayShifts(draft.value, [day], { templateId }))
}
const templateFor = (/** @type {string | null} */ id) => draft.value.shiftTemplates.find((item) => item.id === id)
/** 每週班表的一列：這天的班別與時間（每天可以不同） */
const rowShift = (day) => getWeekdayShift(draft.value, day)

// 編輯一天或多天的班（Bottom Sheet）
const dayEditor = ref({ show: false, days: [], templateId: null, startTime: '', endTime: '' })
function openDayEditor(days) {
  const first = rowShift(days[0])
  dayEditor.value = {
    show: true,
    days: [...days],
    templateId: first?.templateId ?? null,
    startTime: first?.startTime ?? '',
    endTime: first?.endTime ?? '',
  }
}
function toggleEditorDay(day) {
  const days = dayEditor.value.days
  dayEditor.value.days = days.includes(day) ? days.filter((item) => item !== day) : [...days, day]
}
function chooseEditorTemplate(id) {
  dayEditor.value.templateId = id
  const template = templateFor(id)
  if (template) Object.assign(dayEditor.value, getTemplateTimes(template, false))
}
const editorTemplate = computed(() => templateFor(dayEditor.value.templateId))
const editorTimesCustom = computed(() => {
  const template = editorTemplate.value
  return Boolean(template) && (dayEditor.value.startTime !== template.startTime || dayEditor.value.endTime !== template.endTime)
})
const editorAttribution = computed(() => {
  const { days, startTime, endTime, templateId } = dayEditor.value
  if (!templateId || !days.length) return ''
  const first = WEEKDAYS.find((item) => days.includes(item.day))
  const kind = shiftDayKind(startTime, endTime)
  if (!kind) return ''
  return t(`wizard.shiftDay.${kind}`, { day: t(`weekdays.${first.day}`), start: startTime, end: endTime })
})
const editorTitle = computed(() => {
  const days = WEEKDAYS.filter((item) => dayEditor.value.days.includes(item.day))
  return days.length === 1
    ? t('wizard.editorOneDay', { day: t(`weekdays.${days[0].day}`) })
    : t('wizard.editorManyDays', { count: days.length })
})
function applyDayEditor() {
  const { days, templateId, startTime, endTime } = dayEditor.value
  if (!days.length) return showToast(t('wizard.pickADay'))
  if (templateId && (!TIME.test(startTime) || !TIME.test(endTime))) return showToast(t('payrollPage.chooseTimes'))
  if (templateId && startTime === endTime) return showToast(t('wizard.sameTimes'))
  Object.assign(draft.value, setWeekdayShifts(draft.value, days, { templateId, startTime, endTime }))
  dayEditor.value.show = false
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const templateErrors = computed(() =>
  Object.fromEntries(
    draft.value.shiftTemplates.map((item) => [
      item.id,
      !item.name.trim()
        ? t('wizard.nameRequired')
        : !TIME.test(item.startTime) || !TIME.test(item.endTime)
          ? t('payrollPage.chooseTimes')
          : item.startTime === item.endTime
            ? t('wizard.sameTimes')
            : '',
    ]),
  ),
)
const workdayCount = computed(() => WEEKDAYS.filter(({ day }) => draft.value.weekPlan[day]).length)
const step2Problem = computed(() => {
  if (!draft.value.shiftTemplates.length) return t('wizard.needTemplate')
  if (Object.values(templateErrors.value).some(Boolean)) return t('wizard.completeTemplates')
  if (!workdayCount.value) return t('wizard.chooseWorkdays')
  return ''
})
function shiftHours(template) {
  if (!TIME.test(template.startTime) || !TIME.test(template.endTime)) return ''
  const [sh, sm] = template.startTime.split(':').map(Number)
  const [eh, em] = template.endTime.split(':').map(Number)
  let minutes = eh * 60 + em - (sh * 60 + sm)
  if (minutes <= 0) minutes += 24 * 60
  return t('wizard.totalHours', { hours: formatHours(minutes) })
}

// ---------- Step 3：Smoko 與預覽 ----------
const smokoOptions = computed(() => [
  { value: 'AUTO', label: t('wizard.smokoAuto') },
  ...['0', '1', '2'].map((value) => ({ value, label: t('wizard.smokoTimes', { count: value }) })),
  { value: 'CUSTOM', label: t('wizard.smokoCustom') },
])
function chooseSmoko(value) {
  smokoChoice.value = value
  if (value === 'AUTO') draft.value.smoko.mode = 'AUTO'
  else {
    draft.value.smoko.mode = 'FIXED'
    if (value !== 'CUSTOM') draft.value.smoko.count = Number(value)
    else if (draft.value.smoko.count <= 2) draft.value.smoko.count = 3
  }
}
const draftProfile = computed(() => ({ ...props.profile, ...draft.value }))
const preview = computed(() => (current.value === 3 ? props.previewWeek(draftProfile.value) : null))

async function submitSchedule() {
  if (step2Problem.value) {
    current.value = 2
    return
  }
  saving.value = true
  try {
    await props.saveSchedule(clonePlain(draft.value))
    current.value = 4
  } finally {
    saving.value = false
  }
}

const doneSummary = computed(() => [
  ...describeWeekPlan(draftProfile.value),
  `Smoko：${describeSmoko(draft.value.smoko)}`,
])

function goTo(step) {
  if (step === 2 && !payConfigured.value) return
  if (step === 3 && step2Problem.value) return
  current.value = step
}
</script>

<template>
  <van-popup
    :show="show"
    position="right"
    safe-area-inset-bottom
    class="setup-sheet full-page-popup"
    @update:show="emit('update:show', $event)"
  >
    <div class="setup">
      <header class="setup__header full-page__header">
        <div>
          <span class="setup__eyebrow">{{ t('wizard.eyebrow') }}</span>
          <h2>
            {{
              current === 1
                ? t('wizard.titlePay')
                : current === 2
                  ? t('wizard.titleShifts')
                  : current === 3
                    ? t('wizard.titleSmoko')
                    : t('wizard.titleDone')
            }}
          </h2>
        </div>
        <button type="button" class="setup__close full-page__back" :aria-label="t('wizard.back')" @click="close">
          <van-icon name="arrow-left" />
        </button>
      </header>

      <ol v-if="current < 4" class="setup__steps" :aria-label="t('wizard.progressAria')">
        <li
          v-for="item in steps"
          :key="item.id"
          :class="{ 'is-active': current === item.id, 'is-done': current > item.id }"
        >
          <button type="button" :aria-current="current === item.id ? 'step' : undefined" @click="goTo(item.id)">
            <span class="setup__step-dot">
              <van-icon v-if="current > item.id" name="success" />
              <template v-else>{{ item.id }}</template>
            </span>
            {{ t(`wizard.steps.${item.id}`) }}
          </button>
        </li>
      </ol>

      <!-- Step 1 -->
      <section v-if="current === 1" class="setup__body">
        <template v-if="manualMode">
          <p class="setup__lead">{{ t('wizard.manualLead') }}</p>
          <p class="setup__sub">{{ t('wizard.manualSub') }}</p>
          <van-cell-group inset class="setup__group">
            <van-field
              v-model="manual.baseRate"
              :label="t('payrollPage.rates.baseRate')"
              type="number"
              inputmode="decimal"
              :placeholder="t('wizard.baseRatePlaceholder')"
              input-align="right"
              required
              :error-message="manual.baseRate !== '' ? manualErrors.baseRate : ''"
            >
              <template #extra><span class="setup__unit">{{ t('wizard.audPerHour') }}</span></template>
            </van-field>
            <van-field
              v-model="manual.ppeAllowance"
              :label="t('payrollPage.rates.ppeAllowance')"
              type="number"
              inputmode="decimal"
              :placeholder="t('wizard.ppePlaceholder')"
              input-align="right"
              :error-message="manualErrors.ppeAllowance"
            >
              <template #extra><span class="setup__unit">{{ t('wizard.audPerWeek') }}</span></template>
            </van-field>
            <van-field
              v-model="manual.withholdingPercent"
              :label="t('wizard.withholding')"
              type="number"
              inputmode="decimal"
              :placeholder="t('wizard.withholdingPlaceholder')"
              input-align="right"
              :error-message="manualErrors.withholdingPercent"
            >
              <template #extra><span class="setup__unit">%</span></template>
            </van-field>
          </van-cell-group>
          <p class="setup__note">{{ t('wizard.withholdingNote') }}</p>

          <h3 class="setup__title">{{ t('wizard.loadingsTitle') }}</h3>
          <van-cell-group inset class="setup__group">
            <van-field
              v-for="field in loadingFields"
              :key="field.key"
              v-model="manual.loadings[field.key]"
              :label="rateLabel(field.key, field.label)"
              type="number"
              inputmode="decimal"
              :placeholder="suggestion(field.key) || t('wizard.blankUnconfirmed')"
              input-align="right"
              :error-message="manualErrors[field.key]"
            >
              <template #extra><span class="setup__unit">{{ field.mode === 'FULL' ? t('wizard.fullRate') : t('wizard.perHourExtra') }}</span></template>
            </van-field>
          </van-cell-group>
          <div v-if="unfilledLoadings.length" class="setup__provisional">
            <van-checkbox v-model="manual.allowProvisional" shape="square" icon-size="18px">
              {{ t('wizard.allowProvisional') }}
            </van-checkbox>
            <p>
              {{ manual.allowProvisional ? t('wizard.provisionalOn') : t('wizard.provisionalOff') }}
              {{ t('wizard.unfilled', { items: joinList(unfilledLoadings.map((field) => rateLabel(field.key, field.label))) }) }}
            </p>
          </div>
          <div class="setup__actions">
            <van-button plain block @click="manualMode = false">{{ t('wizard.back') }}</van-button>
            <van-button
              type="primary"
              block
              :loading="saving"
              :disabled="Object.keys(manualErrors).length > 0"
              @click="saveManualPay"
            >
              {{ t('wizard.saveNext') }}
            </van-button>
          </div>
        </template>

        <template v-else-if="payConfigured">
          <div class="pay-summary">
            <div class="pay-summary__head">
              <van-icon name="passed" aria-hidden="true" />
              <span>
                <strong>{{ t('wizard.ratesConfirmed') }}</strong>
                <small>{{ paySourceLabel }}</small>
              </span>
            </div>
            <dl class="pay-summary__grid">
              <div><dt>{{ t('payrollPage.rates.baseRate') }}</dt><dd>${{ pay.baseRate.toFixed(2) }}</dd></div>
              <div><dt>{{ t('wizard.ppePerWeek') }}</dt><dd>${{ (pay.ppeAllowance || 0).toFixed(2) }}</dd></div>
              <div><dt>{{ t('wizard.withholdingThisPeriod') }}</dt><dd>{{ Math.round((pay.withholdingTaxRate || 0) * 10000) / 100 }}%</dd></div>
            </dl>
            <p v-if="confirmedLoadingLabels.length" class="pay-summary__line">
              <van-icon name="success" aria-hidden="true" />{{ t('wizard.confirmedList', { items: joinList(confirmedLoadingLabels) }) }}
            </p>
            <p v-if="unconfirmedLoadingLabels.length" class="pay-summary__line pay-summary__line--muted">
              <van-icon name="info-o" aria-hidden="true" />
              {{ t(profile.allowProvisionalRates ? 'wizard.provisionalList' : 'wizard.excludedList', { items: joinList(unconfirmedLoadingLabels) }) }}
            </p>
          </div>
          <div class="setup__secondary">
            <button type="button" @click="emit('upload-payslip')"><van-icon name="description-o" />{{ t('wizard.uploadNewPayslip') }}</button>
            <button type="button" @click="manualMode = true"><van-icon name="edit" />{{ t('wizard.editManually') }}</button>
          </div>
          <van-button type="primary" block class="setup__primary" @click="current = 2">{{ t('wizard.nextChooseShifts') }}</van-button>
        </template>

        <template v-else>
          <p class="setup__lead">{{ t('wizard.payLead') }}</p>
          <p class="setup__sub">{{ t('wizard.paySub') }}</p>
          <button type="button" class="choice choice--primary" @click="emit('upload-payslip')">
            <span class="choice__icon"><van-icon name="description-o" /></span>
            <span class="choice__text">
              <strong>{{ t('gate.uploadPayslip') }}</strong>
              <small>{{ t('wizard.uploadSub') }}</small>
            </span>
            <van-icon name="arrow" />
          </button>
          <button type="button" class="choice" @click="manualMode = true">
            <span class="choice__icon"><van-icon name="edit" /></span>
            <span class="choice__text">
              <strong>{{ t('gate.manualRates') }}</strong>
              <small>{{ t('wizard.manualSubShort') }}</small>
            </span>
            <van-icon name="arrow" />
          </button>
        </template>
      </section>

      <!-- Step 2 -->
      <section v-else-if="current === 2" class="setup__body">
        <p class="setup__sub">
          {{ t('wizard.presetHint') }}
        </p>
        <div class="presets" role="group" :aria-label="t('wizard.presetsAria')">
          <button
            v-for="choice in presetChoices"
            :key="choice.preset"
            type="button"
            class="preset"
            :class="{ 'is-selected': choice.preset !== 'CUSTOM' && hasPreset(choice.preset), 'preset--custom': choice.preset === 'CUSTOM' }"
            :aria-pressed="choice.preset !== 'CUSTOM' && hasPreset(choice.preset)"
            @click="togglePreset(choice)"
          >
            <van-icon
              :name="choice.preset === 'CUSTOM' ? 'plus' : hasPreset(choice.preset) ? 'checked' : 'circle'"
              class="preset__mark"
              aria-hidden="true"
            />
            <strong>{{ choice.name }}</strong>
            <small v-if="choice.preset !== 'CUSTOM'">
              {{ choice.startTime }}–{{ choice.endTime }}{{ crossesMidnight(choice) ? t('payrollPage.nextDayShort') : '' }}
            </small>
            <small v-else>{{ t('wizard.ownTimes') }}</small>
          </button>
        </div>

        <template v-if="draft.shiftTemplates.length">
          <h3 class="setup__title">{{ t('wizard.myShifts') }}</h3>
          <p class="setup__note">{{ t('wizard.myShiftsNote') }}</p>
          <article v-for="template in draft.shiftTemplates" :key="template.id" class="template">
            <div class="template__row">
              <input v-model="template.name" class="template__name" maxlength="20" :aria-label="t('wizard.shiftName')" :placeholder="t('wizard.shiftNamePlaceholder')" />
              <button type="button" class="template__remove" :aria-label="t('wizard.removeShift', { name: template.name })" @click="removeTemplate(template.id)">
                <van-icon name="delete-o" />
              </button>
            </div>
            <div class="template__times">
              <label>
                <small>{{ t('wizard.start') }}</small>
                <input v-model="template.startTime" type="time" step="300" />
              </label>
              <van-icon name="arrow" aria-hidden="true" />
              <label>
                <small>{{ t('wizard.finish') }}{{ crossesMidnight(template) && template.endTime ? t('wizard.nextDayParen') : '' }}</small>
                <input v-model="template.endTime" type="time" step="300" />
              </label>
            </div>
            <div class="template__meta">
              <span v-if="crossesMidnight(template) && template.startTime && template.endTime" class="tag tag--night">
                <van-icon name="moon-o" />{{ t('wizard.overnight') }}
              </span>
              <span v-if="shiftHours(template)" class="template__hours">{{ shiftHours(template) }}</span>
            </div>
            <p v-if="templateErrors[template.id]" class="template__error">{{ templateErrors[template.id] }}</p>
          </article>

          <h3 class="setup__title">{{ t('wizard.weeklyRoster') }}</h3>
          <p class="setup__note">{{ t('wizard.weeklyNote') }}</p>
          <button type="button" class="week__quick" @click="openDayEditor([1, 2, 3, 4, 5])">
            <van-icon name="setting-o" />{{ t('wizard.quickWeek') }}
          </button>
          <div class="week">
            <button
              v-for="weekday in WEEKDAYS"
              :key="weekday.day"
              type="button"
              class="week__row"
              :aria-label="t('wizard.editDay', { day: t(`weekdays.${weekday.day}`) })"
              @click="openDayEditor([weekday.day])"
            >
              <span class="week__day" :class="{ 'is-on': rowShift(weekday.day) }">{{ t(`weekdaysShort.${weekday.day}`) }}</span>
              <span class="week__shift" :class="{ 'is-rest': !rowShift(weekday.day) }">{{ shiftNameLabel(rowShift(weekday.day)?.name) || t('wizard.rest') }}</span>
              <span class="week__times">
                <template v-if="rowShift(weekday.day)">
                  {{ rowShift(weekday.day).startTime }}–{{ rowShift(weekday.day).endTime }}
                  <small v-if="rowShift(weekday.day).endTime <= rowShift(weekday.day).startTime">{{ t('wizard.nextDay') }}</small>
                </template>
              </span>
              <span class="week__edit"><van-icon name="edit" />{{ t('wizard.edit') }}</span>
            </button>
          </div>
          <div class="setup__offday">
            <span>{{ t('wizard.offDays') }}</span>
            <van-radio-group v-model="draft.offDayRule" direction="horizontal">
              <van-radio name="SKIP" icon-size="18px">{{ t('wizard.offSkip') }}</van-radio>
              <van-radio name="LEAVE" icon-size="18px">{{ t('wizard.offLeave') }}</van-radio>
            </van-radio-group>
          </div>
        </template>

        <p v-if="step2Problem" class="setup__problem">{{ step2Problem }}</p>
        <div class="setup__actions">
          <van-button plain block @click="current = 1">{{ t('wizard.previous') }}</van-button>
          <van-button type="primary" block :disabled="Boolean(step2Problem)" @click="current = 3">{{ t('wizard.next') }}</van-button>
        </div>
      </section>

      <!-- Step 3 -->
      <section v-else-if="current === 3" class="setup__body">
        <h3 class="setup__title setup__title--first">{{ t('wizard.smokoPerShift') }}</h3>
        <div class="segmented" role="radiogroup" :aria-label="t('wizard.smokoCountAria')">
          <button
            v-for="option in smokoOptions"
            :key="option.value"
            type="button"
            role="radio"
            :aria-checked="smokoChoice === option.value"
            :class="{ 'is-selected': smokoChoice === option.value }"
            @click="chooseSmoko(option.value)"
          >
            {{ option.label }}
          </button>
        </div>
        <p class="setup__note">
          {{
            smokoChoice === 'AUTO'
              ? t('wizard.smokoAutoNote')
              : t('wizard.smokoDayNote')
          }}
        </p>
        <van-cell-group inset class="setup__group">
          <van-cell v-if="smokoChoice === 'CUSTOM'" :title="t('wizard.perShiftCount')" center>
            <template #right-icon>
              <van-stepper v-model="draft.smoko.count" :min="0" :max="3" integer button-size="30px" />
            </template>
          </van-cell>
          <van-cell :title="t('wizard.minutesEach')" center>
            <template #right-icon>
              <van-stepper v-model="draft.smoko.minutes" :min="5" :max="60" :step="5" integer button-size="30px" />
            </template>
          </van-cell>
          <van-cell center :title="t('wizard.smokoPaid')" :label="t('wizard.smokoPaidHint')">
            <template #right-icon>
              <van-switch v-model="draft.smoko.paid" size="22px" />
            </template>
          </van-cell>
        </van-cell-group>

        <div v-if="preview" class="preview">
          <div class="preview__head">
            <span>{{ t('wizard.exampleWeek') }}</span>
            <strong>{{ formatAud(preview.summary.grossCents) }}</strong>
            <small>{{ t('wizard.previewSummary', { shifts: preview.summary.shiftCount, hours: formatHours(preview.summary.paidMinutes) }) }}</small>
          </div>
          <ul class="preview__days">
            <li v-for="day in preview.days" :key="day.date" :class="{ 'is-off': !day.name }">
              <span class="preview__date">{{ day.weekday }}<small>{{ day.date.slice(5).replace('-', '/') }}</small></span>
              <span class="preview__shift">
                <template v-if="day.name">
                  <strong>{{ shiftNameLabel(day.name) }}</strong>
                  <small><span class="nowrap">{{ day.time }}</span> · <span class="nowrap">{{ formatHours(day.paidMinutes) }}</span></small>
                </template>
                <template v-else>{{ day.leave ? t('wizard.dayOff') : t('wizard.rest') }}</template>
              </span>
              <span class="preview__pay">{{ day.name ? formatAud(day.grossCents) : '' }}</span>
            </li>
          </ul>
          <p v-if="preview.summary.rateFlags.provisional.length" class="preview__flag">
            <van-icon name="info-o" />{{ t('payrollPage.provisionalNote', { items: joinList(rateFlagLabels(preview.summary.rateFlags.provisional)) }) }}
          </p>
          <p v-if="preview.summary.rateFlags.excluded.length" class="preview__flag preview__flag--warn">
            <van-icon name="warning-o" />{{ t('payrollPage.excludedNote', { items: joinList(rateFlagLabels(preview.summary.rateFlags.excluded)) }) }}
          </p>
        </div>

        <div class="setup__actions">
          <van-button plain block @click="current = 2">{{ t('wizard.previous') }}</van-button>
          <van-button type="primary" block :loading="saving" @click="submitSchedule">{{ t('wizard.finishSetup') }}</van-button>
        </div>
      </section>

      <!-- 完成 -->
      <section v-else class="setup__body setup__done">
        <span class="setup__done-icon" aria-hidden="true"><van-icon name="success" /></span>
        <p class="setup__done-title">{{ t('wizard.doneTitle') }}</p>
        <ul class="setup__done-list">
          <li v-for="line in doneSummary" :key="line">{{ line }}</li>
        </ul>
        <p class="setup__note">{{ t('wizard.doneNote') }}</p>
        <van-button v-if="pendingAction" type="primary" block class="setup__primary" @click="emit('continue', pendingAction)">
          {{ t('wizard.continueAction', { action: pendingAction.label }) }}
        </van-button>
        <van-button v-else type="primary" block class="setup__primary" @click="emit('continue', null)">
          {{ t('wizard.startScheduling') }}
        </van-button>
        <van-button plain block class="setup__later" @click="close">{{ pendingAction ? t('wizard.later') : t('wizard.done') }}</van-button>
      </section>
    </div>
  </van-popup>
  <van-popup
    v-model:show="dayEditor.show"
    position="bottom"
    round
    closeable
    safe-area-inset-bottom
    teleport="body"
    class="day-sheet"
  >
    <div class="day-sheet__body">
      <h3>{{ editorTitle }}</h3>
      <p class="day-sheet__label">{{ t('wizard.applyTo') }}</p>
      <div class="day-sheet__days" role="group" :aria-label="t('wizard.applyToAria')">
        <button
          v-for="weekday in WEEKDAYS"
          :key="weekday.day"
          type="button"
          class="day-sheet__day"
          :class="{ 'is-selected': dayEditor.days.includes(weekday.day) }"
          :aria-pressed="dayEditor.days.includes(weekday.day)"
          :aria-label="t(`weekdays.${weekday.day}`)"
          @click="toggleEditorDay(weekday.day)"
        >
          {{ t(`weekdaysShort.${weekday.day}`) }}
        </button>
      </div>
      <p class="day-sheet__label">{{ t('wizard.shift') }}</p>
      <div class="day-sheet__shifts">
        <button type="button" class="chip" :class="{ 'is-selected': !dayEditor.templateId }" @click="dayEditor.templateId = null">{{ t('wizard.rest') }}</button>
        <button
          v-for="template in draft.shiftTemplates"
          :key="template.id"
          type="button"
          class="chip"
          :class="{ 'is-selected': dayEditor.templateId === template.id }"
          @click="chooseEditorTemplate(template.id)"
        >
          {{ shiftNameLabel(template.name, template.preset) || t('wizard.unnamed') }}
        </button>
      </div>
      <template v-if="dayEditor.templateId">
        <div class="template__times day-sheet__times">
          <label>
            <small>{{ t('wizard.start') }}</small>
            <input v-model="dayEditor.startTime" type="time" step="300" :aria-label="t('wizard.startTimeAria')" />
          </label>
          <van-icon name="arrow" aria-hidden="true" />
          <label>
            <small>{{ t('wizard.finish') }}{{ dayEditor.endTime && dayEditor.endTime <= dayEditor.startTime ? t('wizard.nextDayParen') : '' }}</small>
            <input v-model="dayEditor.endTime" type="time" step="300" :aria-label="t('wizard.finishTimeAria')" />
          </label>
        </div>
        <p v-if="editorAttribution" class="day-sheet__attribution"><van-icon name="info-o" /> {{ editorAttribution }}</p>
        <button v-if="editorTimesCustom" type="button" class="day-sheet__reset" @click="chooseEditorTemplate(dayEditor.templateId)">
          {{ t('wizard.restoreDefault', { name: shiftNameLabel(editorTemplate?.name, editorTemplate?.preset), start: editorTemplate?.startTime, end: editorTemplate?.endTime }) }}
        </button>
      </template>
      <p class="day-sheet__note">{{ t('wizard.dayEditorNote') }}</p>
      <van-button block type="primary" class="day-sheet__apply" @click="applyDayEditor">
        {{ t('wizard.applyCount', { count: dayEditor.days.length }) }}
      </van-button>
    </div>
  </van-popup>
</template>

<style scoped>
.setup-sheet {
  max-height: 94dvh;
}
.setup {
  display: flex;
  flex-direction: column;
  max-height: 94dvh;
  background: var(--color-background);
}
.setup__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 18px 14px 6px 20px;
}
.setup__eyebrow {
  color: var(--color-primary);
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.08em;
}
.setup__header h2 {
  margin: 2px 0 0;
  color: var(--color-heading);
  font-size: 21px;
  font-weight: 800;
}
.setup__close {
  display: grid;
  place-items: center;
  width: var(--touch-target);
  height: var(--touch-target);
  border: 0;
  border-radius: 50%;
  background: var(--color-surface);
  color: var(--color-muted);
  font-size: 18px;
}
.setup__steps {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
  margin: 6px 20px 4px;
  padding: 0;
  list-style: none;
}
.setup__steps li {
  position: relative;
}
.setup__steps button {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 36px;
  padding: 0;
  border: 0;
  border-bottom: 3px solid var(--color-border);
  background: none;
  color: var(--color-muted);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
}
.setup__steps .is-active button {
  border-color: var(--color-primary);
  color: var(--color-primary);
}
.setup__steps .is-done button {
  border-color: var(--color-income);
  color: var(--color-income);
}
.setup__step-dot {
  display: grid;
  flex: none;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--color-border);
  color: var(--color-muted);
  font-size: 11px;
}
.setup__steps .is-active .setup__step-dot {
  background: var(--color-primary);
  color: #fff;
}
.setup__steps .is-done .setup__step-dot {
  background: var(--color-income);
  color: #fff;
}
.setup__body {
  padding: 12px 20px 24px;
  overflow-y: auto;
}
.setup__lead {
  margin: 4px 0 0;
  color: var(--color-heading);
  font-size: 18px;
  font-weight: 800;
}
.setup__sub {
  margin: 6px 0 14px;
  color: var(--color-muted);
  font-size: 13px;
  line-height: 1.55;
}
.setup__note {
  margin: 8px 2px 0;
  color: var(--color-muted);
  font-size: 12px;
  line-height: 1.5;
}
.setup__title {
  margin: 22px 0 10px;
  color: var(--color-heading);
  font-size: 15px;
  font-weight: 800;
}
.setup__title--first {
  margin-top: 6px;
}
.setup__group {
  margin: 0;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-medium);
}
.setup__unit {
  margin-left: 6px;
  color: var(--color-muted);
  font-size: 12px;
  white-space: nowrap;
}
.setup__provisional {
  margin-top: 12px;
  padding: 12px 14px;
  border-radius: var(--radius-medium);
  background: var(--color-pending-soft);
}
.setup__provisional p {
  margin: 6px 0 0 26px;
  color: var(--color-pending);
  font-size: 12px;
  line-height: 1.5;
}
.setup__actions {
  display: grid;
  grid-template-columns: 1fr 1.6fr;
  gap: 10px;
  margin-top: 22px;
}
.setup__actions :deep(.van-button),
.setup__primary,
.setup__later {
  height: var(--page-button-height);
  border-radius: var(--radius-button);
  font-weight: 700;
}
.setup__primary {
  margin-top: 18px;
}
.setup__later {
  margin-top: 10px;
}
.setup__problem {
  margin: 16px 0 0;
  color: var(--color-pending);
  font-size: 13px;
  font-weight: 700;
  text-align: center;
}

.choice {
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
  min-height: 76px;
  margin-bottom: 10px;
  padding: 14px 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-large);
  background: var(--color-surface);
  color: var(--color-heading);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.choice--primary {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
}
.choice__icon {
  display: grid;
  flex: none;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 14px;
  background: var(--color-surface);
  color: var(--color-primary);
  font-size: 22px;
}
.choice--primary .choice__icon {
  background: var(--color-primary);
  color: #fff;
}
.choice__text {
  display: grid;
  flex: 1;
  gap: 3px;
}
.choice__text strong {
  font-size: 15px;
}
.choice__text small {
  color: var(--color-muted);
  font-size: 12px;
  line-height: 1.45;
}

.pay-summary {
  padding: 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-large);
  background: var(--color-surface);
  box-shadow: var(--shadow-card);
}
.pay-summary__head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.pay-summary__head .van-icon {
  color: var(--color-income);
  font-size: 26px;
}
.pay-summary__head span {
  display: grid;
}
.pay-summary__head strong {
  color: var(--color-heading);
  font-size: 16px;
}
.pay-summary__head small {
  color: var(--color-muted);
  font-size: 12px;
}
.pay-summary__grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin: 14px 0 6px;
}
.pay-summary__grid div {
  padding: 10px;
  border-radius: var(--radius-medium);
  background: var(--color-background);
}
.pay-summary__grid dt {
  color: var(--color-muted);
  font-size: 11px;
}
.pay-summary__grid dd {
  margin: 2px 0 0;
  color: var(--color-heading);
  font-size: 16px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.pay-summary__line {
  display: flex;
  gap: 6px;
  margin: 8px 0 0;
  color: var(--color-income);
  font-size: 12px;
  line-height: 1.5;
}
.pay-summary__line--muted {
  color: var(--color-pending);
}
.setup__secondary {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-top: 12px;
}
.setup__secondary button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: var(--touch-target);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-button);
  background: var(--color-surface);
  color: var(--color-primary);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
}

.presets {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.preset {
  position: relative;
  display: grid;
  gap: 2px;
  min-height: 72px;
  padding: 12px 12px 12px 14px;
  border: 1.5px solid var(--color-border);
  border-radius: var(--radius-medium);
  background: var(--color-surface);
  color: var(--color-heading);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color var(--motion-fast), background var(--motion-fast);
}
.preset strong {
  font-size: 15px;
}
.preset small {
  color: var(--color-muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.preset__mark {
  position: absolute;
  top: 10px;
  right: 10px;
  color: var(--color-border);
  font-size: 18px;
}
.preset.is-selected {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
}
.preset.is-selected .preset__mark {
  color: var(--color-primary);
}
.preset--custom {
  border-style: dashed;
}
.preset--custom .preset__mark {
  color: var(--color-primary);
}

.template {
  margin-bottom: 10px;
  padding: 12px 14px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-medium);
  background: var(--color-surface);
}
.template__row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.template__name {
  flex: 1;
  min-width: 0;
  min-height: 36px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: var(--radius-small);
  background: var(--color-background);
  color: var(--color-heading);
  font: inherit;
  font-size: 15px;
  font-weight: 800;
}
.template__name:focus {
  border-color: var(--color-primary);
  outline: none;
}
.template__remove {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border: 0;
  border-radius: 50%;
  background: none;
  color: var(--color-muted);
  font-size: 18px;
}
.template__times {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: end;
  gap: 8px;
  margin-top: 10px;
}
.template__times > .van-icon {
  margin-bottom: 13px;
  color: var(--color-muted);
}
.template__times label {
  display: grid;
  gap: 4px;
  min-width: 0;
}
.template__times small {
  color: var(--color-muted);
  font-size: 12px;
}
.template__times input {
  width: 100%;
  min-height: 42px;
  box-sizing: border-box;
  min-width: 0;
  padding: 0 6px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-small);
  background: var(--color-surface);
  color: var(--color-heading);
  font: inherit;
  font-size: 15px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.template__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
}
.tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
}
.tag--night {
  background: #eef0fb;
  color: #4b4fa8;
}
.template__hours {
  color: var(--color-muted);
  font-size: 12px;
}
.template__times--cleaning {
  padding-top: 10px;
  border-top: 1px dashed var(--color-border);
}
.template__times--cleaning input {
  font-weight: 600;
}
.template__error {
  margin: 8px 0 0;
  color: var(--color-expense);
  font-size: 12px;
}

.week {
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-medium);
  background: var(--color-surface);
}
.week__quick {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: var(--touch-target);
  margin: 0 0 10px;
  padding: 0 14px;
  border: 1px dashed var(--color-primary);
  border-radius: 999px;
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
}
.week__row {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 56px;
  padding: 8px 12px;
  border: 0;
  background: none;
  font: inherit;
  text-align: left;
  color: var(--color-heading);
  cursor: pointer;
}
.week__shift {
  overflow: hidden;
  font-size: 15px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.week__shift.is-rest {
  color: var(--color-muted);
  font-weight: 500;
}
.week__times {
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.week__times small {
  margin-left: 2px;
  color: var(--color-muted);
  font-size: 11px;
}
.week__edit {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  color: var(--color-primary);
  font-size: 13px;
  font-weight: 700;
}
.week__row + .week__row {
  border-top: 1px solid var(--color-border);
}
.week__day {
  display: grid;
  flex: none;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: var(--color-background);
  color: var(--color-muted);
  font-size: 14px;
  font-weight: 800;
}
.week__day.is-on {
  background: var(--color-primary);
  color: #fff;
}
.week__chips {
  display: flex;
  flex: 1;
  gap: 6px;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}
.chip {
  flex: none;
  min-height: 34px;
  padding: 0 12px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-surface);
  color: var(--color-muted);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
}
.chip.is-selected {
  border-color: var(--color-primary);
  background: var(--color-primary);
  color: #fff;
}
.setup__offday {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 12px;
  padding: 12px 14px;
  border-radius: var(--radius-medium);
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  font-size: 13px;
}
.setup__offday > span {
  color: var(--color-heading);
  font-weight: 700;
}

.segmented {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 4px;
  padding: 4px;
  border-radius: var(--radius-medium);
  background: #e9eef5;
}
.segmented button {
  min-height: 38px;
  border: 0;
  border-radius: 10px;
  background: none;
  color: var(--color-muted);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
}
.segmented .is-selected {
  background: var(--color-surface);
  color: var(--color-primary);
  box-shadow: 0 1px 4px rgba(16, 42, 67, 0.12);
}
.segmented + .setup__note {
  margin-bottom: 12px;
}

.preview {
  margin-top: 18px;
  overflow: hidden;
  border-radius: var(--radius-large);
  background: var(--color-surface);
  box-shadow: var(--shadow-card);
}
.preview__head {
  display: grid;
  gap: 2px;
  padding: 16px;
  background: var(--color-primary);
  color: #fff;
}
.preview__head span {
  font-size: 12px;
  opacity: 0.85;
}
.preview__head strong {
  font-size: 28px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.preview__head small {
  font-size: 12px;
  opacity: 0.85;
}
.preview__days {
  margin: 0;
  padding: 4px 14px;
  list-style: none;
}
.preview__days li {
  display: grid;
  grid-template-columns: 44px 1fr auto;
  align-items: center;
  gap: 10px;
  min-height: 46px;
  font-size: 13px;
}
.preview__days li + li {
  border-top: 1px solid var(--color-border);
}
.preview__days li.is-off {
  color: var(--color-muted);
}
.preview__date {
  display: grid;
  color: var(--color-heading);
  font-weight: 800;
}
.preview__date small {
  color: var(--color-muted);
  font-size: 11px;
  font-weight: 400;
}
.preview__shift {
  display: grid;
}
.preview__shift strong {
  color: var(--color-heading);
}
.preview__shift small {
  color: var(--color-muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.nowrap {
  white-space: nowrap;
}
.preview__pay {
  color: var(--color-income);
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.preview__flag {
  display: flex;
  gap: 6px;
  margin: 0;
  padding: 10px 14px;
  background: var(--color-pending-soft);
  color: var(--color-pending);
  font-size: 12px;
  line-height: 1.5;
}
.preview__flag--warn {
  background: #fdecec;
  color: var(--color-expense);
}

.setup__done {
  text-align: center;
}
.setup__done-icon {
  display: inline-grid;
  place-items: center;
  width: 64px;
  height: 64px;
  margin-top: 8px;
  border-radius: 50%;
  background: var(--color-income-soft);
  color: var(--color-income);
  font-size: 34px;
}
.setup__done-title {
  margin: 14px 0 12px;
  color: var(--color-heading);
  font-size: 18px;
  font-weight: 800;
  line-height: 1.45;
}
.setup__done-list {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 12px 14px;
  border-radius: var(--radius-medium);
  background: var(--color-surface);
  color: var(--color-heading);
  font-size: 13px;
  line-height: 1.5;
  list-style: none;
  text-align: left;
}
.day-sheet__body {
  max-height: 85dvh;
  overflow-y: auto;
  padding: 20px var(--page-inset) calc(16px + env(safe-area-inset-bottom, 0px));
}
.day-sheet__body h3 {
  margin: 0 0 12px;
  font-size: 17px;
  color: var(--color-heading);
}
.day-sheet__label {
  margin: 12px 0 6px;
  color: var(--color-muted);
  font-size: 13px;
  font-weight: 700;
}
.day-sheet__days {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 6px;
}
.day-sheet__day {
  min-height: var(--touch-target);
  border: 1px solid var(--color-border);
  border-radius: 12px;
  background: var(--color-surface);
  color: var(--color-muted);
  font: inherit;
  font-weight: 800;
}
.day-sheet__day.is-selected {
  border-color: var(--color-primary);
  background: var(--color-primary);
  color: #fff;
}
.day-sheet__shifts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.day-sheet__times {
  margin-top: 14px;
}
.day-sheet__attribution {
  display: flex;
  gap: 6px;
  margin: 10px 0 0;
  padding: 10px 12px;
  border-radius: var(--radius-medium);
  background: var(--color-primary-soft);
  color: var(--color-heading);
  font-size: 13px;
  line-height: 1.5;
}
.day-sheet__reset {
  margin-top: 8px;
  padding: 6px 0;
  border: 0;
  background: none;
  color: var(--color-primary);
  font: inherit;
  font-size: 13px;
  text-decoration: underline;
}
.day-sheet__note {
  margin: 12px 0 0;
  color: var(--color-muted);
  font-size: 12px;
}
.day-sheet__apply {
  margin-top: 14px;
  height: var(--page-button-height);
}
</style>
