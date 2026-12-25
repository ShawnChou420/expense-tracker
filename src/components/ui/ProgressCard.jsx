import { component, cx } from '../../lib/component.js'
import { computed } from '../../lib/state.js'
import './ProgressCard.scoped.css'

export const ProgressCard = component(
  (props, { slots }) => {
    // 進度卡：標題、目前值／目標、圓角進度條、左右兩個補充數字；右上角可放動作（slot: action）。

    const width = computed(() => `${Math.max(0, Math.min(100, props.percent))}%`)

    return () => (
      <section className={cx('progress-card app-page__card', `progress-card--${props.tone}`)}>
        <div className="progress-card__head">
          <div className="progress-card__titles">
            <h2>
              {props.title}
              {Boolean(props.badge) && <em className="progress-card__badge">{props.badge}</em>}
            </h2>
            {Boolean(props.subtitle) && <p>{props.subtitle}</p>}
          </div>
          {slots.action?.()}
        </div>
        {slots.empty?.() ?? (
          <>
            <div className="progress-card__numbers">
              <strong>{props.current}</strong>
              {Boolean(props.target) && <span>/ {props.target}</span>}
            </div>
            <div
              role="progressbar"
              aria-label={props.title}
              aria-valuenow={Math.round(props.percent)}
              aria-valuemin="0"
              aria-valuemax="100"
              className="progress-card__track"
            >
              <div className="progress-card__bar" style={{ width: width.value }} />
            </div>
            {Boolean(props.footLeft || props.footRight) && (
              <div className="progress-card__foot">
                <span>{props.footLeft}</span>
                <strong>{props.footRight}</strong>
              </div>
            )}
          </>
        )}
        {slots.default?.()}
      </section>
    )
  },
  {
    name: 'ProgressCard',
    props: {
      title: undefined,
      subtitle: '',
      badge: '',
      current: '',
      target: '',
      percent: 0,
      footLeft: '',
      footRight: '',
      tone: 'primary',
    },
  },
)
