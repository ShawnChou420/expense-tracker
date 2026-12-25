import { component, cx, each } from '../lib/component.js'
import { computed, ref, unref, watch } from '../lib/state.js'
import {
  Button,
  Cell,
  CellGroup,
  Checkbox,
  Field,
  Icon,
  Popup,
  Radio,
  RadioGroup,
  Stepper,
  Switch,
  showToast,
} from '../ui/index.js'
import { displayAud } from '../services/amountPrivacy.js'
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
import { formatHoursLabel as formatHours, joinList } from '../i18n/format.js'
import { rateFlagLabels, rateLabel, shiftNameLabel } from '../i18n/labels.js'
import { t } from '../i18n/index.js'
import './WorkSetupWizard.scoped.css'

export const WorkSetupWizard = component(
  (props, { emit }) => {
    // 工作設定精靈：Step 1 薪資費率 → Step 2 班別與每週排班 → Step 3 Smoko 與預覽 → 完成。
    // 這裡只負責收集與顯示；保存、試算都交給 App（費率、計算引擎在那裡）。

    // reactive 的 proxy 不能用 structuredClone，設定都是純 JSON 資料
    const clonePlain = (value) => JSON.parse(JSON.stringify(value))

    const current = ref(1) // 1 | 2 | 3 | 4（完成）
    const manualMode = ref(false)
    const saving = ref(false)
    const manual = ref({
      baseRate: '',
      ppeAllowance: '',
      withholdingPercent: '',
      loadings: {},
      allowProvisional: false,
    })
    const draft = ref({
      shiftTemplates: [],
      weekPlan: {},
      cleaningDays: {},
      offDayRule: 'SKIP',
      smoko: { mode: 'AUTO', count: 1, minutes: 30, paid: false },
    })
    const smokoChoice = ref('AUTO') // AUTO | 0 | 1 | 2 | CUSTOM

    const payConfigured = computed(
      () => props.profile.payStatus !== PAY_STATUS.NOT_CONFIGURED && props.pay.baseRate > 0,
    )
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
          props.pay.withholdingTaxRate > 0
            ? String(Math.round(props.pay.withholdingTaxRate * 10000) / 100)
            : '',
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
      if (!(manualBase.value > 0) || manualBase.value > 1000)
        errors.baseRate = t('wizard.errorBaseRate')
      const ppe = manual.value.ppeAllowance === '' ? 0 : Number(manual.value.ppeAllowance)
      if (!Number.isFinite(ppe) || ppe < 0) errors.ppeAllowance = t('wizard.errorAmount')
      const tax =
        manual.value.withholdingPercent === '' ? 0 : Number(manual.value.withholdingPercent)
      if (!Number.isFinite(tax) || tax < 0 || tax > 60)
        errors.withholdingPercent = t('wizard.errorPercent')
      for (const key of LOADING_KEYS) {
        const raw = manual.value.loadings[key]
        if (raw === undefined || raw === '') continue
        const value = Number(raw)
        if (!Number.isFinite(value) || value < 0 || value > 1000)
          errors[key] = t('wizard.errorRate')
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
          ppeAllowance:
            manual.value.ppeAllowance === '' ? 0 : round(Number(manual.value.ppeAllowance), 2),
          withholdingTaxRate:
            manual.value.withholdingPercent === ''
              ? 0
              : round(Number(manual.value.withholdingPercent) / 100, 4),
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
        return props.latestPayslip
          ? t('wizard.fromPayslipOn', { date: props.latestPayslip.payDate })
          : t('wizard.fromPayslip')
      }
      return t('work.manualRates')
    })
    const confirmedLoadingLabels = computed(() =>
      loadingFields
        .filter((field) => props.profile.confirmedRateKeys.includes(field.key))
        .map((field) => rateLabel(field.key, field.label)),
    )
    const unconfirmedLoadingLabels = computed(() =>
      loadingFields
        .filter((field) => !props.profile.confirmedRateKeys.includes(field.key))
        .map((field) => rateLabel(field.key, field.label)),
    )

    /** 舊設定的固定清潔日 → 那天自己的上下班時間 */
    function legacyDayTimes(profile) {
      const result = { ...(profile.dayTimes ?? {}) }
      for (const { day } of WEEKDAYS) {
        const shift = getWeekdayShift(profile, day)
        if (shift?.isCleaningDay && !result[day])
          result[day] = { startTime: shift.startTime, endTime: shift.endTime }
      }
      return clonePlain(result)
    }

    // ---------- Step 2：班別 ----------
    // 預設班別名稱依目前語言建立（使用者之後可以改名）
    const presetChoices = [
      ...SHIFT_PRESETS.map((preset) => ({
        ...preset,
        name: shiftNameLabel(preset.name, preset.preset),
      })),
      {
        preset: 'CUSTOM',
        name: t('wizard.customShift'),
        startTime: '',
        endTime: '',
        cleaningStartTime: null,
        cleaningEndTime: null,
      },
    ]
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
          choice.preset === 'CUSTOM'
            ? { name: '' }
            : { ...choice, cleaningStartTime: null, cleaningEndTime: null },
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
    const templateFor = (/** @type {string | null} */ id) =>
      draft.value.shiftTemplates.find((item) => item.id === id)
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
      dayEditor.value.days = days.includes(day)
        ? days.filter((item) => item !== day)
        : [...days, day]
    }
    function chooseEditorTemplate(id) {
      dayEditor.value.templateId = id
      const template = templateFor(id)
      if (template) Object.assign(dayEditor.value, getTemplateTimes(template, false))
    }
    const editorTemplate = computed(() => templateFor(dayEditor.value.templateId))
    const editorTimesCustom = computed(() => {
      const template = editorTemplate.value
      return (
        Boolean(template) &&
        (dayEditor.value.startTime !== template.startTime ||
          dayEditor.value.endTime !== template.endTime)
      )
    })
    const editorAttribution = computed(() => {
      const { days, startTime, endTime, templateId } = dayEditor.value
      if (!templateId || !days.length) return ''
      const first = WEEKDAYS.find((item) => days.includes(item.day))
      const kind = shiftDayKind(startTime, endTime)
      if (!kind) return ''
      return t(`wizard.shiftDay.${kind}`, {
        day: t(`weekdays.${first.day}`),
        start: startTime,
        end: endTime,
      })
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
      if (templateId && (!TIME.test(startTime) || !TIME.test(endTime)))
        return showToast(t('payrollPage.chooseTimes'))
      if (templateId && startTime === endTime) return showToast(t('wizard.sameTimes'))
      Object.assign(
        draft.value,
        setWeekdayShifts(draft.value, days, { templateId, startTime, endTime }),
      )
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
    const workdayCount = computed(
      () => WEEKDAYS.filter(({ day }) => draft.value.weekPlan[day]).length,
    )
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
      ...['0', '1', '2'].map((value) => ({
        value,
        label: t('wizard.smokoTimes', { count: value }),
      })),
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
    const preview = computed(() =>
      current.value === 3 ? props.previewWeek(draftProfile.value) : null,
    )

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

    return () => (
      <>
        <Popup
          show={props.show}
          position="right"
          safeAreaInsetBottom
          onUpdateShow={(event) => emit('update:show', event)}
          className="setup-sheet full-page-popup"
        >
          <div className="setup">
            <header className="setup__header full-page__header">
              <div>
                <span className="setup__eyebrow">{t('wizard.eyebrow')}</span>
                <h2>
                  {current.value === 1
                    ? t('wizard.titlePay')
                    : current.value === 2
                      ? t('wizard.titleShifts')
                      : current.value === 3
                        ? t('wizard.titleSmoko')
                        : t('wizard.titleDone')}
                </h2>
              </div>
              <button
                type="button"
                aria-label={t('wizard.back')}
                onClick={close}
                className="setup__close full-page__back"
              >
                <Icon name="arrow-left" />
              </button>
            </header>
            {current.value < 4 && (
              <ol aria-label={t('wizard.progressAria')} className="setup__steps">
                {each(steps, (item) => (
                  <li
                    key={item.id}
                    className={cx({
                      'is-active': current.value === item.id,
                      'is-done': current.value > item.id,
                    })}
                  >
                    <button
                      type="button"
                      aria-current={current.value === item.id ? 'step' : undefined}
                      onClick={() => goTo(item.id)}
                    >
                      <span className="setup__step-dot">
                        {current.value > item.id ? <Icon name="success" /> : <>{item.id}</>}
                      </span>{' '}
                      {t(`wizard.steps.${item.id}`)}
                    </button>
                  </li>
                ))}
              </ol>
            )}
            {/* Step 1 */}
            {current.value === 1 ? (
              <section className="setup__body">
                {manualMode.value ? (
                  <>
                    <p className="setup__lead">{t('wizard.manualLead')}</p>
                    <p className="setup__sub">{t('wizard.manualSub')}</p>
                    <CellGroup inset className="setup__group">
                      <Field
                        modelValue={manual.value.baseRate}
                        onUpdateModelValue={(value) => {
                          manual.value.baseRate = value
                        }}
                        label={t('payrollPage.rates.baseRate')}
                        type="number"
                        inputmode="decimal"
                        placeholder={t('wizard.baseRatePlaceholder')}
                        inputAlign="right"
                        required
                        errorMessage={
                          manual.value.baseRate !== '' ? manualErrors.value.baseRate : ''
                        }
                        slots={{
                          extra: () => (
                            <span className="setup__unit">{t('wizard.audPerHour')}</span>
                          ),
                        }}
                      />
                      <Field
                        modelValue={manual.value.ppeAllowance}
                        onUpdateModelValue={(value) => {
                          manual.value.ppeAllowance = value
                        }}
                        label={t('payrollPage.rates.ppeAllowance')}
                        type="number"
                        inputmode="decimal"
                        placeholder={t('wizard.ppePlaceholder')}
                        inputAlign="right"
                        errorMessage={manualErrors.value.ppeAllowance}
                        slots={{
                          extra: () => (
                            <span className="setup__unit">{t('wizard.audPerWeek')}</span>
                          ),
                        }}
                      />
                      <Field
                        modelValue={manual.value.withholdingPercent}
                        onUpdateModelValue={(value) => {
                          manual.value.withholdingPercent = value
                        }}
                        label={t('wizard.withholding')}
                        type="number"
                        inputmode="decimal"
                        placeholder={t('wizard.withholdingPlaceholder')}
                        inputAlign="right"
                        errorMessage={manualErrors.value.withholdingPercent}
                        slots={{ extra: () => <span className="setup__unit">%</span> }}
                      />
                    </CellGroup>
                    <p className="setup__note">{t('wizard.withholdingNote')}</p>
                    <h3 className="setup__title">{t('wizard.loadingsTitle')}</h3>
                    <CellGroup inset className="setup__group">
                      {each(unref(loadingFields), (field) => (
                        <Field
                          key={field.key}
                          modelValue={manual.value.loadings[field.key]}
                          onUpdateModelValue={(value) => {
                            manual.value.loadings[field.key] = value
                          }}
                          label={rateLabel(field.key, field.label)}
                          type="number"
                          inputmode="decimal"
                          placeholder={suggestion(field.key) || t('wizard.blankUnconfirmed')}
                          inputAlign="right"
                          errorMessage={manualErrors.value[field.key]}
                          slots={{
                            extra: () => (
                              <span className="setup__unit">
                                {field.mode === 'FULL'
                                  ? t('wizard.fullRate')
                                  : t('wizard.perHourExtra')}
                              </span>
                            ),
                          }}
                        />
                      ))}
                    </CellGroup>
                    {Boolean(unfilledLoadings.value.length) && (
                      <div className="setup__provisional">
                        <Checkbox
                          modelValue={manual.value.allowProvisional}
                          onUpdateModelValue={(value) => {
                            manual.value.allowProvisional = value
                          }}
                          shape="square"
                          iconSize="18px"
                        >
                          {t('wizard.allowProvisional')}
                        </Checkbox>
                        <p>
                          {manual.value.allowProvisional
                            ? t('wizard.provisionalOn')
                            : t('wizard.provisionalOff')}{' '}
                          {t('wizard.unfilled', {
                            items: joinList(
                              unfilledLoadings.value.map((field) =>
                                rateLabel(field.key, field.label),
                              ),
                            ),
                          })}
                        </p>
                      </div>
                    )}
                    <div className="setup__actions">
                      <Button
                        plain
                        block
                        onClick={() => {
                          manualMode.value = false
                        }}
                      >
                        {t('wizard.back')}
                      </Button>
                      <Button
                        type="primary"
                        block
                        loading={saving.value}
                        disabled={Object.keys(manualErrors.value).length > 0}
                        onClick={saveManualPay}
                      >
                        {t('wizard.saveNext')}
                      </Button>
                    </div>
                  </>
                ) : payConfigured.value ? (
                  <>
                    <div className="pay-summary">
                      <div className="pay-summary__head">
                        <Icon name="passed" aria-hidden="true" />
                        <span>
                          <strong>{t('wizard.ratesConfirmed')}</strong>
                          <small>{paySourceLabel.value}</small>
                        </span>
                      </div>
                      <dl className="pay-summary__grid">
                        <div>
                          <dt>{t('payrollPage.rates.baseRate')}</dt>
                          <dd>${props.pay.baseRate.toFixed(2)}</dd>
                        </div>
                        <div>
                          <dt>{t('wizard.ppePerWeek')}</dt>
                          <dd>${(props.pay.ppeAllowance || 0).toFixed(2)}</dd>
                        </div>
                        <div>
                          <dt>{t('wizard.withholdingThisPeriod')}</dt>
                          <dd>{Math.round((props.pay.withholdingTaxRate || 0) * 10000) / 100}%</dd>
                        </div>
                      </dl>
                      {Boolean(confirmedLoadingLabels.value.length) && (
                        <p className="pay-summary__line">
                          <Icon name="success" aria-hidden="true" />
                          {t('wizard.confirmedList', {
                            items: joinList(confirmedLoadingLabels.value),
                          })}
                        </p>
                      )}
                      {Boolean(unconfirmedLoadingLabels.value.length) && (
                        <p className="pay-summary__line pay-summary__line--muted">
                          <Icon name="info-o" aria-hidden="true" />{' '}
                          {t(
                            props.profile.allowProvisionalRates
                              ? 'wizard.provisionalList'
                              : 'wizard.excludedList',
                            { items: joinList(unconfirmedLoadingLabels.value) },
                          )}
                        </p>
                      )}
                    </div>
                    <div className="setup__secondary">
                      <button type="button" onClick={() => emit('upload-payslip')}>
                        <Icon name="description-o" />
                        {t('wizard.uploadNewPayslip')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          manualMode.value = true
                        }}
                      >
                        <Icon name="edit" />
                        {t('wizard.editManually')}
                      </button>
                    </div>
                    <Button
                      type="primary"
                      block
                      onClick={() => {
                        current.value = 2
                      }}
                      className="setup__primary"
                    >
                      {t('wizard.nextChooseShifts')}
                    </Button>
                  </>
                ) : (
                  <>
                    <p className="setup__lead">{t('wizard.payLead')}</p>
                    <p className="setup__sub">{t('wizard.paySub')}</p>
                    <button
                      type="button"
                      onClick={() => emit('upload-payslip')}
                      className="choice choice--primary"
                    >
                      <span className="choice__icon">
                        <Icon name="description-o" />
                      </span>
                      <span className="choice__text">
                        <strong>{t('gate.uploadPayslip')}</strong>
                        <small>{t('wizard.uploadSub')}</small>
                      </span>
                      <Icon name="arrow" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        manualMode.value = true
                      }}
                      className="choice"
                    >
                      <span className="choice__icon">
                        <Icon name="edit" />
                      </span>
                      <span className="choice__text">
                        <strong>{t('gate.manualRates')}</strong>
                        <small>{t('wizard.manualSubShort')}</small>
                      </span>
                      <Icon name="arrow" />
                    </button>
                  </>
                )}
              </section>
            ) : current.value === 2 ? (
              <section className="setup__body">
                <p className="setup__sub">{t('wizard.presetHint')}</p>
                <div role="group" aria-label={t('wizard.presetsAria')} className="presets">
                  {each(presetChoices, (choice) => (
                    <button
                      key={choice.preset}
                      type="button"
                      aria-pressed={choice.preset !== 'CUSTOM' && hasPreset(choice.preset)}
                      onClick={() => togglePreset(choice)}
                      className={cx('preset', {
                        'is-selected': choice.preset !== 'CUSTOM' && hasPreset(choice.preset),
                        'preset--custom': choice.preset === 'CUSTOM',
                      })}
                    >
                      <Icon
                        name={
                          choice.preset === 'CUSTOM'
                            ? 'plus'
                            : hasPreset(choice.preset)
                              ? 'checked'
                              : 'circle'
                        }
                        aria-hidden="true"
                        className="preset__mark"
                      />
                      <strong>{choice.name}</strong>
                      {choice.preset !== 'CUSTOM' ? (
                        <small>
                          {choice.startTime}–{choice.endTime}
                          {crossesMidnight(choice) ? t('payrollPage.nextDayShort') : ''}
                        </small>
                      ) : (
                        <small>{t('wizard.ownTimes')}</small>
                      )}
                    </button>
                  ))}
                </div>
                {Boolean(draft.value.shiftTemplates.length) && (
                  <>
                    <h3 className="setup__title">{t('wizard.myShifts')}</h3>
                    <p className="setup__note">{t('wizard.myShiftsNote')}</p>
                    {each(draft.value.shiftTemplates, (template) => (
                      <article key={template.id} className="template">
                        <div className="template__row">
                          <input
                            value={template.name ?? ''}
                            onChange={(event) => {
                              template.name = event.target.value
                            }}
                            maxLength={20}
                            aria-label={t('wizard.shiftName')}
                            placeholder={t('wizard.shiftNamePlaceholder')}
                            className="template__name"
                          />
                          <button
                            type="button"
                            aria-label={t('wizard.removeShift', { name: template.name })}
                            onClick={() => removeTemplate(template.id)}
                            className="template__remove"
                          >
                            <Icon name="delete-o" />
                          </button>
                        </div>
                        <div className="template__times">
                          <label>
                            <small>{t('wizard.start')}</small>
                            <input
                              value={template.startTime ?? ''}
                              onChange={(event) => {
                                template.startTime = event.target.value
                              }}
                              type="time"
                              step="300"
                            />
                          </label>
                          <Icon name="arrow" aria-hidden="true" />
                          <label>
                            <small>
                              {t('wizard.finish')}
                              {crossesMidnight(template) && template.endTime
                                ? t('wizard.nextDayParen')
                                : ''}
                            </small>
                            <input
                              value={template.endTime ?? ''}
                              onChange={(event) => {
                                template.endTime = event.target.value
                              }}
                              type="time"
                              step="300"
                            />
                          </label>
                        </div>
                        <div className="template__meta">
                          {Boolean(
                            crossesMidnight(template) && template.startTime && template.endTime,
                          ) && (
                            <span className="tag tag--night">
                              <Icon name="moon-o" />
                              {t('wizard.overnight')}
                            </span>
                          )}
                          {Boolean(shiftHours(template)) && (
                            <span className="template__hours">{shiftHours(template)}</span>
                          )}
                        </div>
                        {Boolean(templateErrors.value[template.id]) && (
                          <p className="template__error">{templateErrors.value[template.id]}</p>
                        )}
                      </article>
                    ))}
                    <h3 className="setup__title">{t('wizard.weeklyRoster')}</h3>
                    <p className="setup__note">{t('wizard.weeklyNote')}</p>
                    <button
                      type="button"
                      onClick={() => openDayEditor([1, 2, 3, 4, 5])}
                      className="week__quick"
                    >
                      <Icon name="setting-o" />
                      {t('wizard.quickWeek')}
                    </button>
                    <div className="week">
                      {each(WEEKDAYS, (weekday) => (
                        <button
                          key={weekday.day}
                          type="button"
                          aria-label={t('wizard.editDay', { day: t(`weekdays.${weekday.day}`) })}
                          onClick={() => openDayEditor([weekday.day])}
                          className="week__row"
                        >
                          <span className={cx('week__day', { 'is-on': rowShift(weekday.day) })}>
                            {t(`weekdaysShort.${weekday.day}`)}
                          </span>
                          <span
                            className={cx('week__shift', { 'is-rest': !rowShift(weekday.day) })}
                          >
                            {shiftNameLabel(rowShift(weekday.day)?.name) || t('wizard.rest')}
                          </span>
                          <span className="week__times">
                            {Boolean(rowShift(weekday.day)) && (
                              <>
                                {rowShift(weekday.day).startTime}–{rowShift(weekday.day).endTime}{' '}
                                {rowShift(weekday.day).endTime <=
                                  rowShift(weekday.day).startTime && (
                                  <small>{t('wizard.nextDay')}</small>
                                )}
                              </>
                            )}
                          </span>
                          <span className="week__edit">
                            <Icon name="edit" />
                            {t('wizard.edit')}
                          </span>
                        </button>
                      ))}
                    </div>
                    <div className="setup__offday">
                      <span>{t('wizard.offDays')}</span>
                      <RadioGroup
                        modelValue={draft.value.offDayRule}
                        onUpdateModelValue={(value) => {
                          draft.value.offDayRule = value
                        }}
                        direction="horizontal"
                      >
                        {(group) => (
                          <>
                            <Radio group={group} name="SKIP" iconSize="18px">
                              {t('wizard.offSkip')}
                            </Radio>
                            <Radio group={group} name="LEAVE" iconSize="18px">
                              {t('wizard.offLeave')}
                            </Radio>
                          </>
                        )}
                      </RadioGroup>
                    </div>
                  </>
                )}
                {Boolean(step2Problem.value) && (
                  <p className="setup__problem">{step2Problem.value}</p>
                )}
                <div className="setup__actions">
                  <Button
                    plain
                    block
                    onClick={() => {
                      current.value = 1
                    }}
                  >
                    {t('wizard.previous')}
                  </Button>
                  <Button
                    type="primary"
                    block
                    disabled={Boolean(step2Problem.value)}
                    onClick={() => {
                      current.value = 3
                    }}
                  >
                    {t('wizard.next')}
                  </Button>
                </div>
              </section>
            ) : current.value === 3 ? (
              <section className="setup__body">
                <h3 className="setup__title setup__title--first">{t('wizard.smokoPerShift')}</h3>
                <div
                  role="radiogroup"
                  aria-label={t('wizard.smokoCountAria')}
                  className="segmented"
                >
                  {each(smokoOptions.value, (option) => (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={smokoChoice.value === option.value}
                      onClick={() => chooseSmoko(option.value)}
                      className={cx({ 'is-selected': smokoChoice.value === option.value })}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <p className="setup__note">
                  {smokoChoice.value === 'AUTO'
                    ? t('wizard.smokoAutoNote')
                    : t('wizard.smokoDayNote')}
                </p>
                <CellGroup inset className="setup__group">
                  {smokoChoice.value === 'CUSTOM' && (
                    <Cell
                      title={t('wizard.perShiftCount')}
                      center
                      slots={{
                        'right-icon': () => (
                          <Stepper
                            modelValue={draft.value.smoko.count}
                            onUpdateModelValue={(value) => {
                              draft.value.smoko.count = value
                            }}
                            min={0}
                            max={3}
                            integer
                            buttonSize="30px"
                          />
                        ),
                      }}
                    />
                  )}
                  <Cell
                    title={t('wizard.minutesEach')}
                    center
                    slots={{
                      'right-icon': () => (
                        <Stepper
                          modelValue={draft.value.smoko.minutes}
                          onUpdateModelValue={(value) => {
                            draft.value.smoko.minutes = value
                          }}
                          min={5}
                          max={60}
                          step={5}
                          integer
                          buttonSize="30px"
                        />
                      ),
                    }}
                  />
                  <Cell
                    center
                    title={t('wizard.smokoPaid')}
                    label={t('wizard.smokoPaidHint')}
                    slots={{
                      'right-icon': () => (
                        <Switch
                          modelValue={draft.value.smoko.paid}
                          onUpdateModelValue={(value) => {
                            draft.value.smoko.paid = value
                          }}
                          size="22px"
                        />
                      ),
                    }}
                  />
                </CellGroup>
                {Boolean(preview.value) && (
                  <div className="preview">
                    <div className="preview__head">
                      <span>{t('wizard.exampleWeek')}</span>
                      <strong>{displayAud(preview.value.summary.grossCents)}</strong>
                      <small>
                        {t('wizard.previewSummary', {
                          shifts: preview.value.summary.shiftCount,
                          hours: formatHours(preview.value.summary.paidMinutes),
                        })}
                      </small>
                    </div>
                    <ul className="preview__days">
                      {each(preview.value.days, (day) => (
                        <li key={day.date} className={cx({ 'is-off': !day.name })}>
                          <span className="preview__date">
                            {day.weekday}
                            <small>{day.date.slice(5).replace('-', '/')}</small>
                          </span>
                          <span className="preview__shift">
                            {day.name ? (
                              <>
                                <strong>{shiftNameLabel(day.name)}</strong>
                                <small>
                                  <span className="nowrap">{day.time}</span> ·{' '}
                                  <span className="nowrap">{formatHours(day.paidMinutes)}</span>
                                </small>
                              </>
                            ) : (
                              <>{day.leave ? t('wizard.dayOff') : t('wizard.rest')}</>
                            )}
                          </span>
                          <span className="preview__pay">
                            {day.name ? displayAud(day.grossCents) : ''}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {Boolean(preview.value.summary.rateFlags.provisional.length) && (
                      <p className="preview__flag">
                        <Icon name="info-o" />
                        {t('payrollPage.provisionalNote', {
                          items: joinList(
                            rateFlagLabels(preview.value.summary.rateFlags.provisional),
                          ),
                        })}
                      </p>
                    )}
                    {Boolean(preview.value.summary.rateFlags.excluded.length) && (
                      <p className="preview__flag preview__flag--warn">
                        <Icon name="warning-o" />
                        {t('payrollPage.excludedNote', {
                          items: joinList(rateFlagLabels(preview.value.summary.rateFlags.excluded)),
                        })}
                      </p>
                    )}
                  </div>
                )}
                <div className="setup__actions">
                  <Button
                    plain
                    block
                    onClick={() => {
                      current.value = 2
                    }}
                  >
                    {t('wizard.previous')}
                  </Button>
                  <Button type="primary" block loading={saving.value} onClick={submitSchedule}>
                    {t('wizard.finishSetup')}
                  </Button>
                </div>
              </section>
            ) : (
              <section className="setup__body setup__done">
                <span aria-hidden="true" className="setup__done-icon">
                  <Icon name="success" />
                </span>
                <p className="setup__done-title">{t('wizard.doneTitle')}</p>
                <ul className="setup__done-list">
                  {each(doneSummary.value, (line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                <p className="setup__note">{t('wizard.doneNote')}</p>
                {props.pendingAction ? (
                  <Button
                    type="primary"
                    block
                    onClick={() => emit('continue', props.pendingAction)}
                    className="setup__primary"
                  >
                    {t('wizard.continueAction', { action: props.pendingAction.label })}
                  </Button>
                ) : (
                  <Button
                    type="primary"
                    block
                    onClick={() => emit('continue', null)}
                    className="setup__primary"
                  >
                    {t('wizard.startScheduling')}
                  </Button>
                )}
                <Button plain block onClick={close} className="setup__later">
                  {props.pendingAction ? t('wizard.later') : t('wizard.done')}
                </Button>
              </section>
            )}
          </div>
        </Popup>
        <Popup
          show={dayEditor.value.show}
          onUpdateShow={(value) => {
            dayEditor.value.show = value
          }}
          position="bottom"
          round
          closeable
          safeAreaInsetBottom
          teleport="body"
          className="day-sheet"
        >
          <div className="day-sheet__body">
            <h3>{editorTitle.value}</h3>
            <p className="day-sheet__label">{t('wizard.applyTo')}</p>
            <div role="group" aria-label={t('wizard.applyToAria')} className="day-sheet__days">
              {each(WEEKDAYS, (weekday) => (
                <button
                  key={weekday.day}
                  type="button"
                  aria-pressed={dayEditor.value.days.includes(weekday.day)}
                  aria-label={t(`weekdays.${weekday.day}`)}
                  onClick={() => toggleEditorDay(weekday.day)}
                  className={cx('day-sheet__day', {
                    'is-selected': dayEditor.value.days.includes(weekday.day),
                  })}
                >
                  {t(`weekdaysShort.${weekday.day}`)}
                </button>
              ))}
            </div>
            <p className="day-sheet__label">{t('wizard.shift')}</p>
            <div className="day-sheet__shifts">
              <button
                type="button"
                onClick={() => {
                  dayEditor.value.templateId = null
                }}
                className={cx('chip', { 'is-selected': !dayEditor.value.templateId })}
              >
                {t('wizard.rest')}
              </button>
              {each(draft.value.shiftTemplates, (template) => (
                <button
                  key={template.id}
                  type="button"
                  onClick={() => chooseEditorTemplate(template.id)}
                  className={cx('chip', {
                    'is-selected': dayEditor.value.templateId === template.id,
                  })}
                >
                  {shiftNameLabel(template.name, template.preset) || t('wizard.unnamed')}
                </button>
              ))}
            </div>
            {Boolean(dayEditor.value.templateId) && (
              <>
                <div className="template__times day-sheet__times">
                  <label>
                    <small>{t('wizard.start')}</small>
                    <input
                      value={dayEditor.value.startTime ?? ''}
                      onChange={(event) => {
                        dayEditor.value.startTime = event.target.value
                      }}
                      type="time"
                      step="300"
                      aria-label={t('wizard.startTimeAria')}
                    />
                  </label>
                  <Icon name="arrow" aria-hidden="true" />
                  <label>
                    <small>
                      {t('wizard.finish')}
                      {dayEditor.value.endTime &&
                      dayEditor.value.endTime <= dayEditor.value.startTime
                        ? t('wizard.nextDayParen')
                        : ''}
                    </small>
                    <input
                      value={dayEditor.value.endTime ?? ''}
                      onChange={(event) => {
                        dayEditor.value.endTime = event.target.value
                      }}
                      type="time"
                      step="300"
                      aria-label={t('wizard.finishTimeAria')}
                    />
                  </label>
                </div>
                {Boolean(editorAttribution.value) && (
                  <p className="day-sheet__attribution">
                    <Icon name="info-o" /> {editorAttribution.value}
                  </p>
                )}
                {Boolean(editorTimesCustom.value) && (
                  <button
                    type="button"
                    onClick={() => chooseEditorTemplate(dayEditor.value.templateId)}
                    className="day-sheet__reset"
                  >
                    {t('wizard.restoreDefault', {
                      name: shiftNameLabel(
                        editorTemplate.value?.name,
                        editorTemplate.value?.preset,
                      ),
                      start: editorTemplate.value?.startTime,
                      end: editorTemplate.value?.endTime,
                    })}
                  </button>
                )}
              </>
            )}
            <p className="day-sheet__note">{t('wizard.dayEditorNote')}</p>
            <Button block type="primary" onClick={applyDayEditor} className="day-sheet__apply">
              {t('wizard.applyCount', { count: dayEditor.value.days.length })}
            </Button>
          </div>
        </Popup>
      </>
    )
  },
  {
    name: 'WorkSetupWizard',
    props: {
      show: false,
      step: 1,
      manual: false,
      profile: undefined,
      pay: undefined,
      latestPayslip: null,
      pendingAction: null,
      previewWeek: undefined,
      savePay: undefined,
      saveSchedule: undefined,
    },
  },
)
