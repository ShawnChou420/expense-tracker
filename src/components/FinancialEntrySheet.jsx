import { bind, component, cx, each, prevent } from '../lib/component.js'
import { computed, ref, watch } from '../lib/state.js'
import { Button, CellGroup, Field, Icon, Popup, showConfirmDialog, showToast } from '../ui/index.js'
import { expenseCategoryLabel, incomeCategoryLabel } from '../i18n/labels.js'
import { formatLocalDate } from '../domain/date.js'
import {
  createFinancialEntry,
  ENTRY_TYPES,
  getForeignExpenseCategories,
  INCOME_CATEGORIES,
} from '../domain/finances.js'
import {
  convertToAudCents,
  FX_SOURCES,
  minorToMajor,
  normalizeFxRate,
  rateFromAudRates,
  toMinorUnits,
  TRANSACTION_CURRENCIES,
} from '../domain/fx.js'
import { formatAud } from '../domain/money.js'
import { financialEntryRepository } from '../repositories/appRepositories.js'
import { t } from '../i18n/index.js'
import './FinancialEntrySheet.scoped.css'

export const FinancialEntrySheet = component(
  (props, { emit }) => {
    // 通用手動交易表單：一般收入、資金移轉（financial_entry）。
    // 新增一律記澳幣；支出統一在支出頁的記帳表單（與日曆、Apple Pay 自動記帳同一種紀錄）。
    // 舊的外幣紀錄（外幣收入／外幣單次支出）仍可在這裡查看、修改與刪除。
    // 計算與驗證在 domain/finances.js、domain/fx.js。

    const today = () => formatLocalDate(new Date())
    const form = ref(emptyForm())
    const amountInput = ref(null)
    const saving = ref(false)

    function emptyForm(type = 'INCOME') {
      return {
        id: '',
        type,
        currency: type === 'EXPENSE' ? 'TWD' : 'AUD',
        amount: '',
        category: type === 'INCOME' ? 'SIDE_JOB' : type === 'TRANSFER' ? 'TRANSFER' : 'GROCERIES',
        date: today(),
        status: 'SETTLED',
        title: '',
        note: '',
        fxRate: '',
        fxRateDate: '',
        fxSource: '',
        createdAt: undefined,
      }
    }

    watch(
      () => props.show,
      (open) => {
        if (!open) return
        const entry = props.entry
        form.value = entry
          ? {
              ...emptyForm(entry.type),
              ...entry,
              amount: String(minorToMajor(entry.amountMinor, entry.currency)),
              fxRate: entry.fxRate || '',
              fxRateDate: entry.fxRateDate || '',
              fxSource: entry.fxSource || '',
            }
          : { ...emptyForm(newEntryType(props.defaultType)), date: props.defaultDate || today() }
        if (!entry && form.value.currency !== 'AUD') useTodayRate(true)
      },
      { immediate: true },
    )

    /** 新增時不再提供外幣支出：支出請用支出頁的記帳表單 */
    function newEntryType(/** @type {string} */ type) {
      return type === ENTRY_TYPES.TRANSFER ? ENTRY_TYPES.TRANSFER : ENTRY_TYPES.INCOME
    }
    /** 編輯舊的外幣紀錄或外幣支出時，才顯示幣別、匯率與外幣支出類型 */
    const legacyForeign = computed(
      () =>
        Boolean(props.entry) &&
        (props.entry.currency !== 'AUD' || props.entry.type === ENTRY_TYPES.EXPENSE),
    )
    const types = computed(() => [
      { id: ENTRY_TYPES.INCOME, label: t('finances.typeIncome') },
      ...(props.entry?.type === ENTRY_TYPES.EXPENSE
        ? [{ id: ENTRY_TYPES.EXPENSE, label: t('finances.typeExpense') }]
        : []),
      { id: ENTRY_TYPES.TRANSFER, label: t('finances.typeTransfer') },
    ])
    const currencies = computed(() =>
      TRANSACTION_CURRENCIES.filter(
        (currency) => form.value.type !== ENTRY_TYPES.EXPENSE || currency.code !== 'AUD',
      ),
    )
    const categories = computed(() =>
      form.value.type === ENTRY_TYPES.INCOME
        ? INCOME_CATEGORIES.map((item) => ({
            id: item.id,
            label: incomeCategoryLabel(item.id, item.label),
          }))
        : form.value.type === ENTRY_TYPES.EXPENSE
          ? getForeignExpenseCategories().map((item) => ({
              id: item.id,
              label: expenseCategoryLabel(item.id, item.label),
            }))
          : [],
    )

    function selectType(type) {
      if (form.value.type === type) return
      const next = emptyForm(type)
      form.value = { ...next, id: form.value.id, amount: form.value.amount, date: form.value.date }
      if (type !== ENTRY_TYPES.EXPENSE && form.value.currency === 'AUD') clearRate()
    }
    function selectCurrency(code) {
      form.value.currency = code
      clearRate()
      if (code !== 'AUD') useTodayRate(true)
    }
    function clearRate() {
      form.value.fxRate = ''
      form.value.fxRateDate = ''
      form.value.fxSource = ''
    }

    const autoRate = computed(() => rateFromAudRates(form.value.currency, props.exchangeRates))
    /** @param {boolean} [silent] 切換幣別時自動帶入；取不到匯率時不提示 */
    function useTodayRate(silent = false) {
      if (!autoRate.value) {
        if (!silent) showToast(t('finances.fxUnavailable'))
        return
      }
      form.value.fxRate = autoRate.value
      form.value.fxRateDate = today()
      form.value.fxSource = FX_SOURCES.OPEN_ER_API
    }
    function onRateInput() {
      // 手動修改匯率 → 來源改為手動、日期為交易日
      form.value.fxSource = FX_SOURCES.MANUAL
      form.value.fxRateDate = form.value.date
    }

    const amountMinor = computed(() => toMinorUnits(form.value.amount, form.value.currency))
    const rateInvalid = computed(
      () =>
        form.value.currency !== 'AUD' &&
        form.value.fxRate !== '' &&
        !normalizeFxRate(form.value.fxRate),
    )
    const convertedPreview = computed(() => {
      if (form.value.currency === 'AUD' || !amountMinor.value) return ''
      const cents = convertToAudCents(amountMinor.value, form.value.fxRate)
      return cents === null ? '' : t('finances.fxConverted', { amount: formatAud(cents) })
    })
    const statusOptions = computed(() => [
      {
        id: 'SETTLED',
        label:
          form.value.type === ENTRY_TYPES.EXPENSE
            ? t('finances.statusPaid')
            : t('finances.statusSettled'),
      },
      { id: 'PLANNED', label: t('finances.statusPlanned') },
    ])
    const hint = computed(() => {
      if (form.value.type === ENTRY_TYPES.TRANSFER) return t('finances.transferHint')
      if (form.value.type === ENTRY_TYPES.EXPENSE) return t('finances.foreignExpenseHint')
      if (form.value.category === 'INVESTMENT_GAIN') return t('finances.investmentGainHint')
      if (form.value.category === 'REFUND') return t('finances.refundHint')
      return t('finances.incomeHint')
    })
    const currencySymbol = computed(
      () => TRANSACTION_CURRENCIES.find((item) => item.code === form.value.currency)?.symbol ?? '',
    )

    function close() {
      emit('update:show', false)
    }

    async function save() {
      if (saving.value) return
      if (rateInvalid.value) {
        showToast(t('finances.errors.fxRate'))
        return
      }
      let entry
      try {
        entry = createFinancialEntry({
          ...form.value,
          id: form.value.id || undefined,
          amountMinor: amountMinor.value,
          status: form.value.type === ENTRY_TYPES.TRANSFER ? 'SETTLED' : form.value.status,
        })
      } catch (error) {
        showToast(t(/** @type {Error} */ (error).message))
        return
      }
      saving.value = true
      try {
        const saved = await financialEntryRepository.save(entry)
        showToast(t('finances.saved'))
        emit('saved', saved)
        close()
      } catch (error) {
        showToast(/** @type {Error} */ (error).message)
      } finally {
        saving.value = false
      }
    }

    async function remove() {
      if (!form.value.id) return
      try {
        await showConfirmDialog({ message: t('finances.deleteConfirm') })
      } catch {
        return
      }
      try {
        await financialEntryRepository.remove(form.value.id)
        showToast(t('finances.deleted'))
        emit('saved', null)
        close()
      } catch (error) {
        showToast(/** @type {Error} */ (error).message)
      }
    }

    function focusAmount() {
      if (!props.entry) amountInput.value?.focus()
    }

    return () => (
      <Popup
        show={props.show}
        position="bottom"
        round
        safeAreaInsetBottom
        onUpdateShow={(event) => emit('update:show', event)}
        onOpened={focusAmount}
      >
        <form data-testid="financial-entry-sheet" onSubmit={prevent(save)} className="entry-sheet">
          <div className="entry-sheet__header">
            <h2>{props.entry ? t('finances.editEntry') : t('finances.addEntry')}</h2>
            <button type="button" aria-label={t('common.close')} onClick={close}>
              <Icon name="cross" />
            </button>
          </div>
          <div className="entry-sheet__scroll">
            <div role="group" aria-label={t('finances.typeAria')} className="segmented">
              {each(types.value, (type) => (
                <button
                  key={type.id}
                  type="button"
                  aria-pressed={form.value.type === type.id}
                  onClick={() => selectType(type.id)}
                  className={cx({ selected: form.value.type === type.id })}
                >
                  {type.label}
                </button>
              ))}
            </div>
            {Boolean(legacyForeign.value) && (
              <div role="group" aria-label={t('finances.currencyAria')} className="currency-row">
                {each(currencies.value, (currency) => (
                  <button
                    key={currency.code}
                    type="button"
                    aria-pressed={form.value.currency === currency.code}
                    onClick={() => selectCurrency(currency.code)}
                    className={cx({ selected: form.value.currency === currency.code })}
                  >
                    {currency.code}
                  </button>
                ))}
              </div>
            )}
            <label className="amount-hero">
              <span className="amount-hero__currency">
                {form.value.currency} {currencySymbol.value}
              </span>
              <input
                ref={bind(amountInput)}
                value={form.value.amount ?? ''}
                onChange={(event) => {
                  form.value.amount = event.target.value
                }}
                type="text"
                inputMode="decimal"
                enterKeyHint="done"
                placeholder="0.00"
                aria-label={t('finances.amountAria')}
                autoComplete="off"
                className="amount-hero__input"
              />
            </label>
            {form.value.currency !== 'AUD' && (
              <div className="fx-box">
                <div className="fx-box__row">
                  <label htmlFor="entry-fx-rate" className="fx-box__label">
                    {t('finances.fxRateLabel', { currency: form.value.currency })}
                  </label>
                  <button type="button" onClick={() => useTodayRate()} className="fx-box__auto">
                    {t('finances.useTodayRate')}
                  </button>
                </div>
                <input
                  id="entry-fx-rate"
                  value={form.value.fxRate ?? ''}
                  onChange={(event) => {
                    form.value.fxRate = event.target.value
                    onRateInput(event)
                  }}
                  type="text"
                  inputMode="decimal"
                  placeholder={t('finances.fxRate')}
                  autoComplete="off"
                  className={cx('fx-box__input', { invalid: rateInvalid.value })}
                />
                {convertedPreview.value ? (
                  <p className="fx-box__preview">{convertedPreview.value}</p>
                ) : (
                  <p className="fx-box__hint">{t('finances.fxNoRate')}</p>
                )}
                {Boolean(
                  form.value.fxSource === 'OPEN_ER_API' &&
                  form.value.fxRateDate &&
                  form.value.fxRateDate !== form.value.date,
                ) && (
                  <p className="fx-box__hint">
                    {t('finances.fxAutoDate', { date: form.value.fxRateDate })}
                  </p>
                )}
              </div>
            )}
            {Boolean(categories.value.length) && (
              <>
                <p className="field-label">{t('finances.category')}</p>
                <div className="chips">
                  {each(categories.value, (category) => (
                    <button
                      key={category.id}
                      type="button"
                      aria-pressed={form.value.category === category.id}
                      onClick={() => {
                        form.value.category = category.id
                      }}
                      className={cx({ selected: form.value.category === category.id })}
                    >
                      {category.label}
                    </button>
                  ))}
                </div>
              </>
            )}
            <p className="form-hint">{hint.value}</p>
            {form.value.type !== 'TRANSFER' && (
              <>
                <div
                  role="group"
                  aria-label={t('finances.statusAria')}
                  className="segmented segmented--two"
                >
                  {each(statusOptions.value, (status) => (
                    <button
                      key={status.id}
                      type="button"
                      aria-pressed={form.value.status === status.id}
                      onClick={() => {
                        form.value.status = status.id
                      }}
                      className={cx({ selected: form.value.status === status.id })}
                    >
                      {status.label}
                    </button>
                  ))}
                </div>
              </>
            )}
            <CellGroup inset className="form-fields">
              <Field
                modelValue={form.value.date}
                onUpdateModelValue={(value) => {
                  form.value.date = value
                }}
                label={t('common.date')}
                type="date"
                required
              />
              <Field
                modelValue={form.value.title}
                onUpdateModelValue={(value) => {
                  form.value.title = value
                }}
                label={t('finances.titleLabel')}
                placeholder={t('finances.titlePlaceholder')}
                maxlength="120"
                clearable
              />
              <Field
                modelValue={form.value.note}
                onUpdateModelValue={(value) => {
                  form.value.note = value
                }}
                label={t('common.note')}
                type="textarea"
                rows={2}
                autosize
                maxlength="500"
                placeholder={t('common.optional')}
              />
            </CellGroup>
          </div>
          <div className="entry-sheet__footer">
            {Boolean(props.entry) && (
              <Button plain type="danger" nativeType="button" onClick={remove}>
                {t('common.delete')}
              </Button>
            )}
            <Button type="primary" block nativeType="submit" loading={saving.value}>
              {t('finances.save')}
            </Button>
          </div>
        </form>
      </Popup>
    )
  },
  {
    name: 'FinancialEntrySheet',
    props: { show: false, entry: null, defaultType: 'INCOME', defaultDate: '', exchangeRates: {} },
  },
)
