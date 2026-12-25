import { component, cx, each } from '../lib/component.js'
import { computed, ref, watch } from '../lib/state.js'
import {
  Button,
  Cell,
  Field,
  Icon,
  Popup,
  Radio,
  RadioGroup,
  Switch,
  showToast,
} from '../ui/index.js'
import {
  VISA_GOALS,
  VISA_STAGES,
  createEmptyVisaJourney,
  normalizeVisaJourney,
  validateVisaJourney,
} from '../domain/visaJourney.js'
import { localizeMessage } from '../i18n/messages.js'
import { t } from '../i18n/index.js'
import './VisaJourneySetup.scoped.css'

export const VisaJourneySetup = component(
  (props, { emit }) => {
    // 集簽首次設定：先問目標，選二簽／三簽才問必要的簽證資料。不集簽時其他欄位不需要填。

    const step = ref('goal')
    const form = ref(createEmptyVisaJourney())
    const saving = ref(false)

    const goals = computed(() =>
      ['SECOND', 'THIRD', 'NONE'].map((id) => ({
        id,
        title: t(`visa.goals.${id}`),
        detail: t(`visa.goalDetails.${id}`),
      })),
    )

    watch(
      () => props.show,
      (show) => {
        if (!show) return
        form.value = normalizeVisaJourney(props.settings ?? createEmptyVisaJourney())
        step.value = 'goal'
      },
      { immediate: true },
    )

    const goalInfo = computed(() =>
      form.value.goal && form.value.goal !== 'NONE' ? VISA_GOALS[form.value.goal] : null,
    )

    function chooseGoal(goal) {
      form.value.goal = goal
      if (goal === 'NONE') return
      // 二簽的工作要在第一簽期間完成、三簽在第二簽期間：預先選好對應階段，使用者可以改
      if (!form.value.stage) form.value.stage = VISA_GOALS[goal].priorStage
      if (!form.value.workStart) form.value.workStart = props.today
      step.value = 'details'
    }

    async function save() {
      const error = validateVisaJourney(form.value)
      if (error) return showToast(localizeMessage(error))
      saving.value = true
      try {
        await props.submit({ ...form.value })
      } catch (error) {
        showToast(localizeMessage(error?.message) || t('errors.saveFailed'))
      } finally {
        saving.value = false
      }
    }

    return () => (
      <Popup
        show={props.show}
        position="bottom"
        round
        closeable
        safeAreaInsetBottom
        onUpdateShow={(event) => emit('update:show', event)}
        className="visa-setup"
      >
        <div className="visa-setup__body">
          {step.value === 'goal' ? (
            <>
              <p className="visa-setup__eyebrow">Visa Journey</p>
              <h2>{t('visa.goalQuestion')}</h2>
              <div
                role="radiogroup"
                aria-label={t('visa.goalAria')}
                className="visa-setup__options"
              >
                {each(goals.value, (goal) => (
                  <button
                    key={goal.id}
                    type="button"
                    role="radio"
                    aria-checked={form.value.goal === goal.id}
                    aria-label={`${goal.title}：${goal.detail}`}
                    onClick={() => chooseGoal(goal.id)}
                    className={cx('visa-option', { 'is-selected': form.value.goal === goal.id })}
                  >
                    <strong>{goal.title}</strong>
                    <small>{goal.detail}</small>
                  </button>
                ))}
              </div>
              {form.value.goal === 'NONE' && (
                <Button
                  block
                  type="primary"
                  loading={saving.value}
                  onClick={save}
                  className="visa-setup__primary"
                >
                  {t('common.save')}
                </Button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  step.value = 'goal'
                }}
                className="visa-setup__back"
              >
                <Icon name="arrow-left" /> {t('visa.chooseAgain')}
              </button>
              <h2>
                {t('visa.basicInfo', {
                  goal: goalInfo.value ? t(`visa.goals.${goalInfo.value.id}`) : '',
                })}
              </h2>
              <p className="visa-setup__note">{t('visa.setupNote')}</p>
              <div className="visa-field">
                <span className="visa-field__label">{t('visa.subclass')}</span>
                <RadioGroup
                  modelValue={form.value.subclass}
                  onUpdateModelValue={(value) => {
                    form.value.subclass = value
                  }}
                  direction="horizontal"
                >
                  {(group) => (
                    <>
                      <Radio group={group} name="417">
                        417
                      </Radio>
                      <Radio group={group} name="462">
                        462
                      </Radio>
                    </>
                  )}
                </RadioGroup>
              </div>
              <div className="visa-field">
                <span className="visa-field__label">{t('visa.currentStage')}</span>
                <RadioGroup
                  modelValue={form.value.stage}
                  onUpdateModelValue={(value) => {
                    form.value.stage = value
                  }}
                  className="visa-field__stack"
                >
                  {(group) => (
                    <>
                      {each(VISA_STAGES, (stage) => (
                        <Radio group={group} key={stage.id} name={stage.id}>
                          {t(`visa.stages.${stage.id}`)}
                        </Radio>
                      ))}
                    </>
                  )}
                </RadioGroup>
              </div>
              <Field
                modelValue={form.value.stayUntil}
                onUpdateModelValue={(value) => {
                  form.value.stayUntil = value
                }}
                type="date"
                label="Stay until"
                labelWidth="8.5em"
                required
              />
              <Field
                modelValue={form.value.workStart}
                onUpdateModelValue={(value) => {
                  form.value.workStart = value
                }}
                type="date"
                label={t('visa.workStart')}
                labelWidth="8.5em"
                required
              />
              <p className="visa-setup__hint">{t('visa.workStartHint')}</p>
              <Cell
                center
                title={t('visa.alreadyStarted')}
                slots={{
                  'right-icon': () => (
                    <Switch
                      modelValue={form.value.started}
                      onUpdateModelValue={(value) => {
                        form.value.started = value
                      }}
                      size="22px"
                      aria-label={t('visa.alreadyStarted')}
                    />
                  ),
                }}
              />
              <p className="visa-setup__disclaimer">{t('visa.setupDisclaimer')}</p>
              <Button
                block
                type="primary"
                loading={saving.value}
                onClick={save}
                className="visa-setup__primary"
              >
                {t('visa.saveAndTrack')}
              </Button>
            </>
          )}
        </div>
      </Popup>
    )
  },
  {
    name: 'VisaJourneySetup',
    props: { show: false, settings: null, today: undefined, submit: undefined },
  },
)
