import { bind, component, cx, each, onMounted } from '../lib/component.js'
import { computed, ref, unref, watchEffect } from '../lib/state.js'
import { Button, Slider } from '../ui/index.js'
import { joinList } from '../i18n/format.js'
import {
  QUICK_ESTIMATE_EXCLUDES,
  QUICK_HOURS,
  QUICK_LIVING,
  QUICK_LOADING,
  QUICK_RATE,
  QUICK_RENT,
  formatQuickHours,
  parseQuickHours,
  parseQuickMoney,
  parseQuickRate,
} from '../domain/quickEstimate.js'
import { useGuestEstimate } from '../composables/useGuestEstimate.js'
import { summarizePlanner } from '../domain/guestPlanner.js'
import { formatLocalDate } from '../domain/date.js'
import { t } from '../i18n/index.js'
import './QuickPayEstimator.scoped.css'

export const QuickPayEstimator = component(
  (props, { emit }) => {
    // 訪客首頁：快速試算（時薪 × 每週工時，減房租、生活費）。只是 UI 試算狀態，不寫入任何正式設定、預算或班表。

    // 與 QUICK_ESTIMATE_EXCLUDES 同順序的翻譯 key
    const EXCLUDE_KEYS = [
      'casualLoading',
      'nightLoading',
      'weekendHoliday',
      'overtime',
      'smoko',
      'allowances',
      'payg',
    ]
    // 稅額已另列示意，不再列為未含；有填加成時數時，夜班、週末與加班加成已用使用者的時數粗估
    const LOADING_KEYS = ['nightLoading', 'weekendHoliday', 'overtime']
    const excludesText = computed(() =>
      joinList(
        QUICK_ESTIMATE_EXCLUDES.map((label, index) => ({ label, key: EXCLUDE_KEYS[index] }))
          .filter(
            ({ key }) =>
              key !== 'payg' && !(state.value.loadingHundredths > 0 && LOADING_KEYS.includes(key)),
          )
          .map(({ label, key }) => (key ? t(`guest.excludes.${key}`) : label)),
      ),
    )

    // 輸入值在模組層級（本次開啟的記憶體），離開首頁再回來仍保留；不寫入預算或帳本
    const { wage, defaults, state, reset: resetState } = useGuestEstimate()
    // 以整數保存：時薪、房租、生活費 cents，工時 1/100 小時；滑桿與輸入框共用同一個值
    // 稅後示意：依所得年度的 WHM 級距（taxSettings），需以 ATO 公告確認；正式薪資仍由班表計算
    const planner = computed(() => summarizePlanner(state.value, formatLocalDate(new Date())))
    const remainingCents = computed(() => planner.value.weeklyBalanceCents)

    const rateText = ref(formatRate(state.value.rateCents))
    const hoursText = ref(formatQuickHours(state.value.hoursHundredths))
    const rentText = ref(formatRate(state.value.rentCents))
    const livingText = ref(formatRate(state.value.livingCents))
    const rateError = ref(false)
    const hoursError = ref(false)
    const rentError = ref(false)
    const livingError = ref(false)

    function formatRate(/** @type {number} */ cents) {
      return (cents / 100).toFixed(2)
    }
    function formatMoney(/** @type {number} */ cents) {
      return `A$${(cents / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    }

    function onRateSlide(/** @type {number} */ value) {
      state.value = { ...state.value, rateCents: value }
      rateText.value = formatRate(value)
      rateError.value = false
    }
    function onHoursSlide(/** @type {number} */ value) {
      const loadingHundredths = Math.min(state.value.loadingHundredths ?? 0, value)
      state.value = { ...state.value, hoursHundredths: value, loadingHundredths }
      loadingText.value = formatQuickHours(loadingHundredths)
      hoursText.value = formatQuickHours(value)
      hoursError.value = false
    }
    function onRentSlide(/** @type {number} */ value) {
      state.value = { ...state.value, rentCents: value }
      rentText.value = formatRate(value)
      rentError.value = false
    }
    // 加成時數（選填）：夜班、週末或加班的時數與加成比例，計入稅前週薪
    const loadingOpen = ref(state.value.loadingHundredths > 0)
    const loadingText = ref(formatQuickHours(state.value.loadingHundredths ?? 0))
    const loadingError = ref(false)
    function commitLoading() {
      const hundredths = parseQuickHours(loadingText.value)
      loadingError.value = hundredths === null
      if (hundredths === null) return
      const capped = Math.min(hundredths, state.value.hoursHundredths)
      state.value = { ...state.value, loadingHundredths: capped }
      loadingText.value = formatQuickHours(capped)
    }
    function chooseLoadingBp(/** @type {number} */ bp) {
      state.value = { ...state.value, loadingBp: bp }
    }
    function onLivingSlide(/** @type {number} */ value) {
      state.value = { ...state.value, livingCents: value }
      livingText.value = formatRate(value)
      livingError.value = false
    }
    function commitRate() {
      const cents = parseQuickRate(rateText.value)
      rateError.value = cents === null
      if (cents !== null) onRateSlide(cents)
    }
    function commitHours() {
      const hundredths = parseQuickHours(hoursText.value)
      hoursError.value = hundredths === null
      if (hundredths !== null) onHoursSlide(hundredths)
    }
    function commitRent() {
      const cents = parseQuickMoney(rentText.value, QUICK_RENT)
      rentError.value = cents === null
      if (cents !== null) onRentSlide(cents)
    }
    function commitLiving() {
      const cents = parseQuickMoney(livingText.value, QUICK_LIVING)
      livingError.value = cents === null
      if (cents !== null) onLivingSlide(cents)
    }
    function blurOnEnter(/** @type {KeyboardEvent} */ event) {
      if (event.key === 'Enter') /** @type {HTMLInputElement} */ (event.target).blur()
    }
    function reset() {
      resetState()
      loadingText.value = formatQuickHours(defaults.loadingHundredths)
      loadingError.value = false
      onRateSlide(defaults.rateCents)
      onHoursSlide(defaults.hoursHundredths)
      onRentSlide(defaults.rentCents)
      onLivingSlide(defaults.livingCents)
    }
    const isDefault = computed(
      () =>
        state.value.rateCents === defaults.rateCents &&
        state.value.hoursHundredths === defaults.hoursHundredths &&
        state.value.rentCents === defaults.rentCents &&
        state.value.livingCents === defaults.livingCents &&
        state.value.loadingHundredths === defaults.loadingHundredths &&
        state.value.loadingBp === defaults.loadingBp,
    )
    const costsAreExample = computed(
      () =>
        state.value.rentCents === defaults.rentCents &&
        state.value.livingCents === defaults.livingCents,
    )
    // 無障礙：Vant 滑桿的 aria-valuenow 是內部整數（2644），補上名稱與易讀的值
    const rateSlider = ref(/** @type {{ $el?: HTMLElement } | null} */ (null))
    const hoursSlider = ref(/** @type {{ $el?: HTMLElement } | null} */ (null))
    const rentSlider = ref(/** @type {{ $el?: HTMLElement } | null} */ (null))
    const livingSlider = ref(/** @type {{ $el?: HTMLElement } | null} */ (null))
    function labelSlider(
      /** @type {{ $el?: HTMLElement } | null} */ slider,
      /** @type {string} */ label,
      /** @type {string} */ valueText,
    ) {
      const handle = slider?.$el?.querySelector?.('[role="slider"]')
      if (!handle) return
      handle.setAttribute('aria-label', label)
      handle.setAttribute('aria-valuetext', valueText)
    }
    onMounted(() =>
      watchEffect(() => {
        labelSlider(
          rateSlider.value,
          t('guest.hourlyRate'),
          t('guest.rateAria', { rate: `$${formatRate(state.value.rateCents)}` }),
        )
        labelSlider(
          hoursSlider.value,
          t('guest.hoursPerWeek'),
          t('guest.hoursAria', { hours: formatQuickHours(state.value.hoursHundredths) }),
        )
        labelSlider(
          rentSlider.value,
          t('guest.rentPerWeek'),
          t('guest.weeklyAria', { amount: formatMoney(state.value.rentCents) }),
        )
        labelSlider(
          livingSlider.value,
          t('guest.livingPerWeek'),
          t('guest.weeklyAria', { amount: formatMoney(state.value.livingCents) }),
        )
      }),
    )
    // 「用這個金額開始記帳」：只有按下才把試算中的生活費設為本週預算；生活費為零時不啟用
    const livingZeroHint = ref(false)
    function useLivingBudget() {
      livingZeroHint.value = state.value.livingCents <= 0
      if (livingZeroHint.value) return
      emit('use-living-budget', state.value.livingCents)
    }
    const effectiveLabel = wage.effectiveDate.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$1/$2/$3')

    return () => (
      <section aria-labelledby="quick-pay-title" className="quick-pay">
        {props.inHome ? (
          <h2 id="quick-pay-title" className="quick-pay__title quick-pay__title--small">
            {t('life.planner.title')}
          </h2>
        ) : !props.embedded ? (
          <h1 id="quick-pay-title" className="quick-pay__title">
            {t('guest.title')}
          </h1>
        ) : (
          <h2 id="quick-pay-title" className="quick-pay__title quick-pay__title--small">
            {t('guest.costEstimateTitle')}
          </h2>
        )}
        {!props.embedded && (
          <p className="quick-pay__lede">
            {props.inHome ? t('life.planner.lede') : t('guest.subtitle')}
          </p>
        )}
        <div className="quick-pay__card">
          <div className="quick-pay__field">
            <div className="quick-pay__row">
              <label htmlFor="quick-rate" className="quick-pay__label">
                {t('guest.hourlyRate')}
              </label>
              <span className="quick-pay__value">
                A$
                <input
                  id="quick-rate"
                  value={rateText.value ?? ''}
                  onChange={(event) => {
                    rateText.value = event.target.value
                  }}
                  inputMode="decimal"
                  autoComplete="off"
                  enterKeyHint="done"
                  aria-describedby="quick-rate-hint"
                  onBlur={commitRate}
                  onKeyDown={blurOnEnter}
                  className={cx('quick-pay__input', { 'is-error': rateError.value })}
                  style={{ width: `${Math.max(rateText.value.length, 2) + 1}ch` }}
                />
                <small>{t('guest.perHour')}</small>
              </span>
            </div>
            <Slider
              ref={bind(rateSlider)}
              modelValue={state.value.rateCents}
              min={QUICK_RATE.minCents}
              max={QUICK_RATE.maxCents}
              step={QUICK_RATE.stepCents}
              barHeight="6px"
              buttonSize="26px"
              onUpdateModelValue={onRateSlide}
            />
            <p
              id="quick-rate-hint"
              className={cx('quick-pay__hint', { 'is-error': rateError.value })}
            >
              {rateError.value ? t('guest.rateError') : t('guest.rateHint')}
            </p>
          </div>
          <div className="quick-pay__field">
            <div className="quick-pay__row">
              <label htmlFor="quick-hours" className="quick-pay__label">
                {t('guest.hoursPerWeek')}
              </label>
              <span className="quick-pay__value">
                <input
                  id="quick-hours"
                  value={hoursText.value ?? ''}
                  onChange={(event) => {
                    hoursText.value = event.target.value
                  }}
                  inputMode="decimal"
                  autoComplete="off"
                  enterKeyHint="done"
                  aria-describedby="quick-hours-hint"
                  onBlur={commitHours}
                  onKeyDown={blurOnEnter}
                  className={cx('quick-pay__input', { 'is-error': hoursError.value })}
                  style={{ width: `${Math.max(hoursText.value.length, 2) + 1}ch` }}
                />
                <small>{t('guest.hoursUnit')}</small>
              </span>
            </div>
            <Slider
              ref={bind(hoursSlider)}
              modelValue={state.value.hoursHundredths}
              min={QUICK_HOURS.min}
              max={QUICK_HOURS.max}
              step={QUICK_HOURS.step}
              barHeight="6px"
              buttonSize="26px"
              onUpdateModelValue={onHoursSlide}
            />
            <p
              id="quick-hours-hint"
              className={cx('quick-pay__hint', { 'is-error': hoursError.value })}
            >
              {hoursError.value ? t('guest.hoursError') : t('guest.hoursHint')}
            </p>
            <button
              type="button"
              aria-expanded={loadingOpen.value}
              aria-controls="quick-loading"
              onClick={() => {
                loadingOpen.value = !loadingOpen.value
              }}
              className="quick-pay__link quick-pay__loading-toggle"
            >
              {loadingOpen.value ? t('guest.loading.hide') : t('guest.loading.show')}
            </button>
            {Boolean(loadingOpen.value) && (
              <div id="quick-loading" className="quick-pay__loading">
                <div className="quick-pay__row">
                  <label htmlFor="quick-loading-hours" className="quick-pay__label">
                    {t('guest.loading.hours')}
                  </label>
                  <span className="quick-pay__value">
                    <input
                      id="quick-loading-hours"
                      value={loadingText.value ?? ''}
                      onChange={(event) => {
                        loadingText.value = event.target.value
                      }}
                      inputMode="decimal"
                      autoComplete="off"
                      enterKeyHint="done"
                      aria-describedby="quick-loading-hint"
                      onBlur={commitLoading}
                      onKeyDown={blurOnEnter}
                      className={cx('quick-pay__input', { 'is-error': loadingError.value })}
                      style={{ width: `${Math.max(loadingText.value.length, 2) + 1}ch` }}
                    />
                    <small>{t('guest.hoursUnit')}</small>
                  </span>
                </div>
                <div
                  role="radiogroup"
                  aria-label={t('guest.loading.rate')}
                  className="quick-pay__chips"
                >
                  {each(QUICK_LOADING.optionsBp, (bp) => (
                    <button
                      key={bp}
                      type="button"
                      role="radio"
                      aria-checked={state.value.loadingBp === bp}
                      onClick={() => chooseLoadingBp(bp)}
                      className={cx({ 'is-selected': state.value.loadingBp === bp })}
                    >
                      {t('guest.loading.plusPercent', { percent: bp / 100 })}
                    </button>
                  ))}
                </div>
                <p
                  id="quick-loading-hint"
                  className={cx('quick-pay__hint', { 'is-error': loadingError.value })}
                >
                  {loadingError.value ? t('guest.hoursError') : t('guest.loading.hint')}
                </p>
              </div>
            )}
          </div>
          <div className="quick-pay__field">
            <div className="quick-pay__row">
              <label htmlFor="quick-rent" className="quick-pay__label">
                {t('guest.rentPerWeek')}
              </label>
              <span className="quick-pay__value">
                A$
                <input
                  id="quick-rent"
                  value={rentText.value ?? ''}
                  onChange={(event) => {
                    rentText.value = event.target.value
                  }}
                  inputMode="decimal"
                  autoComplete="off"
                  enterKeyHint="done"
                  aria-invalid={rentError.value}
                  aria-describedby="quick-rent-hint"
                  onBlur={commitRent}
                  onKeyDown={blurOnEnter}
                  className={cx('quick-pay__input', { 'is-error': rentError.value })}
                  style={{ width: `${Math.max(rentText.value.length, 2) + 1}ch` }}
                />
                <small>{t('guest.perWeek')}</small>
              </span>
            </div>
            <Slider
              ref={bind(rentSlider)}
              modelValue={state.value.rentCents}
              min={QUICK_RENT.minCents}
              max={QUICK_RENT.maxCents}
              step={QUICK_RENT.stepCents}
              barHeight="6px"
              buttonSize="26px"
              onUpdateModelValue={onRentSlide}
            />
            <p
              id="quick-rent-hint"
              className={cx('quick-pay__hint', { 'is-error': rentError.value })}
            >
              {rentError.value ? t('guest.rentError') : t('guest.costHint', { step: 'A$5' })}
            </p>
          </div>
          <div className="quick-pay__field">
            <div className="quick-pay__row">
              <label htmlFor="quick-living" className="quick-pay__label">
                {t('guest.livingPerWeek')}
              </label>
              <span className="quick-pay__value">
                A$
                <input
                  id="quick-living"
                  value={livingText.value ?? ''}
                  onChange={(event) => {
                    livingText.value = event.target.value
                  }}
                  inputMode="decimal"
                  autoComplete="off"
                  enterKeyHint="done"
                  aria-invalid={livingError.value}
                  aria-describedby="quick-living-hint"
                  onBlur={commitLiving}
                  onKeyDown={blurOnEnter}
                  className={cx('quick-pay__input', { 'is-error': livingError.value })}
                  style={{ width: `${Math.max(livingText.value.length, 2) + 1}ch` }}
                />
                <small>{t('guest.perWeek')}</small>
              </span>
            </div>
            <Slider
              ref={bind(livingSlider)}
              modelValue={state.value.livingCents}
              min={QUICK_LIVING.minCents}
              max={QUICK_LIVING.maxCents}
              step={QUICK_LIVING.stepCents}
              barHeight="6px"
              buttonSize="26px"
              onUpdateModelValue={onLivingSlide}
            />
            <p
              id="quick-living-hint"
              className={cx('quick-pay__hint', { 'is-error': livingError.value })}
            >
              {livingError.value ? t('guest.livingError') : t('guest.costHint', { step: 'A$5' })}
            </p>
          </div>
          <div aria-live="polite" className="quick-pay__result">
            <span className="quick-pay__result-label">{t('guest.estimatedGross')}</span>
            <strong className="quick-pay__amount">{formatMoney(planner.value.grossCents)}</strong>
            {!isDefault.value && (
              <button type="button" onClick={reset} className="quick-pay__reset">
                {t('common.reset')}
              </button>
            )}
          </div>
          <dl aria-label={t('guest.breakdown.aria')} className="quick-pay__breakdown">
            <div>
              <dt>{t('guest.breakdown.base')}</dt>
              <dd>{formatMoney(planner.value.baseCents)}</dd>
            </div>
            {planner.value.loadingCents > 0 && (
              <div>
                <dt>{t('guest.breakdown.loading')}</dt>
                <dd>+{formatMoney(planner.value.loadingCents)}</dd>
              </div>
            )}
            <div>
              <dt>{t('guest.breakdown.tax')}</dt>
              <dd>−{formatMoney(planner.value.taxCents)}</dd>
            </div>
            <div className="quick-pay__breakdown-total">
              <dt>{t('guest.breakdown.net')}</dt>
              <dd>{formatMoney(planner.value.netCents)}</dd>
            </div>
            <div className="quick-pay__breakdown-super">
              <dt>{t('guest.breakdown.super')}</dt>
              <dd>{formatMoney(planner.value.superCents)}</dd>
            </div>
          </dl>
          <div aria-live="polite" className="quick-pay__result quick-pay__result--net">
            <span className="quick-pay__result-label">
              {remainingCents.value < 0 ? t('guest.weeklyShortfall') : t('guest.weeklyRemaining')}
            </span>
            <strong
              className={cx('quick-pay__amount--net', { 'is-negative': remainingCents.value < 0 })}
            >
              {formatMoney(Math.abs(remainingCents.value))}
            </strong>
            <span className="quick-pay__pretax">{t('life.planner.afterTaxTag')}</span>
            <p className="quick-pay__fine quick-pay__formula">
              {t('life.planner.formula', {
                net: formatMoney(planner.value.netCents),
                tax: formatMoney(planner.value.taxCents),
                rent: formatMoney(state.value.rentCents),
                living: formatMoney(state.value.livingCents),
              })}{' '}
              {Boolean(costsAreExample.value) && <>{t('guest.costExample')}</>}
            </p>
          </div>
          <dl className="quick-pay__projection">
            <div>
              <dt>{t('life.planner.netWeekly')}</dt>
              <dd className="quick-pay__net-weekly">{formatMoney(planner.value.netCents)}</dd>
            </div>
            <div>
              <dt>{t('life.planner.monthly')}</dt>
              <dd className={cx({ 'is-negative': planner.value.monthlyBalanceCents < 0 })}>
                {planner.value.monthlyBalanceCents < 0 ? '−' : ''}
                {formatMoney(Math.abs(planner.value.monthlyBalanceCents))}
              </dd>
            </div>
            <div>
              <dt>{t('life.planner.halfYear')}</dt>
              <dd className={cx({ 'is-negative': planner.value.halfYearBalanceCents < 0 })}>
                {planner.value.halfYearBalanceCents < 0 ? '−' : ''}
                {formatMoney(Math.abs(planner.value.halfYearBalanceCents))}
              </dd>
            </div>
          </dl>
          <p className="quick-pay__fine">{t('life.planner.taxFine')}</p>
          <div className="quick-pay__budget">
            <Button type="primary" plain block round icon="balance-o" onClick={useLivingBudget}>
              {t('guest.useLivingBudget', { amount: formatMoney(state.value.livingCents) })}
            </Button>
            {livingZeroHint.value ? (
              <p role="alert" className="quick-pay__hint is-error">
                {t('guest.livingZero')}
              </p>
            ) : (
              <p className="quick-pay__hint">{t('guest.useLivingBudgetHint')}</p>
            )}
          </div>
          <p className="quick-pay__fine">
            {t('guest.estimateFine', { items: excludesText.value })}
          </p>
          <p className="quick-pay__fine">
            {t('guest.minimumWageFine', {
              rate: `$${formatRate(unref(wage).hourlyCents)}`,
              date: unref(effectiveLabel),
              basis: t('guest.minimumWageBasis'),
            })}{' '}
            <a href={unref(wage).sourceUrl} target="_blank" rel="noopener">
              Fair Work
            </a>
            。
          </p>
        </div>
        {!props.embedded && (
          <>
            {!props.payReady ? (
              <Button
                type="primary"
                block
                round
                onClick={() => emit('start')}
                className="quick-pay__start"
              >
                {t('guest.startScheduling')}
              </Button>
            ) : (
              <button type="button" onClick={() => emit('start')} className="quick-pay__link">
                {t('guest.setupSchedule')}
              </button>
            )}
            {!props.payReady && (
              <button
                type="button"
                onClick={() => emit('import-payslip')}
                className="quick-pay__link"
              >
                {t('guest.importPayslip')}
              </button>
            )}
            {!props.inHome && (
              <p className="quick-pay__account">
                {t('guest.savePrompt')}{' '}
                <button
                  type="button"
                  onClick={() => emit('open-account')}
                  className="quick-pay__link quick-pay__link--inline"
                >
                  {t('guest.signUpFree')}
                </button>
              </p>
            )}
          </>
        )}
      </section>
    )
  },
  { name: 'QuickPayEstimator', props: { embedded: false, payReady: false, inHome: false } },
)
