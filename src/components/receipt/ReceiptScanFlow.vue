<script setup>
// 收據掃描全頁流程：（拍照／選照片）→ 安全驗證 → 預覽（旋轉、重拍）→ 裝置端辨識 → 確認並修改結果。
// 照片與辨識文字只存在這個元件的記憶體，關閉時立即釋放；不上傳、不寫 log、不放進快取。
// 這裡只把使用者確認過的欄位交給呼叫端，實際記帳仍由記帳表單的「儲存」完成。
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatLocalDate } from '../../domain/date.js'
import { formatCentsInput } from '../../domain/money.js'
import { parseReceipt } from '../../domain/receiptParser.js'
import { detectReceiptPaymentMethod, validateReceiptForm } from '../../domain/receiptEntry.js'
import {
  classifyImageError,
  decodeReceiptImage,
  prepareReceiptImage,
} from '../../services/receipt/imagePrep.js'
import {
  decodedMatchesHeader,
  ImageValidationError,
  validateReceiptImage,
} from '../../services/receipt/imageValidation.js'
import {
  createReceiptOcr,
  OcrCancelledError,
  OcrTimeoutError,
} from '../../services/receipt/ocrClient.js'

const props = defineProps({
  show: { type: Boolean, default: false },
  /** 從記帳表單直接拍照／選擇的檔案；沒有時從選擇畫面開始 */
  file: { type: Object, default: null },
})
const emit = defineEmits(['update:show', 'confirm'])
const { t } = useI18n()

/** @type {import('vue').Ref<'capture' | 'preparing' | 'preview' | 'recognizing' | 'confirm' | 'error'>} */
const step = ref('capture')
const errorCode = ref('')
const errorStage = ref('')
const previewUrl = ref('')
const rotation = ref(0)
const progress = ref({ phase: 'LOADING', percent: 0 })
/** @type {import('vue').Ref<{ lines: Array<{ text: string, confidence: number }>, confidence: number, truncated: boolean } | null>} */
const result = ref(null)
const parsed = ref(/** @type {ReturnType<typeof parseReceipt> | null} */ (null))
const form = ref({ merchant: '', date: '', time: '', amount: '', currency: 'AUD' })
const submitted = ref(false)
const elapsedMs = ref(0)
const cameraInput = ref(null)
const galleryInput = ref(null)

/** @type {{ source: CanvasImageSource, width: number, height: number, release: () => void } | null} */
let decoded = null
/** @type {Blob | null} */
let prepared = null
let ocr = null
let runId = 0

const title = computed(() =>
  step.value === 'confirm' ? t('receipt.confirmTitle') : t('receipt.scanTitle'),
)
const today = () => formatLocalDate(new Date())
const validation = computed(() => validateReceiptForm(form.value, { today: today() }))
const fieldError = (/** @type {string} */ field) => {
  const code = validation.value.errors[field]
  return submitted.value && code ? t(`receipt.fieldErrors.${code}`) : ''
}
const lowConfidenceCount = computed(
  () => result.value?.lines.filter((line) => line.confidence < 60).length ?? 0,
)
/** 解析不出來、要使用者自己填的欄位 */
const missingFields = computed(() => {
  if (!parsed.value) return []
  return [
    !parsed.value.merchant && 'merchant',
    !parsed.value.date && 'date',
    parsed.value.totalCents === null && 'amount',
  ].filter(Boolean)
})

function releaseImage() {
  decoded?.release()
  decoded = null
  prepared = null
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
  previewUrl.value = ''
}

function reset() {
  runId += 1
  releaseImage()
  result.value = null
  parsed.value = null
  submitted.value = false
  rotation.value = 0
  errorCode.value = ''
  step.value = 'capture'
}

function close() {
  emit('update:show', false)
}

watch(
  () => props.show,
  (open) => {
    if (open) {
      if (props.file) processFile(/** @type {File} */ (props.file))
      return
    }
    // 關閉時停止辨識並釋放所有記憶體（照片、辨識文字、Worker）
    reset()
    ocr?.dispose()
    ocr = null
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  runId += 1
  releaseImage()
  result.value = null
  ocr?.dispose()
})

