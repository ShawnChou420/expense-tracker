import { component, each } from '../../../lib/component.js'
import { computed, ref } from '../../../lib/state.js'
import { Icon } from '../../../ui/index.js'
import { authToken } from '../../../services/authSession.js'
import {
  catalog,
  personalTheme,
  chooseTheme,
  loadPreferences,
  preferenceError,
} from '../../../services/lifePreferences.js'
import { w } from './words.js'
import { Scene } from './Scene.jsx'
import { ThemeDemo } from './ThemeDemo.jsx'
import './ThemePicker.scoped.css'

export const ThemePicker = component(
  (props, { emit }) => {
    const selected = ref(personalTheme.value)
    const version = ref(catalog.value.revision)
    const missing = computed(
      () => selected.value && !catalog.value.items.some((item) => item.id === selected.value),
    )
    const current = computed(() =>
      missing.value || !selected.value ? catalog.value.defaultId : selected.value,
    )
    const busy = ref(false),
      error = ref('')
    async function submit(reload = false) {
      if (busy.value) return
      busy.value = true
      emit('busy', true)
      error.value = ''
      try {
        if (reload) {
          if (!(await loadPreferences())) throw Error()
          selected.value = personalTheme.value
          version.value = catalog.value.revision
        } else {
          await chooseTheme(selected.value, version.value)
          emit('saved')
        }
      } catch (err) {
        error.value = err.status === 409 ? 'changed' : 'fail'
      } finally {
        busy.value = false
        emit('busy', false)
      }
    }

    return () => (
      <div className="et-stack">
        <p className="et-note">
          {w(authToken.value ? 'themeSync' : 'themeGuest')} {w('previewNote')}
        </p>
        {Boolean(missing.value) && <p className="et-note">{w('delisted')}</p>}
        <div className="swatches">
          {each(catalog.value.items, (item) => (
            <button
              key={item.id}
              data-choice={item.id}
              aria-pressed={selected.value === item.id}
              disabled={busy.value}
              onClick={() => {
                selected.value = item.id
              }}
            >
              <Scene small forceDay variant={item.id} data-theme={item.id} />
              <b>{w(item.id)}</b>
            </button>
          ))}
          <button
            aria-pressed={!selected.value}
            disabled={busy.value}
            onClick={() => {
              selected.value = null
            }}
          >
            <Icon name="replay" size="21" />
            <b>{w('default')}</b>
            <small>{w(catalog.value.defaultId)}</small>
          </button>
        </div>
        {Boolean(preferenceError.value || error.value) && (
          <div role="alert" className="et-alert">
            {w(error.value || 'loadFailed')}{' '}
            <button disabled={busy.value} onClick={() => submit(true)} className="et-link">
              {w('retry')}
            </button>
          </div>
        )}
        <ThemeDemo variant={current.value} />
        <div className="et-actions">
          <button disabled={busy.value} onClick={() => emit('cancel')} className="et-secondary">
            {w('cancel')}
          </button>
          <button
            data-testid="apply-theme"
            disabled={busy.value || missing.value || error.value === 'changed'}
            onClick={() => submit()}
            className="et-primary"
          >
            {w(busy.value ? 'loading' : 'apply')}
          </button>
        </div>
      </div>
    )
  },
  { name: 'ThemePicker' },
)
