import { bind, component, cx, each, onBeforeUnmount, prevent } from '../../lib/component.js'
import { computed, ref, watch } from '../../lib/state.js'
import { Button, CellGroup, Circle, Field, Icon, Loading, Popup } from '../../ui/index.js'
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
import { t } from '../../i18n/index.js'
import './ReceiptScanFlow.scoped.css'

export const ReceiptScanFlow = component(
  (props, { emit }) => {
    // 收據掃描全頁流程：（拍照／選照片）→ 安全驗證 → 預覽（旋轉、重拍）→ 裝置端辨識 → 確認並修改結果。
    // 照片與辨識文字只存在這個元件的記憶體，關閉時立即釋放；不上傳、不寫 log、不放進快取。
    // 這裡只把使用者確認過的欄位交給呼叫端，實際記帳仍由記帳表單的「儲存」完成。

    /** @type {import('../../lib/state.js').Ref<'capture' | 'preparing' | 'preview' | 'recognizing' | 'confirm' | 'error'>} */
    const step = ref('capture')
    const errorCode = ref('')
    const errorStage = ref('')
    const previewUrl = ref('')
    const rotation = ref(0)
    const progress = ref({ phase: 'LOADING', percent: 0 })
    /** @type {import('../../lib/state.js').Ref<{ lines: Array<{ text: string, confidence: number }>, confidence: number, truncated: boolean } | null>} */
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
        paymentMethod: detectReceiptPaymentMethod(
          result.value?.lines.map((line) => line.text) || [],
        ),
      })
      close()
    }

    return () => (
      <Popup
        show={props.show}
        position="right"
        teleport="body"
        safeAreaInsetBottom
        onUpdateShow={(event) => emit('update:show', event)}
        className="receipt-sheet full-page-popup"
      >
        <div className="receipt">
          <header className="receipt__header full-page__header">
            <h2>{title.value}</h2>
            <button
              type="button"
              aria-label={t('common.back')}
              onClick={close}
              className="full-page__back"
            >
              <Icon name="arrow-left" />
            </button>
          </header>
          <input
            ref={bind(cameraInput)}
            type="file"
            accept="image/*"
            capture="environment"
            tabIndex={-1}
            aria-hidden="true"
            onChange={onFileChange}
            className="receipt__file"
          />
          <input
            ref={bind(galleryInput)}
            type="file"
            accept="image/*"
            tabIndex={-1}
            aria-hidden="true"
            onChange={onFileChange}
            className="receipt__file"
          />
          {step.value === 'capture' ? (
            <section className="receipt__body">
              <p className="receipt__lead">{t('receipt.lead')}</p>
              <ul className="receipt__tips">
                <li>{t('receipt.tipFlat')}</li>
                <li>{t('receipt.tipLight')}</li>
                <li>{t('receipt.tipClear')}</li>
                <li>{t('receipt.tipPrivacy')}</li>
              </ul>
              <Button type="primary" block round icon="photograph" onClick={() => pick('camera')}>
                {t('receipt.takePhoto')}
              </Button>
              <Button block round plain icon="photo-o" onClick={() => pick('gallery')}>
                {t('receipt.chooseFromGallery')}
              </Button>
              <p className="receipt__hint">{t('receipt.cameraHint')}</p>
              <button type="button" onClick={close} className="receipt__link">
                {t('receipt.manualEntry')}
              </button>
            </section>
          ) : step.value === 'preparing' ? (
            <section className="receipt__body receipt__center">
              <Loading size="28px" vertical>
                {t('receipt.preparing')}
              </Loading>
            </section>
          ) : step.value === 'preview' ? (
            <section className="receipt__body">
              <div className="receipt__preview">
                <img src={previewUrl.value} alt={t('receipt.previewAlt')} />
              </div>
              <p className="receipt__hint">{t('receipt.tipPrivacy')}</p>
              <div className="receipt__row">
                <Button round plain icon="replay" onClick={rotate}>
                  {t('receipt.rotate')}
                </Button>
                <Button round plain icon="photograph" onClick={() => pick('camera')}>
                  {t('receipt.retake')}
                </Button>
                <Button round plain icon="photo-o" onClick={() => pick('gallery')}>
                  {t('receipt.reselect')}
                </Button>
              </div>
              <Button type="primary" block round onClick={recognize}>
                {t('receipt.startRecognition')}
              </Button>
            </section>
          ) : step.value === 'recognizing' ? (
            <section aria-live="polite" className="receipt__body receipt__center">
              <Circle
                currentRate={progress.value.percent}
                rate={100}
                text={`${progress.value.percent}%`}
                size="120px"
                layerColor="var(--color-border)"
                color="var(--color-primary)"
              />
              <p className="receipt__status">
                {progress.value.phase === 'LOADING'
                  ? t('receipt.loadingModel')
                  : t('receipt.recognizing')}
              </p>
              {progress.value.phase === 'LOADING' && (
                <p className="receipt__hint">{t('receipt.firstTimeDownload')}</p>
              )}
              <Button round plain onClick={cancelRecognition}>
                {t('common.cancel')}
              </Button>
            </section>
          ) : step.value === 'confirm' ? (
            <form noValidate onSubmit={prevent(confirm)} className="receipt__body">
              <p className="receipt__meta">
                {t('receipt.resultMeta', {
                  seconds: (elapsedMs.value / 1000).toFixed(1),
                  confidence: result.value?.confidence ?? 0,
                })}
              </p>
              {missingFields.value.length ? (
                <p className="receipt__warning">{t('receipt.missingFields')}</p>
              ) : parsed.value?.warnings.length ? (
                <p className="receipt__warning">{t('receipt.checkFields')}</p>
              ) : null}
              <CellGroup inset className="receipt__form">
                <Field
                  modelValue={form.value.amount}
                  onUpdateModelValue={(value) => {
                    form.value.amount = value
                  }}
                  label={t('receipt.fields.amount')}
                  type="number"
                  inputmode="decimal"
                  required
                  errorMessage={fieldError('amount')}
                  placeholder={t('receipt.fields.amountPlaceholder')}
                  className={cx({ 'is-missing': !parsed.value?.totalCents })}
                />
                <Field
                  modelValue={form.value.merchant}
                  onUpdateModelValue={(value) => {
                    form.value.merchant = value
                  }}
                  label={t('receipt.fields.merchant')}
                  maxlength="120"
                  clearable
                  errorMessage={fieldError('merchant')}
                  placeholder={t('common.optional')}
                  className={cx({ 'is-missing': !parsed.value?.merchant })}
                />
                <Field
                  modelValue={form.value.date}
                  onUpdateModelValue={(value) => {
                    form.value.date = value
                  }}
                  label={t('receipt.fields.date')}
                  type="date"
                  required
                  max={today()}
                  errorMessage={fieldError('date')}
                  className={cx({ 'is-missing': !parsed.value?.date })}
                />
                <Field
                  modelValue={form.value.time}
                  onUpdateModelValue={(value) => {
                    form.value.time = value
                  }}
                  label={t('receipt.fields.time')}
                  type="time"
                  errorMessage={fieldError('time')}
                />
                <Field
                  modelValue={form.value.currency}
                  onUpdateModelValue={(value) => {
                    form.value.currency = value
                  }}
                  label={t('receipt.fields.currency')}
                  maxlength="3"
                  errorMessage={fieldError('currency')}
                />
              </CellGroup>
              {Boolean(!form.value.merchant && parsed.value?.merchantSuggestion) && (
                <button type="button" onClick={useSuggestion} className="receipt__suggestion">
                  {t('receipt.useMerchantSuggestion', {
                    merchant: parsed.value.merchantSuggestion,
                  })}
                </button>
              )}
              <p className="receipt__hint">{t('receipt.timeNotSaved')}</p>
              <details className="receipt__raw">
                <summary>
                  {t('receipt.rawText', { lines: result.value?.lines.length ?? 0 })}{' '}
                  {Boolean(lowConfidenceCount.value) && (
                    <span>
                      {t('receipt.lowConfidenceLines', { count: lowConfidenceCount.value })}
                    </span>
                  )}
                </summary>
                {Boolean(result.value?.truncated) && (
                  <p className="receipt__hint">{t('receipt.truncated')}</p>
                )}
                {/* 辨識文字一律用文字插值顯示，不用 v-html */}
                <ol className="receipt__lines">
                  {each(result.value?.lines || [], (line, index) => (
                    <li
                      key={index}
                      className={cx({
                        'is-low': line.confidence < 60,
                        'is-evidence': index === parsed.value?.evidence.total,
                      })}
                    >
                      <span lang="en">{line.text}</span>
                      <small>{line.confidence}%</small>
                    </li>
                  ))}
                </ol>
              </details>
              <Button type="primary" block round nativeType="submit">
                {t('receipt.useResult')}
              </Button>
              <div className="receipt__row">
                <Button round plain onClick={reset}>
                  {t('receipt.scanAnother')}
                </Button>
                <Button round plain onClick={close}>
                  {t('common.cancel')}
                </Button>
              </div>
            </form>
          ) : step.value === 'error' ? (
            <section role="alert" className="receipt__body receipt__center">
              <Icon name="warning-o" size="40" color="var(--color-pending)" />
              <p className="receipt__status">{t(`receipt.errors.${errorCode.value}`)}</p>
              {errorStage.value === 'ocr' ? (
                <Button type="primary" round onClick={retry}>
                  {t('receipt.retry')}
                </Button>
              ) : (
                <>
                  <Button type="primary" round icon="photograph" onClick={() => pick('camera')}>
                    {t('receipt.retake')}
                  </Button>
                  <Button round plain icon="photo-o" onClick={() => pick('gallery')}>
                    {t('receipt.reselect')}
                  </Button>
                </>
              )}
              {errorStage.value === 'parse' && (
                <button type="button" onClick={fillManually} className="receipt__link">
                  {t('receipt.fillManually')}
                </button>
              )}
              <button type="button" onClick={close} className="receipt__link">
                {t('receipt.manualEntry')}
              </button>
            </section>
          ) : null}
        </div>
      </Popup>
    )
  },
  { name: 'ReceiptScanFlow', props: { show: false, file: null } },
)