function pick(kind) {
  const input = kind === 'camera' ? cameraInput.value : galleryInput.value
  if (!input) return
  input.value = ''
  input.click()
}

function showError(code, stage) {
  errorCode.value = code
  errorStage.value = stage
  step.value = 'error'
}

/** 解碼／前處理階段的錯誤：通過檔頭驗證卻解不開，就是損毀或偽造的圖片 */
function imageErrorCode(error) {
  if (error instanceof ImageValidationError) return error.code
  return classifyImageError(error) === 'MEMORY' ? 'MEMORY' : 'INVALID_IMAGE'
}

async function renderPreview() {
  if (!decoded) return
  const id = ++runId
  step.value = 'preparing'
  try {
    const output = await prepareReceiptImage(decoded, { rotation: rotation.value })
    if (id !== runId) return
    prepared = output.blob
    if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
    previewUrl.value = URL.createObjectURL(output.blob)
    step.value = 'preview'
  } catch (error) {
    if (id === runId) showError(imageErrorCode(error), 'image')
  }
}

/** @param {File} file */
async function processFile(file) {
  const id = ++runId
  releaseImage()
  result.value = null
  parsed.value = null
  rotation.value = 0
  step.value = 'preparing'
  try {
    // 1. 檔案大小、真實格式（magic bytes）、MIME 是否一致、檔頭尺寸：解碼前就擋下 Image Bomb
    const header = await validateReceiptImage(file)
    if (id !== runId) return
    // 2. 解碼（套用 EXIF 方向），再確認實際尺寸與檔頭相符
    const image = await decodeReceiptImage(file)
    if (id !== runId) {
      image.release()
      return
    }
    decoded = image
    if (!decodedMatchesHeader(header, image)) throw new ImageValidationError('INVALID_IMAGE')
  } catch (error) {
    if (id === runId) {
      releaseImage()
      showError(imageErrorCode(error), 'image')
    }
    return
  }
  await renderPreview()
}

async function onFileChange(event) {
  const input = /** @type {HTMLInputElement} */ (event.target)
  const file = input.files?.[0]
  input.value = ''
  if (!file) return // 使用者取消：留在原畫面
  await processFile(file)
}

function rotate() {
  rotation.value = (rotation.value + 90) % 360
  renderPreview()
}

function fillForm() {
  const value = parsed.value
  form.value = {
    merchant: value?.merchant || '',
    date: value?.date || '',
    time: value?.time || '',
    amount: value?.totalCents ? formatCentsInput(value.totalCents) : '',
    currency: value?.currency || 'AUD',
  }
  submitted.value = false
}

async function recognize() {
  // 同一時間只允許一個辨識工作；辨識中按鈕已隱藏，這裡再擋一次連點
  if (!prepared || step.value === 'recognizing') return
  const id = ++runId
  progress.value = { phase: 'LOADING', percent: 0 }
  step.value = 'recognizing'
  ocr ??= createReceiptOcr()
  const started = performance.now()
  try {
    const output = await ocr.recognize(prepared, {
      onProgress: (value) => {
        if (id === runId) progress.value = value
      },
    })
    if (id !== runId) return
    elapsedMs.value = Math.round(performance.now() - started)
    result.value = output
    parsed.value = parseReceipt(output.lines.map((line) => line.text))
    const nothingFound =
      !output.lines.length ||
      (!parsed.value.merchant && !parsed.value.date && parsed.value.totalCents === null)
    if (nothingFound) {
      showError('RECEIPT_NOT_RECOGNIZED', 'parse')
      return
    }
    fillForm()
    step.value = 'confirm'
  } catch (error) {
    if (id !== runId || error instanceof OcrCancelledError) return
    if (error instanceof OcrTimeoutError) showError('OCR_TIMEOUT', 'ocr')
    else showError(navigator.onLine === false ? 'OFFLINE' : 'OCR_FAILED', 'ocr')
  }
}

