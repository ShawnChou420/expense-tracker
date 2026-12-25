import { component, cx, each, prevent } from '../lib/component.js'
import { computed, ref, unref, watch } from '../lib/state.js'
import { Button, CellGroup, Checkbox, Field, Icon, Loading, Popup, Tab, Tabs } from '../ui/index.js'
import { formatAud } from '../domain/money.js'
import { reportEvent } from '../services/authSession.js'
import { PAY_ITEM_LABELS } from '../domain/payslip/classify.js'
import { parsePayslipLines, validatePayslip } from '../domain/payslip/parsePayslip.js'
import { getRateProposals, getRatesToApply } from '../domain/payslip/rates.js'
import {
  MAX_PAYSLIP_BYTES,
  PayslipPasswordError,
  fingerprintFile,
  readPayslipPdf,
} from '../services/payslipPdf.js'
import './PayslipImport.scoped.css'

export const PayslipImport = component(
  (props, { emit }) => {
    // 薪資單匯入：選檔 →（需要時）輸入密碼 → 在裝置上解析 → 使用者確認 → 才套用費率／記錄入帳。
    // PDF 與密碼只存在這個元件的記憶體裡，關閉時清除，不上傳、不寫入 log。

    const step = ref('choose') // choose | password | reading | review | noText | error
    const errorMessage = ref('')
    const password = ref('')
    const passwordError = ref('')
    const activeTab = ref('summary')
    let fileBuffer = null
    let fileHash = null

    const payslip = ref(null)
    const form = ref({})
    const items = ref([])
    const selectedRateKeys = ref([])
    const editedRates = ref({})
    const recordDeposit = ref(true)

    function reset() {
      step.value = 'choose'
      errorMessage.value = ''
      password.value = ''
      passwordError.value = ''
      activeTab.value = 'summary'
      fileBuffer = null
      fileHash = null
      payslip.value = null
      form.value = {}
      items.value = []
      selectedRateKeys.value = []
      editedRates.value = {}
      recordDeposit.value = true
    }
    watch(
      () => props.show,
      (show) => {
        if (!show) reset()
      },
    )

    const close = () => emit('update:show', false)

    async function onPdfSelected(event) {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (!file) return
      if (file.size > MAX_PAYSLIP_BYTES) {
        errorMessage.value = '檔案超過 5MB，請確認是單一薪資單 PDF'
        step.value = 'error'
        reportEvent('PAYSLIP_IMPORT_FAILED', { status: 'FAILURE', errorCode: 'FILE_TOO_LARGE' })
        return
      }
      if (file.type && file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
        errorMessage.value = '請選擇 PDF 檔案'
        step.value = 'error'
        reportEvent('PAYSLIP_IMPORT_FAILED', { status: 'FAILURE', errorCode: 'NOT_PDF' })
        return
      }
      fileBuffer = await file.arrayBuffer()
      fileHash = await fingerprintFile(fileBuffer)
      await readFile()
    }

    async function readFile(withPassword) {
      if (!fileBuffer) return
      step.value = 'reading'
      try {
        const result = await readPayslipPdf(fileBuffer, withPassword)
        password.value = ''
        if (!result.hasText) {
          step.value = 'noText'
          reportEvent('PAYSLIP_IMPORT_FAILED', { status: 'FAILURE', errorCode: 'NO_TEXT' })
          return
        }
        loadParsed(parsePayslipLines(result.lines))
      } catch (error) {
        if (error instanceof PayslipPasswordError) {
          passwordError.value = error.reason === 'WRONG_PASSWORD' ? error.message : ''
          // 只記「密碼錯誤」；第一次要求輸入密碼不算失敗。密碼本身絕不送出
          if (error.reason === 'WRONG_PASSWORD')
            reportEvent('PAYSLIP_IMPORT_FAILED', { status: 'FAILURE', errorCode: 'WRONG_PASSWORD' })
          step.value = 'password'
          return
        }
        errorMessage.value = error.message || '讀取失敗，請再試一次'
        step.value = 'error'
        reportEvent('PAYSLIP_IMPORT_FAILED', { status: 'FAILURE', errorCode: 'READ_FAILED' })
      }
    }

    function submitPassword() {
      if (!password.value) {
        passwordError.value = '請輸入 PDF 開啟密碼'
        return
      }
      readFile(password.value)
    }

    const centsToInput = (cents) =>
      cents === null || cents === undefined ? '' : (cents / 100).toFixed(2)
    const inputToCents = (value) => {
      const number = Number(value)
      return value === '' || !Number.isFinite(number) ? null : Math.round(number * 100)
    }

    function loadParsed(parsed) {
      payslip.value = parsed
      form.value = {
        employer: parsed.employer.name,
        payDate: parsed.payDate || '',
        periodStart: parsed.periodStart || '',
        periodEnd: parsed.periodEnd || '',
        gross: centsToInput(parsed.grossCents),
        tax: centsToInput(parsed.taxCents),
        net: centsToInput(parsed.netCents),
        super: centsToInput(parsed.superCents),
      }
      items.value = parsed.items.map((item) => ({ ...item }))
      const rows = getRateProposals(parsed, props.currentRates, props.rateSources)
      selectedRateKeys.value = rows
        .filter((row) => row.status === 'NEW' || row.status === 'CHANGED')
        .map((row) => row.key)
      recordDeposit.value = props.isMember && !duplicate.value
      step.value = 'review'
    }

    // 使用者修正後的資料（金額、項目分類）即時重新比對
    const reviewed = computed(() => {
      if (!payslip.value) return null
      return {
        ...payslip.value,
        payDate: form.value.payDate || null,
        periodStart: form.value.periodStart || null,
        periodEnd: form.value.periodEnd || null,
        grossCents: inputToCents(form.value.gross),
        taxCents: inputToCents(form.value.tax),
        netCents: inputToCents(form.value.net),
        superCents: inputToCents(form.value.super),
        items: items.value,
      }
    })
    const warnings = computed(() => (reviewed.value ? validatePayslip(reviewed.value) : []))
    const proposals = computed(() =>
      reviewed.value ? getRateProposals(reviewed.value, props.currentRates, props.rateSources) : [],
    )
    const unknownItems = computed(() => items.value.filter((item) => item.type === 'UNKNOWN'))
    const lowConfidenceItems = computed(() =>
      items.value.filter((item) => item.type !== 'UNKNOWN' && item.confidence === 'LOW'),
    )
    const needsReview = computed(
      () =>
        warnings.value.length > 0 ||
        unknownItems.value.length > 0 ||
        lowConfidenceItems.value.length > 0,
    )
    const reviewCount = computed(
      () => warnings.value.length + unknownItems.value.length + lowConfidenceItems.value.length,
    )

    const duplicate = computed(() => {
      const deposits = props.existingDeposits || []
      if (!reviewed.value) return null
      if (fileHash && props.existingPayslips.some((item) => item.fileSha256 === fileHash)) {
        return '這份薪資單之前已經匯入過'
      }
      if (fileHash && deposits.some((deposit) => deposit.sourceRef === `payslip:${fileHash}`)) {
        return '這份薪資單之前已經匯入過'
      }
      const similar = deposits.find(
        (deposit) =>
          deposit.paidAt === reviewed.value.payDate &&
          deposit.amountCents === reviewed.value.netCents,
      )
      return similar
        ? `已有一筆 ${similar.paidAt} 實領 ${formatAud(similar.amountCents)} 的入帳，可能重複`
        : null
    })

    const statusLabels = {
      NEW: '新發現',
      SAME: '與目前相同',
      CHANGED: '與目前不同',
      NOT_OBSERVED: '尚未出現',
    }
    const typeOptions = Object.entries(PAY_ITEM_LABELS)

    function formatRateValue(row, value) {
      if (value === null || value === undefined) return '—'
      if (row.key === 'withholdingTaxRate') return `${Math.round(value * 10000) / 100}%`
      if (row.unit === '／週') return `$${Number(value).toFixed(2)}`
      // 時薪最多顯示 4 位小數，至少 2 位：28.0100 → 28.01、7.0025 → 7.0025
      const [whole, decimals = ''] = Number(value).toFixed(4).split('.')
      return `$${whole}.${decimals.replace(/0+$/, '').padEnd(2, '0')}`
    }
    function proposedValue(row) {
      return editedRates.value[row.key] ?? row.proposed
    }
    function editRate(row, value) {
      const number = Number(value)
      if (value === '' || !Number.isFinite(number) || number < 0) return
      editedRates.value = {
        ...editedRates.value,
        [row.key]: row.key === 'withholdingTaxRate' ? number / 100 : number,
      }
    }
    function toggleRate(key, checked) {
      selectedRateKeys.value = checked
        ? [...new Set([...selectedRateKeys.value, key])]
        : selectedRateKeys.value.filter((item) => item !== key)
    }
    function setItemType(item, type) {
      item.type = type
      item.confidence = 'HIGH'
      item.userConfirmed = true
    }

    // 薪資單本身一定會保存（之後首頁可以看到這一期賺了多少），所以付款日與實領必填
    const missingRequired = computed(() => {
      if (!reviewed.value) return ''
      if (!reviewed.value.payDate) return '請填寫付款日期'
      if (reviewed.value.netCents === null || reviewed.value.netCents < 0) return '請填寫實領金額'
      return ''
    })
    const canConfirm = computed(
      () => Boolean(reviewed.value) && !missingRequired.value && !duplicateFile.value,
    )
    const duplicateFile = computed(() => duplicate.value === '這份薪資單之前已經匯入過')

    function confirmImport() {
      if (!canConfirm.value) return
      const applicable = getRatesToApply(
        proposals.value.map((row) => ({ ...row, proposed: proposedValue(row) })),
      )
      // 勾選的新費率＋和目前相同的費率（薪資單也證實了它們，一併標為已確認）
      const sameKeys = proposals.value.filter((row) => row.status === 'SAME').map((row) => row.key)
      const rates = Object.fromEntries(
        Object.entries(applicable).filter(
          ([key]) => selectedRateKeys.value.includes(key) || sameKeys.includes(key),
        ),
      )
      const data = reviewed.value
      const payslipRecord = {
        employerName: form.value.employer || null,
        employerAbn: data.employer?.abn || null,
        fileSha256: fileHash,
        payDate: data.payDate,
        periodStart: data.periodStart,
        periodEnd: data.periodEnd,
        grossCents: data.grossCents,
        taxCents: data.taxCents,
        netCents: data.netCents,
        superCents: data.superCents,
        ytd: {
          grossCents: data.ytd?.grossCents ?? null,
          taxCents: data.ytd?.taxCents ?? null,
          superCents: data.ytd?.superCents ?? null,
        },
        items: items.value.map((item) => ({
          rawName: item.rawName,
          type: item.type,
          calcMethod: item.calcMethod ?? null,
          hours: item.hours ?? null,
          rate: item.rate ?? null,
          amountCents: item.amountCents ?? null,
        })),
      }
      emit('apply', {
        rates,
        payslip: payslipRecord,
        recordDeposit: props.isMember && recordDeposit.value,
      })
    }

    return () => (
      <Popup
        show={props.show}
        position="right"
        safeAreaInsetBottom
        onUpdateShow={(event) => emit('update:show', event)}
        className="payslip-sheet full-page-popup"
      >
        <div className="payslip">
          <header className="payslip__header full-page__header">
            <h2>{step.value === 'review' ? '確認薪資單內容' : '匯入薪資單'}</h2>
            <button
              type="button"
              aria-label="返回"
              onClick={close}
              className="payslip__close full-page__back"
            >
              <Icon name="arrow-left" />
            </button>
          </header>
          {/* 選擇檔案 */}
          {step.value === 'choose' ? (
            <section className="payslip__body">
              <p className="payslip__lead">
                {props.firstTime ? '讓第一張薪資單，幫你開始記帳。' : '更新費率與收入紀錄。'}
              </p>
              <p className="payslip__sub">自動讀出時薪、加給和扣稅，確認後才保存。</p>
              <div className="payslip__options">
                <label className="payslip__option payslip__option--primary">
                  <input type="file" accept="application/pdf,.pdf" onChange={onPdfSelected} />
                  <Icon name="description-o" aria-hidden="true" />
                  <span>
                    <strong>上傳 PDF</strong>
                    <small>支援有密碼的 PDF</small>
                  </span>
                </label>
                <button type="button" onClick={() => emit('manual')} className="payslip__option">
                  <Icon name="edit" aria-hidden="true" />
                  <span>
                    <strong>手動設定</strong>
                    <small>自己輸入時薪與加給</small>
                  </span>
                </button>
              </div>
              <p className="payslip__privacy">
                <Icon name="shield-o" aria-hidden="true" /> PDF
                與密碼只在你的手機上讀取，不會上傳到伺服器，也不會被保存。
              </p>
            </section>
          ) : step.value === 'password' ? (
            <section className="payslip__body">
              <p className="payslip__lead">這份 PDF 有密碼保護</p>
              <p className="payslip__sub">輸入 PDF 的開啟密碼（不會被保存）。</p>
              <form onSubmit={prevent(submitPassword)}>
                <Field
                  modelValue={password.value}
                  onUpdateModelValue={(value) => {
                    password.value = value
                  }}
                  type="password"
                  label="PDF 密碼"
                  placeholder="輸入密碼"
                  autocomplete="off"
                  errorMessage={passwordError.value}
                  autoFocus
                />
                <div className="payslip__actions">
                  <Button plain block onClick={reset}>
                    換一個檔案
                  </Button>
                  <Button type="primary" block nativeType="submit">
                    解鎖並讀取
                  </Button>
                </div>
              </form>
            </section>
          ) : step.value === 'reading' ? (
            <section className="payslip__body payslip__center">
              <Loading size="32px" vertical>
                正在手機上讀取薪資單…
              </Loading>
            </section>
          ) : step.value === 'noText' || step.value === 'error' ? (
            <section className="payslip__body">
              <p className="payslip__lead">
                {step.value === 'noText' ? '無法讀出文字' : '讀取失敗'}
              </p>
              <p className="payslip__sub">
                {step.value === 'noText'
                  ? '這份 PDF 是掃描檔，目前讀不到內容，請先手動設定費率。'
                  : errorMessage.value}
              </p>
              <div className="payslip__actions">
                <Button plain block onClick={reset}>
                  換一個檔案
                </Button>
                <Button type="primary" block onClick={() => emit('manual')}>
                  手動設定
                </Button>
              </div>
            </section>
          ) : step.value === 'review' && reviewed.value ? (
            <section className="payslip__review">
              {Boolean(duplicate.value) && (
                <p className="payslip__duplicate">
                  <Icon name="warning-o" aria-hidden="true" />
                  {duplicate.value}
                </p>
              )}
              <Tabs
                active={activeTab.value}
                onUpdateActive={(value) => {
                  activeTab.value = value
                }}
                shrink
              >
                <Tab name="summary" title="薪資摘要">
                  <div className="payslip__hero">
                    <span>本次實領 Net Pay</span>
                    <strong>
                      {reviewed.value.netCents === null ? '—' : formatAud(reviewed.value.netCents)}
                    </strong>
                    <small>
                      {form.value.employer || '雇主未辨識'} · 付款日{' '}
                      {form.value.payDate || '未辨識'}
                    </small>
                    <div className="payslip__hero-items">
                      <span>
                        <small>稅前 Gross</small>
                        <b>
                          {reviewed.value.grossCents === null
                            ? '—'
                            : formatAud(reviewed.value.grossCents)}
                        </b>
                      </span>
                      <span>
                        <small>扣稅 PAYG</small>
                        <b>
                          {reviewed.value.taxCents === null
                            ? '—'
                            : formatAud(reviewed.value.taxCents)}
                        </b>
                      </span>
                    </div>
                  </div>
                  <CellGroup inset className="payslip__fields">
                    <Field
                      modelValue={form.value.payDate}
                      onUpdateModelValue={(value) => {
                        form.value.payDate = value
                      }}
                      label="付款日期"
                      type="date"
                    />
                    <Field
                      modelValue={form.value.periodStart}
                      onUpdateModelValue={(value) => {
                        form.value.periodStart = value
                      }}
                      label="薪資期間起"
                      type="date"
                    />
                    <Field
                      modelValue={form.value.periodEnd}
                      onUpdateModelValue={(value) => {
                        form.value.periodEnd = value
                      }}
                      label="薪資期間迄"
                      type="date"
                    />
                    <Field
                      modelValue={form.value.gross}
                      onUpdateModelValue={(value) => {
                        form.value.gross = value
                      }}
                      label="稅前 Gross"
                      type="number"
                      inputAlign="right"
                    />
                    <Field
                      modelValue={form.value.tax}
                      onUpdateModelValue={(value) => {
                        form.value.tax = value
                      }}
                      label="扣稅 PAYG"
                      type="number"
                      inputAlign="right"
                    />
                    <Field
                      modelValue={form.value.net}
                      onUpdateModelValue={(value) => {
                        form.value.net = value
                      }}
                      label="實領 Net"
                      type="number"
                      inputAlign="right"
                    />
                    <Field
                      modelValue={form.value.super}
                      onUpdateModelValue={(value) => {
                        form.value.super = value
                      }}
                      label="Super"
                      type="number"
                      inputAlign="right"
                    />
                  </CellGroup>
                  {Boolean(reviewed.value.ytd && reviewed.value.ytd.grossCents !== null) && (
                    <div className="payslip__ytd">
                      <h3>財年累計（雇主 YTD）</h3>
                      <p>
                        稅前 <b>{formatAud(reviewed.value.ytd.grossCents)}</b>
                        {reviewed.value.ytd.taxCents !== null && (
                          <>
                            · 扣稅 <b>{formatAud(reviewed.value.ytd.taxCents)}</b>
                          </>
                        )}
                        {reviewed.value.ytd.superCents !== null && (
                          <>
                            · Super <b>{formatAud(reviewed.value.ytd.superCents)}</b>
                          </>
                        )}
                      </p>
                      <small>用來更新年度稅務進度。Super 不計入實領。</small>
                    </div>
                  )}
                </Tab>
                <Tab name="rates" title="工作費率">
                  <p className="payslip__hint">勾選的費率會用於之後的試算，已存的班表不受影響。</p>
                  <ul className="rate-list">
                    {each(proposals.value, (row) => (
                      <li key={row.key} className={cx('rate-row', `rate-row--${row.status}`)}>
                        <div className="rate-row__top">
                          {row.status !== 'NOT_OBSERVED' && (
                            <Checkbox
                              modelValue={selectedRateKeys.value.includes(row.key)}
                              shape="square"
                              iconSize="18px"
                              onUpdateModelValue={(event) => toggleRate(row.key, event)}
                            />
                          )}
                          <span className="rate-row__name">
                            <strong>{row.label}</strong>
                            <small>{row.sourceName || '這張薪資單沒有這個項目'}</small>
                          </span>
                          <em className="rate-row__status">{statusLabels[row.status]}</em>
                        </div>
                        <div className="rate-row__values">
                          <span>目前 {formatRateValue(row, row.current)}</span>
                          {row.status !== 'NOT_OBSERVED' ? (
                            <>
                              <Icon name="arrow" aria-hidden="true" />
                              <input
                                key={proposedValue(row)}
                                type="number"
                                step="any"
                                inputMode="decimal"
                                aria-label={`${row.label} 新費率`}
                                defaultValue={
                                  row.key === 'withholdingTaxRate'
                                    ? Math.round(proposedValue(row) * 10000) / 100
                                    : proposedValue(row)
                                }
                                onBlur={(event) => editRate(row, event.target.value)}
                                className="rate-row__input"
                              />
                              <span>{row.key === 'withholdingTaxRate' ? '%' : row.unit}</span>
                            </>
                          ) : (
                            <span className="rate-row__keep">保留目前設定，不會設為 0</span>
                          )}
                        </div>
                        {Boolean(row.warning) && <p className="rate-row__warning">{row.warning}</p>}
                      </li>
                    ))}
                  </ul>
                  <p className="payslip__hint">
                    Tax ÷ Gross，用來估算每期扣稅；年度稅額以 ATO 為準。
                  </p>
                </Tab>
                {Boolean(needsReview.value) && (
                  <Tab name="review" title={`需要確認（${reviewCount.value}）`}>
                    {Boolean(warnings.value.length) && (
                      <ul className="review-list">
                        {each(warnings.value, (warning) => (
                          <li key={warning}>
                            <Icon name="warning-o" aria-hidden="true" />
                            {warning}
                          </li>
                        ))}
                      </ul>
                    )}
                    {Boolean(warnings.value.length) && (
                      <p className="payslip__hint">可以在「薪資摘要」直接修正金額。</p>
                    )}
                    {each([...unknownItems.value, ...lowConfidenceItems.value], (item) => (
                      <div key={item.rawName} className="unknown-item">
                        <strong>{item.rawName}</strong>
                        <small>
                          {item.hours !== null ? `${item.hours} 小時 × $${item.rate}` : '固定金額'}{' '}
                          ＝ {formatAud(item.amountCents ?? 0)}
                        </small>
                        <label>
                          這是哪一種？{' '}
                          <select
                            value={item.type}
                            onChange={(event) => setItemType(item, event.target.value)}
                          >
                            {each(unref(typeOptions), ([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    ))}
                  </Tab>
                )}
              </Tabs>
              <footer className="payslip__footer">
                {props.isMember ? (
                  <Checkbox
                    modelValue={recordDeposit.value}
                    onUpdateModelValue={(value) => {
                      recordDeposit.value = value
                    }}
                    shape="square"
                    iconSize="18px"
                  >
                    同時記錄這筆薪資入帳（實領{' '}
                    {reviewed.value.netCents === null ? '—' : formatAud(reviewed.value.netCents)}）
                  </Checkbox>
                ) : (
                  <p className="payslip__guest">訪客模式關閉 App 後不保留，登入可永久保存。</p>
                )}
                {Boolean(missingRequired.value) && (
                  <p className="payslip__required">{missingRequired.value}</p>
                )}
                <Button
                  type="primary"
                  block
                  disabled={!canConfirm.value}
                  onClick={confirmImport}
                  className="app-page__action"
                >
                  {duplicateFile.value ? '這份薪資單已經匯入過' : '確認並保存'}
                </Button>
              </footer>
            </section>
          ) : null}
        </div>
      </Popup>
    )
  },
  {
    name: 'PayslipImport',
    props: {
      show: false,
      currentRates: undefined,
      rateSources: {},
      isMember: false,
      existingDeposits: null,
      existingPayslips: [],
      firstTime: false,
    },
  },
)
