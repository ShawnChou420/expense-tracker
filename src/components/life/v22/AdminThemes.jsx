import { component, each, onMounted } from '../../../lib/component.js'
import { ref } from '../../../lib/state.js'
import { Icon, showToast } from '../../../ui/index.js'
import { apiRequest } from '../../../services/authSession.js'
import { setCatalog } from '../../../services/lifePreferences.js'
import { w } from './words.js'
import { Scene } from './Scene.jsx'
import { ThemeDemo } from './ThemeDemo.jsx'
import { currentLocale } from '../../../i18n/index.js'
import './AdminThemes.scoped.css'

export const AdminThemes = component(
  () => {
    const draft = ref(null),
      history = ref([]),
      busy = ref(false),
      error = ref(''),
      preview = ref('')
    async function sync(publish = false) {
      if (busy.value) return
      busy.value = true
      error.value = ''
      try {
        if (publish) {
          const next = await apiRequest('/admin/themes', { method: 'PUT', body: draft.value })
          draft.value = next
          setCatalog({ ...next, items: next.items.filter((row) => row.published) })
          showToast(w('saved'))
        }
        const result = await apiRequest('/admin/themes')
        draft.value = result.catalog
        history.value = result.history
        preview.value = ''
      } catch (err) {
        error.value = err.status === 409 ? 'changed' : publish ? 'fail' : 'loadFailed'
      } finally {
        busy.value = false
      }
    }
    function move(index, by) {
      const list = draft.value.items
      list.splice(index + by, 0, ...list.splice(index, 1))
    }
    onMounted(() => sync())

    return () => (
      <div className="et-sheet et-stack">
        <h2>{w('adminTheme')}</h2>
        {Boolean(error.value) && (
          <div role="alert" className="et-alert">
            {w(error.value)}{' '}
            <button onClick={() => sync()} className="et-link">
              {w('reset')}
            </button>
          </div>
        )}
        {Boolean(busy.value) && <p>{w('loading')}</p>}
        {Boolean(draft.value) && (
          <fieldset disabled={busy.value} className="et-stack">
            {each(draft.value.items, (item, index) => (
              <div key={item.id} className="admin-theme-row">
                <button
                  aria-expanded={preview.value === item.id}
                  onClick={() => {
                    preview.value = preview.value === item.id ? '' : item.id
                  }}
                  className="thumb"
                >
                  <Scene small forceDay variant={item.id} data-theme={item.id} />
                  <strong>{w(item.id)}</strong> · {w('preview')}
                </button>
                <div>
                  <label className="et-check">
                    <input
                      checked={Boolean(item.published)}
                      onChange={(event) => {
                        item.published = event.target.checked
                      }}
                      type="checkbox"
                      disabled={item.id === 'classic' || item.id === draft.value.defaultId}
                    />
                    {w(item.published ? 'published' : 'unpublished')}
                  </label>
                  <label className="et-check">
                    <input
                      type="radio"
                      name="defaultTheme"
                      checked={draft.value.defaultId === item.id}
                      onChange={() => {
                        draft.value.defaultId = item.id
                      }}
                      value={item.id}
                      disabled={!item.published}
                    />
                    {w('defaultLabel')}
                  </label>
                </div>
                <div className="sort">
                  <button
                    aria-label={w('up') + ' ' + w(item.id)}
                    disabled={!index}
                    onClick={() => move(index, -1)}
                    className="et-square"
                  >
                    <Icon name="arrow-up" />
                  </button>
                  <button
                    aria-label={w('down') + ' ' + w(item.id)}
                    disabled={index === draft.value.items.length - 1}
                    onClick={() => move(index, 1)}
                    className="et-square"
                  >
                    <Icon name="arrow-down" />
                  </button>
                </div>
                {preview.value === item.id && <ThemeDemo variant={item.id} className="wide" />}
              </div>
            ))}
            <div className="et-actions">
              <button onClick={() => sync()} className="et-secondary">
                {w('cancel')}
              </button>
              <button
                disabled={error.value === 'changed'}
                onClick={() => sync(true)}
                className="et-primary"
              >
                {w('publish')}
              </button>
            </div>
          </fieldset>
        )}
        <h3>{w('history')}</h3>
        {each(history.value, (row) => (
          <details key={row.at}>
            <summary>
              #{row.details.revision} · {new Date(row.at).toLocaleString(currentLocale())} ·{' '}
              {w('admin')} #{row.admin}
            </summary>
            {each(row.details.items, (item) => (
              <p key={item.id}>
                {w(item.id)} · {w(item.published ? 'published' : 'unpublished')}{' '}
                {item.id === row.details.defaultId ? w('defaultLabel') : ''}
              </p>
            ))}
          </details>
        ))}
      </div>
    )
  },
  { name: 'AdminThemes' },
)
