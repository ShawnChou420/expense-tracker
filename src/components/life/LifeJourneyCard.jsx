import { component } from '../../lib/component.js'
import { computed } from '../../lib/state.js'
import { Icon } from '../../ui/index.js'
import { getJourneyDay } from '../../domain/lifeJourney.js'
import { t } from '../../i18n/index.js'
import './LifeJourneyCard.scoped.css'

export const LifeJourneyCard = component(
  (props, { emit }) => {
    // My Australian Journey：在澳天數（抵澳日＝Day 1）、生活紀錄天數、存款目標進度。
    // 都是使用者自己的紀錄；沒設定的項目只顯示選填入口，不顯示虛構數字。

    const day = computed(() => getJourneyDay(props.journey?.arrivalDate, props.today))

    return () => (
      <section aria-labelledby="journey-card-title" className="journey-card">
        <div className="journey-card__head">
          <h2 id="journey-card-title">{t('life.journey.title')}</h2>
          <button
            type="button"
            aria-label={t('life.journey.edit')}
            onClick={() => emit('edit-journey')}
            className="journey-card__edit"
          >
            <Icon name={props.journey ? 'edit' : 'plus'} aria-hidden="true" />
          </button>
        </div>
        {day.value.status === 'unset' ? (
          <button
            type="button"
            onClick={() => emit('edit-journey')}
            className="journey-card__setup"
          >
            {t('life.journey.setArrival')}
          </button>
        ) : (
          <p className="journey-card__day">
            {day.value.status === 'in' ? (
              <>
                <strong>{t('life.dayN', { day: day.value.day })}</strong>
                <span>
                  {props.journey?.currentCity
                    ? t('life.journey.inCity', { city: props.journey.currentCity })
                    : t('life.journey.inAustralia')}
                </span>
              </>
            ) : (
              <>
                <strong>{t('life.journey.countdown', { days: day.value.daysUntil })}</strong>
                <span>{t('life.journey.beforeArrival')}</span>
              </>
            )}
          </p>
        )}
        <dl className="journey-card__stats">
          {props.recordDays !== null && (
            <div>
              <dt>{t('life.journey.recordDays')}</dt>
              <dd>{t('life.journey.days', { days: props.recordDays })}</dd>
            </div>
          )}
          {props.savingGoal && props.saving ? (
            <div className="journey-card__goal">
              <dt>{props.savingGoal.name}</dt>
              <dd>
                {props.money(props.saving.currentCents)} /{' '}
                {props.money(props.savingGoal.targetCents)}{' '}
                <span className="journey-card__percent">
                  {t('dashboard.percentDone', { percent: props.saving.percent })}
                </span>
              </dd>
              <div
                role="progressbar"
                aria-valuenow={props.saving.progressPercent}
                aria-valuemin="0"
                aria-valuemax="100"
                aria-label={props.savingGoal.name}
                className="journey-card__bar"
              >
                <i style={{ width: `${props.saving.progressPercent}%` }} />
              </div>
              <small>
                {t('dashboard.remaining', { amount: props.money(props.saving.remainingCents) })}
              </small>
            </div>
          ) : (
            <div>
              <dt>{t('life.journey.savingGoal')}</dt>
              <dd>
                <button
                  type="button"
                  onClick={() => emit('edit-goal')}
                  className="journey-card__link"
                >
                  {t('dashboard.setSavingGoal')}
                </button>
              </dd>
            </div>
          )}
        </dl>
      </section>
    )
  },
  {
    name: 'LifeJourneyCard',
    props: {
      journey: null,
      today: undefined,
      recordDays: null,
      savingGoal: null,
      saving: null,
      money: undefined,
    },
  },
)