async function cancelRecognition() {
  runId += 1
  await ocr?.cancel()
  step.value = prepared ? 'preview' : 'capture'
}

function retry() {
  // 不自動重試：一律由使用者按按鈕
  if (errorStage.value === 'ocr' && prepared) recognize()
  else reset()
}

/** 辨識不到時仍可用已辨識的部分（或空白）自己填 */
function fillManually() {
  fillForm()
  step.value = 'confirm'
}

function useSuggestion() {
  if (parsed.value?.merchantSuggestion) form.value.merchant = parsed.value.merchantSuggestion
}

function confirm() {
  submitted.value = true
  const { errors, amountCents } = validation.value
  if (Object.keys(errors).length || amountCents === null) return
  emit('confirm', {
    merchant: form.value.merchant.trim(),
    date: form.value.date,
    time: form.value.time,
    amountCents,
    currency: 'AUD',
    paymentMethod: detectReceiptPaymentMethod(result.value?.lines.map((line) => line.text) || []),
  })
  close()
}
</script>

<template>
  <van-popup
    :show="show"
    position="right"
    teleport="body"
    safe-area-inset-bottom
    class="receipt-sheet full-page-popup"
    @update:show="emit('update:show', $event)"
  >
    <div class="receipt">
      <header class="receipt__header full-page__header">
        <h2>{{ title }}</h2>
        <button type="button" class="full-page__back" :aria-label="t('common.back')" @click="close">
          <van-icon name="arrow-left" />
        </button>
      </header>

      <input
        ref="cameraInput"
        class="receipt__file"
        type="file"
        accept="image/*"
        capture="environment"
        tabindex="-1"
        aria-hidden="true"
        @change="onFileChange"
      />
      <input
        ref="galleryInput"
        class="receipt__file"
        type="file"
        accept="image/*"
        tabindex="-1"
        aria-hidden="true"
        @change="onFileChange"
      />

      <section v-if="step === 'capture'" class="receipt__body">
        <p class="receipt__lead">{{ t('receipt.lead') }}</p>
        <ul class="receipt__tips">
          <li>{{ t('receipt.tipFlat') }}</li>
          <li>{{ t('receipt.tipLight') }}</li>
          <li>{{ t('receipt.tipClear') }}</li>
          <li>{{ t('receipt.tipPrivacy') }}</li>
        </ul>
        <van-button type="primary" block round icon="photograph" @click="pick('camera')">
          {{ t('receipt.takePhoto') }}
        </van-button>
        <van-button block round plain icon="photo-o" @click="pick('gallery')">
          {{ t('receipt.chooseFromGallery') }}
        </van-button>
        <p class="receipt__hint">{{ t('receipt.cameraHint') }}</p>
        <button type="button" class="receipt__link" @click="close">
          {{ t('receipt.manualEntry') }}
        </button>
      </section>

      <section v-else-if="step === 'preparing'" class="receipt__body receipt__center">
        <van-loading size="28px" vertical>{{ t('receipt.preparing') }}</van-loading>
      </section>

      <section v-else-if="step === 'preview'" class="receipt__body">
        <div class="receipt__preview">
          <img :src="previewUrl" :alt="t('receipt.previewAlt')" />
        </div>
        <p class="receipt__hint">{{ t('receipt.tipPrivacy') }}</p>
        <div class="receipt__row">
          <van-button round plain icon="replay" @click="rotate">{{
            t('receipt.rotate')
          }}</van-button>
          <van-button round plain icon="photograph" @click="pick('camera')">
            {{ t('receipt.retake') }}
          </van-button>
          <van-button round plain icon="photo-o" @click="pick('gallery')">
            {{ t('receipt.reselect') }}
          </van-button>
        </div>
        <van-button type="primary" block round @click="recognize">
          {{ t('receipt.startRecognition') }}
        </van-button>
      </section>

      <section
        v-else-if="step === 'recognizing'"
        class="receipt__body receipt__center"
        aria-live="polite"
      >
        <van-circle
          :current-rate="progress.percent"
          :rate="100"
          :text="`${progress.percent}%`"
          size="120px"
          layer-color="var(--color-border)"
          color="var(--color-primary)"
        />
        <p class="receipt__status">
          {{ progress.phase === 'LOADING' ? t('receipt.loadingModel') : t('receipt.recognizing') }}
        </p>
        <p v-if="progress.phase === 'LOADING'" class="receipt__hint">
          {{ t('receipt.firstTimeDownload') }}
        </p>
        <van-button round plain @click="cancelRecognition">{{ t('common.cancel') }}</van-button>
      </section>

      <form
        v-else-if="step === 'confirm'"
        class="receipt__body"
        novalidate
        @submit.prevent="confirm"
      >
        <p class="receipt__meta">
          {{
            t('receipt.resultMeta', {
              seconds: (elapsedMs / 1000).toFixed(1),
              confidence: result?.confidence ?? 0,
            })
          }}
        </p>
        <p v-if="missingFields.length" class="receipt__warning">
          {{ t('receipt.missingFields') }}
        </p>
        <p v-else-if="parsed?.warnings.length" class="receipt__warning">
          {{ t('receipt.checkFields') }}
        </p>
        <van-cell-group inset class="receipt__form">
          <van-field
            v-model="form.amount"
            :label="t('receipt.fields.amount')"
            type="number"
            inputmode="decimal"
            required
            :class="{ 'is-missing': !parsed?.totalCents }"
            :error-message="fieldError('amount')"
            :placeholder="t('receipt.fields.amountPlaceholder')"
          />
          <van-field
            v-model="form.merchant"
            :label="t('receipt.fields.merchant')"
            maxlength="120"
            clearable
            :class="{ 'is-missing': !parsed?.merchant }"
            :error-message="fieldError('merchant')"
            :placeholder="t('common.optional')"
          />
          <van-field
            v-model="form.date"
            :label="t('receipt.fields.date')"
            type="date"
            required
            :max="today()"
            :class="{ 'is-missing': !parsed?.date }"
            :error-message="fieldError('date')"
          />
          <van-field
            v-model="form.time"
            :label="t('receipt.fields.time')"
            type="time"
            :error-message="fieldError('time')"
          />
          <van-field
            v-model="form.currency"
            :label="t('receipt.fields.currency')"
            maxlength="3"
            :error-message="fieldError('currency')"
          />
        </van-cell-group>
        <button
          v-if="!form.merchant && parsed?.merchantSuggestion"
          type="button"
          class="receipt__suggestion"
          @click="useSuggestion"
        >
          {{ t('receipt.useMerchantSuggestion', { merchant: parsed.merchantSuggestion }) }}
        </button>
        <p class="receipt__hint">{{ t('receipt.timeNotSaved') }}</p>

        <details class="receipt__raw">
          <summary>
            {{ t('receipt.rawText', { lines: result?.lines.length ?? 0 }) }}
            <span v-if="lowConfidenceCount">{{
              t('receipt.lowConfidenceLines', { count: lowConfidenceCount })
            }}</span>
          </summary>
          <p v-if="result?.truncated" class="receipt__hint">{{ t('receipt.truncated') }}</p>
          <!-- 辨識文字一律用文字插值顯示，不用 v-html -->
          <ol class="receipt__lines">
            <li
              v-for="(line, index) in result?.lines || []"
              :key="index"
              :class="{
                'is-low': line.confidence < 60,
                'is-evidence': index === parsed?.evidence.total,
              }"
            >
              <span lang="en">{{ line.text }}</span>
              <small>{{ line.confidence }}%</small>
            </li>
          </ol>
        </details>

        <van-button type="primary" block round native-type="submit">
          {{ t('receipt.useResult') }}
        </van-button>
        <div class="receipt__row">
          <van-button round plain @click="reset">{{ t('receipt.scanAnother') }}</van-button>
          <van-button round plain @click="close">{{ t('common.cancel') }}</van-button>
        </div>
      </form>

      <section v-else-if="step === 'error'" class="receipt__body receipt__center" role="alert">
        <van-icon name="warning-o" size="40" color="var(--color-pending)" />
        <p class="receipt__status">{{ t(`receipt.errors.${errorCode}`) }}</p>
        <van-button v-if="errorStage === 'ocr'" type="primary" round @click="retry">
          {{ t('receipt.retry') }}
        </van-button>
        <template v-else>
          <van-button type="primary" round icon="photograph" @click="pick('camera')">
            {{ t('receipt.retake') }}
          </van-button>
          <van-button round plain icon="photo-o" @click="pick('gallery')">
            {{ t('receipt.reselect') }}
          </van-button>
        </template>
        <button
          v-if="errorStage === 'parse'"
          type="button"
          class="receipt__link"
          @click="fillManually"
        >
          {{ t('receipt.fillManually') }}
        </button>
        <button type="button" class="receipt__link" @click="close">
          {{ t('receipt.manualEntry') }}
        </button>
      </section>
    </div>
  </van-popup>
