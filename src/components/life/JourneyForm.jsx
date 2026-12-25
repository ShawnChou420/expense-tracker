import { component, each, prevent } from '../../lib/component.js'
import { ref } from '../../lib/state.js'
import { Button } from '../../ui/index.js'
import { JOURNEY_GOALS, MAX_CITY_LENGTH, normalizeJourney } from '../../domain/lifeJourney.js'
import { t } from '../../i18n/index.js'
import './JourneyForm.scoped.css'

export const JourneyForm = component(
  (props, { emit }) => {
    // 澳洲旅程設定（選填）：抵澳日期、目前城市、預計離澳日期、生活目標。不需要 GPS，全部可留白。

    const arrivalDate = ref(props.initial?.arrivalDate ?? '')
    const departureDate = ref(props.initial?.departureDate ?? '')
    const currentCity = ref(props.initial?.currentCity ?? '')
    const goals = ref(/** @type {string[]} */ ([...(props.initial?.goals ?? [])]))
    const dateError = ref(false)

    function toggleGoal(/** @type {string} */ goal) {
      goals.value = goals.value.includes(goal)
        ? goals.value.filter((item) => item !== goal)
        : [...goals.value, goal]
    }
    function submit() {
      dateError.value = Boolean(
        arrivalDate.value && departureDate.value && departureDate.value < arrivalDate.value,
      )
      if (dateError.value) return
      emit(
        'save',
        normalizeJourney({
          arrivalDate: arrivalDate.value,
          departureDate: departureDate.value,
          currentCity: currentCity.value,
          goals: goals.value,
        }),
      )
    }

    return () => (
      <form onSubmit={prevent(submit)} className="journey-form">
        <div className="journey-form__dates">
          <label className="journey-form__field">
            <span>{t('life.journey.arrivalDate')}</span>
            <input
              value={arrivalDate.value ?? ''}
              onChange={(event) => {
                arrivalDate.value = event.target.value
              }}
              type="date"
              className="journey-form__input"
            />
          </label>
          <label className="journey-form__field">
            <span>{t('life.journey.departureDate')}</span>
            <input
              value={departureDate.value ?? ''}
              onChange={(event) => {
                departureDate.value = event.target.value
              }}
              type="date"
              aria-invalid={dateError.value}
              className="journey-form__input"
            />
          </label>
        </div>
        {Boolean(dateError.value) && (
          <p role="alert" className="journey-form__error">
            {t('life.journey.dateError')}
          </p>
        )}
        <label className="journey-form__field">
          <span>{t('life.journey.city')}</span>
          <input
            value={currentCity.value ?? ''}
            onChange={(event) => {
              currentCity.value = event.target.value
            }}
            type="text"
            maxLength={MAX_CITY_LENGTH}
            placeholder={t('life.journey.cityPlaceholder')}
            autoComplete="address-level2"
            className="journey-form__input"
          />
        </label>
        <fieldset className="journey-form__goals">
          <legend>{t('life.journey.goals')}</legend>
          {each(JOURNEY_GOALS, (goal) => (
            <button
              key={goal}
              type="button"
              aria-pressed={goals.value.includes(goal)}
              onClick={() => toggleGoal(goal)}
              className="journey-form__chip"
            >
              {t(`life.journey.goal.${goal}`)}
            </button>
          ))}
        </fieldset>
        <p className="journey-form__note">{t('life.journey.optionalNote')}</p>
        <div className="journey-form__actions">
          <Button type="primary" round block nativeType="submit" loading={props.saving}>
            {t('common.save')}
          </Button>
          <button type="button" onClick={() => emit('cancel')} className="journey-form__cancel">
            {t('common.cancel')}
          </button>
        </div>
      </form>
    )
  },
  { name: 'JourneyForm', props: { initial: null, saving: false } },
)
