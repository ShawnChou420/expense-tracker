import { component, cx } from '../../lib/component.js'
import './StatCard.scoped.css'

export const StatCard = component(
  (props, { emit, slots }) => {
    // 小數字卡：標題、主要數字、補充說明。傳入 clickable 時整張卡可點擊。

    return () => {
      const Root = props.clickable ? 'button' : 'div'
      return (
        <Root
          type={props.clickable ? 'button' : undefined}
          onClick={() => props.clickable && emit('click')}
          className={cx('stat-card app-page__card', [
            `stat-card--${props.tone}`,
            { 'stat-card--clickable': props.clickable },
          ])}
        >
          <span className="stat-card__label">
            {props.label}
            {Boolean(props.badge) && <em className="stat-card__badge">{props.badge}</em>}
          </span>
          <strong className="stat-card__value">{props.value}</strong>
          {Boolean(props.hint) && <small className="stat-card__hint">{props.hint}</small>}
          {slots.default?.()}
        </Root>
      )
    }
  },
  {
    name: 'StatCard',
    props: {
      label: undefined,
      value: undefined,
      hint: '',
      badge: '',
      tone: 'default',
      clickable: false,
    },
  },
)
