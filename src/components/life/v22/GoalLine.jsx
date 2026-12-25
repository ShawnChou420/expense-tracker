import { component, cx, each } from '../../../lib/component.js'
import { w } from './words.js'
import { Glyph } from './Glyph.jsx'
import './GoalLine.scoped.css'

export const GoalLine = component(
  (props, { emit }) => {
    return () => (
      <button
        onClick={() => emit('open')}
        className={cx('et-section et-goal', { embedded: props.embedded })}
      >
        <svg
          viewBox="0 0 170 80"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          strokeLinejoin="round"
          className="et-summit"
        >
          <path
            d="m1 77 31-23 7 2 37-45 19 24 9-5 13 17 6-4 46 34H1Z"
            fill="currentColor"
            opacity=".13"
          />
          <path d="m1 77 31-23 7 2 37-45 19 24 9-5 13 17 6-4 46 34M35 61l41-50-11 32-15 13m45-21 15 20m-9-12 23 18M76 11V1l17 4-17 3M58 33l11-5 3 5 4-6 10 6m-18 3-8 14-23 19m27-10 9-16m-4 27 7-20m19-7-11-8 6 12m-11-5 5 20m32-10 10 12" />
          {each(5, (i) => (
            <path
              key={i}
              d={'M' + (3 * i + 8) + ' ' + (78 - i * 2) + 'q36-9 71-4t65 -1'}
              opacity=".5"
            />
          ))}
        </svg>
        {!props.embedded && (
          <span className="et-goal-title">
            <Glyph name="goal" size={21} />
            {w('goal')} <Glyph name="right" size={17} />
          </span>
        )}
        <b>{props.hidden && props.goal.name ? w('private') : props.goal.name || w('newGoal')}</b>
        <span className="et-goal-figures">
          {w('savings')} · {props.money(props.goal.balance)}{' '}
          {Boolean(props.goal.target) && <small>/ {props.money(props.goal.target)}</small>}
        </span>
        {Boolean(props.goal.target) && (
          <span className="et-progress">
            <span className="et-track">
              <i
                style={{ width: (props.hidden ? 0 : Math.min(100, props.goal.percent || 0)) + '%' }}
              />
            </span>
            <b>{props.hidden ? '••' : (props.goal.percent ?? 0) + '%'}</b>
          </span>
        )}
        {Boolean(props.embedded) && (
          <span className="et-link manage">
            {w('goals')}
            <Glyph name="right" size={16} />
          </span>
        )}
      </button>
    )
  },
  {
    name: 'GoalLine',
    props: { goal: undefined, money: undefined, hidden: false, embedded: false },
  },
)
