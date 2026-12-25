import { component, cx, each } from '../../../lib/component.js'
import { w } from './words.js'
import { Glyph } from './Glyph.jsx'

export const BottomNav = component(
  (props, { emit }) => {
    return () => (
      <nav aria-label={w('dashboard')} className="et-nav">
        <div className="et-nav-content">
          <span className="et-nav-brand">
            <img src="/waypoint.svg" alt="" width="34" height="34" /> Expense Tracker
          </span>
          {each(['dashboard', 'finances', 'add', 'journey', 'more'], (item) => (
            <button
              key={item}
              type="button"
              data-nav={item}
              aria-label={w(item)}
              aria-current={props.selected === item ? 'page' : undefined}
              onClick={() => emit('go', item)}
              className={cx([
                'van-tabbar-item',
                {
                  'et-nav-add': item === 'add',
                  'van-tabbar-item--active': props.selected === item,
                },
              ])}
            >
              <span className="et-nav-symbol">
                <Glyph name={item} size={item === 'add' ? 27 : 24} />
              </span>
              <span className="et-nav-label">{w(item)}</span>
            </button>
          ))}
        </div>
      </nav>
    )
  },
  { name: 'BottomNav', props: ['selected'] },
)
