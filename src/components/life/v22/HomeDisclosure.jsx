import { component, cx, shown, useId } from '../../../lib/component.js'
import { Glyph } from './Glyph.jsx'
import './HomeDisclosure.scoped.css'

export const HomeDisclosure = component(
  (props, { emit, slots }) => {
    const panel = 'today-' + useId()

    return () => (
      <section
        className={cx('et-section today-card', { 'is-closed': !props.fixed && !props.expanded })}
      >
        <div className="card-heading">
          {props.fixed ? (
            <h2>{props.title}</h2>
          ) : (
            <h2>
              <button
                type="button"
                aria-expanded={props.expanded}
                aria-controls={panel}
                onClick={() => emit('toggle')}
              >
                {Boolean(props.icon) && (
                  <span className="card-symbol">
                    <Glyph name={props.icon} size={22} />
                  </span>
                )}
                <span className="card-copy">
                  <span>{props.title}</span>
                  {Boolean(slots.summary && !props.expanded) && <small>{slots.summary?.()}</small>}
                </span>
                <Glyph name="right" size={18} className="chevron" />
              </button>
            </h2>
          )}
          {slots.action?.()}
        </div>
        {/* Preserve input drafts and the scroll anchor across disclosure changes. */}
        <div id={panel} className="card-panel" style={shown(props.fixed || props.expanded)}>
          {slots.default?.()}
        </div>
      </section>
    )
  },
  {
    name: 'HomeDisclosure',
    props: { title: undefined, icon: undefined, expanded: false, fixed: false },
  },
)
