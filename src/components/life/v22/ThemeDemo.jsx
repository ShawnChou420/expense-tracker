import { component, each } from '../../../lib/component.js'
import { ref, unref } from '../../../lib/state.js'
import { w } from './words.js'
import { LifeBoard } from './LifeBoard.jsx'
import { previewData } from './previewData.js'
import './ThemeDemo.scoped.css'

export const ThemeDemo = component(
  (props) => {
    const sample = previewData()
    const screen = ref('dashboard')

    return () => (
      <section className="demo">
        <div className="demo-head">
          <small>{w('example')}</small>
          <div className="et-toggle">
            {each(['dashboard', 'finances', 'journey'], (page) => (
              <button
                key={page}
                aria-pressed={screen.value === page}
                onClick={() => {
                  screen.value = page
                }}
              >
                {w(page)}
              </button>
            ))}
          </div>
        </div>
        <div
          data-theme={props.variant}
          tabIndex={0}
          role="region"
          aria-label={w('preview') + ' · ' + w('example')}
          className="sample"
        >
          <LifeBoard
            variant={props.variant}
            model={unref(sample)}
            view={screen.value}
            preview
            inert
          />
        </div>
      </section>
    )
  },
  { name: 'ThemeDemo', props: ['variant'] },
)
