import { component, each } from '../../lib/component.js'
import { computed, ref } from '../../lib/state.js'
import { Button } from '../../ui/index.js'
import { SAVING_GOAL_PRESETS, projectSavingGoal } from '../../domain/guestPlanner.js'
import { dollarsToCents } from '../../domain/money.js'
import { formatFullDate } from '../../i18n/format.js'
import { t } from '../../i18n/index.js'
import './SavingGoalPlanner.scoped.css'

export const SavingGoalPlanner = component(
  (props, { emit }) => {
    // 訪客的存款目標試算：選預設目標或自訂，輸入目標與現有存款，用每週預估結餘推算達成日期。
    // 按「儲存」後存進這台裝置（與首頁存款目標同一格式，登入時可匯入）；不是正式紀錄。

    // 已儲存的目標：名稱與某個預設目標相同時選回那個預設，否則是自訂
    const presetId = ref(
      props.goal
        ? (SAVING_GOAL_PRESETS.find(
            (item) =>
              item.id !== 'custom' && t(`life.goal.presets.${item.id}`) === props.goal?.name,
          )?.id ?? 'custom')
        : 'car',
    )
    const name = ref(props.goal?.name ?? '')
    const targetText = ref(
      props.goal
        ? (props.goal.targetCents / 100).toFixed(0)
        : String(SAVING_GOAL_PRESETS[0].targetCents / 100),
    )
    const currentText = ref(props.goal ? (props.goal.initialCents / 100).toFixed(0) : '0')
    const nameError = ref(false)

    function choosePreset(/** @type {string} */ id) {
      presetId.value = id
      const preset = SAVING_GOAL_PRESETS.find((item) => item.id === id)
      if (preset && preset.targetCents > 0) targetText.value = String(preset.targetCents / 100)
      name.value = id === 'custom' ? '' : t(`life.goal.presets.${id}`)
      nameError.value = false
    }
    if (!props.goal) name.value = t('life.goal.presets.car')

    const targetCents = computed(() => dollarsToCents(targetText.value) ?? 0)
    const currentCents = computed(() => dollarsToCents(currentText.value) ?? 0)
    const projection = computed(() =>
      projectSavingGoal(
        {
          targetCents: targetCents.value,
          currentCents: currentCents.value,
          weeklySavingCents: props.weeklyBalanceCents,
        },
        props.today,
      ),
    )
    const dirty = computed(
      () =>
        !props.goal ||
        props.goal.name !== name.value.trim() ||
        props.goal.targetCents !== targetCents.value ||
        props.goal.initialCents !== currentCents.value,
    )

    function save() {
      nameError.value = !name.value.trim()
      if (nameError.value || projection.value.status === 'invalid') return
      emit('save', {
        name: name.value.trim(),
        targetCents: targetCents.value,
        initialCents: currentCents.value,
        startDate: props.goal?.startDate ?? props.today,
        endDate: null,
      })
    }

    return () => (
      <section aria-labelledby="goal-planner-title" className="goal-planner">
        <h2 id="goal-planner-title">{t('life.goal.title')}</h2>
        <div role="group" aria-label={t('life.goal.presetsAria')} className="goal-planner__presets">
          {each(SAVING_GOAL_PRESETS, (preset) => (
            <button
              key={preset.id}
              type="button"
              aria-pressed={presetId.value === preset.id}
              onClick={() => choosePreset(preset.id)}
              className="goal-planner__chip"
            >
              {t(`life.goal.presets.${preset.id}`)}
            </button>
          ))}
        </div>
        <label className="goal-planner__field">
          <span>{t('life.goal.name')}</span>
          <input
            value={name.value ?? ''}
            onChange={(event) => {
              name.value = event.target.value
            }}
            type="text"
            maxLength={60}
            aria-invalid={nameError.value}
            className="goal-planner__input"
          />
        </label>
        <div className="goal-planner__row">
          <label className="goal-planner__field">
            <span>{t('life.goal.target')}</span>
            <input
              value={targetText.value ?? ''}
              onChange={(event) => {
                targetText.value = event.target.value
              }}
              inputMode="decimal"
              className="goal-planner__input"
            />
          </label>
          <label className="goal-planner__field">
            <span>{t('life.goal.current')}</span>
            <input
              value={currentText.value ?? ''}
              onChange={(event) => {
                currentText.value = event.target.value
              }}
              inputMode="decimal"
              className="goal-planner__input"
            />
          </label>
        </div>
        <p className="goal-planner__weekly">
          {t('life.goal.weeklySaving', { amount: props.formatMoney(props.weeklyBalanceCents) })}
        </p>
        <div aria-live="polite" className="goal-planner__result">
          {projection.value.status === 'on-track' ? (
            <>
              <strong>
                {projection.value.date
                  ? t('life.goal.eta', { date: formatFullDate(projection.value.date) })
                  : t('life.goal.tooLong')}
              </strong>
              <span>
                {t('life.goal.weeks', {
                  weeks: projection.value.weeks,
                  amount: props.formatMoney(projection.value.remainingCents),
                })}
              </span>
            </>
          ) : projection.value.status === 'reached' ? (
            <>
              <strong className="is-positive">{t('life.goal.reached')}</strong>
            </>
          ) : projection.value.status === 'no-surplus' ? (
            <>
              <strong className="is-warning">{t('life.goal.noSurplus')}</strong>
              <span>{t('life.goal.noSurplusHint')}</span>
            </>
          ) : (
            <>
              <span>{t('life.goal.invalid')}</span>
            </>
          )}
          {projection.value.status !== 'invalid' && (
            <div
              role="progressbar"
              aria-valuenow={projection.value.percent}
              aria-valuemin="0"
              aria-valuemax="100"
              aria-label={t('life.goal.progressAria')}
              className="goal-planner__bar"
            >
              <i style={{ width: `${projection.value.percent}%` }} />
            </div>
          )}
        </div>
        <Button
          type="primary"
          plain
          round
          block
          disabled={!dirty.value || projection.value.status === 'invalid'}
          onClick={save}
        >
          {props.goal && !dirty.value ? t('life.goal.savedOnDevice') : t('life.goal.save')}
        </Button>
      </section>
    )
  },
  {
    name: 'SavingGoalPlanner',
    props: { today: undefined, weeklyBalanceCents: undefined, goal: null, formatMoney: undefined },
  },
)