</template>

<style scoped>
.receipt {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow-y: auto;
}
.receipt__header {
  padding: 12px var(--page-inset);
}
.receipt__header h2 {
  margin: 0;
  font-size: var(--font-heading);
}
.receipt__file {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}
.receipt__body {
  display: flex;
  flex-direction: column;
  gap: var(--space-row);
  padding: 0 var(--page-inset) var(--space-3);
}
.receipt__center {
  flex: 1;
  align-items: center;
  justify-content: center;
  text-align: center;
}
.receipt__lead {
  margin: 0;
  font-size: var(--font-body);
  color: var(--color-heading);
}
.receipt__tips {
  margin: 0 0 var(--space-1);
  padding-left: 20px;
  color: var(--color-muted);
  font-size: var(--font-caption);
  line-height: 1.6;
}
.receipt__link {
  align-self: center;
  padding: var(--space-1);
  background: none;
  border: 0;
  color: var(--color-primary);
  font-size: var(--font-body);
}
.receipt__preview {
  display: flex;
  justify-content: center;
  max-height: 60vh;
  overflow: auto;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-medium);
}
.receipt__preview img {
  max-width: 100%;
  height: auto;
  object-fit: contain;
}
.receipt__row {
  display: flex;
  gap: var(--space-1);
}
.receipt__row > * {
  flex: 1;
}
.receipt__status {
  margin: var(--space-1) 0 0;
  font-size: var(--font-body);
  color: var(--color-heading);
}
.receipt__hint,
.receipt__meta {
  margin: 0;
  color: var(--color-muted);
  font-size: var(--font-caption);
}
.receipt__warning {
  margin: 0;
  padding: var(--space-1) var(--space-row);
  border-radius: var(--radius-small);
  background: var(--color-pending-soft);
  color: var(--color-pending);
  font-size: var(--font-caption);
}
.receipt__lines {
  margin: 0;
  padding: var(--space-1) 0;
  list-style: none;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-medium);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
}
.receipt__lines li {
  display: flex;
  justify-content: space-between;
  gap: var(--space-1);
  padding: 2px var(--space-row);
}
.receipt__lines li span {
  white-space: pre-wrap;
  word-break: break-word;
}
.receipt__lines li small {
  flex: none;
  color: var(--color-muted);
}
.receipt__lines li.is-low {
  background: var(--color-pending-soft);
}
.receipt__lines li.is-evidence {
  font-weight: 600;
}
.receipt__form {
  margin: 0;
}
.receipt__form :deep(.is-missing .van-field__label) {
  color: var(--color-pending);
}
.receipt__suggestion {
  align-self: flex-start;
  padding: 4px var(--space-row);
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-small);
  background: none;
  color: var(--color-primary);
  font-size: var(--font-caption);
}
.receipt__raw summary {
  cursor: pointer;
  color: var(--color-muted);
  font-size: var(--font-caption);
}
.receipt__raw summary span {
  margin-left: var(--space-1);
  color: var(--color-pending);
}
.receipt__raw .receipt__lines {
  margin-top: var(--space-1);
}
</style>
