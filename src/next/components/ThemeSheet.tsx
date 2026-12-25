import { useState } from 'react'
import { authToken } from '../../services/authSession.js'
import { chooseTheme, loadPreferences, preferenceError } from '../../services/lifePreferences.js'
import { useI18n } from '../i18n'
import { closeSheet } from '../router'
import { catalog, personalTheme } from '../preferences'
import { useShared } from '../shared'
import { showToast } from '../toast'
import { Scene } from './Scene'
import { Sheet } from './Sheet'

export function ThemeSheet() {
  const { w } = useI18n()
  const member = Boolean(useShared(authToken))
  const themes = useShared(catalog)
  const loadFailed = useShared(preferenceError)
  const [selected, setSelected] = useState<string | null>(personalTheme.value)
  // 打開面板時的清單版本；管理員同時改了主題時，後端會回 409
  const [version, setVersion] = useState(catalog.value.revision)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'' | 'changed' | 'fail'>('')
  const missing = Boolean(selected) && !themes.items.some((item) => item.id === selected)

  async function run(work: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (failure) {
      setError((failure as { status?: number }).status === 409 ? 'changed' : 'fail')
    } finally {
      setBusy(false)
    }
  }
  const reload = () =>
    run(async () => {
      if (!(await loadPreferences())) throw new Error('LOAD')
      setSelected(personalTheme.value)
      setVersion(catalog.value.revision)
    })
  const apply = () =>
    run(async () => {
      await chooseTheme(selected, version)
      await closeSheet({ force: true })
      showToast(w('saved'))
    })

  return (
    <Sheet name="appearance" title={w('appearance')} busy={busy}>
      <div className="et-stack">
        <p className="et-note">{w(member ? 'themeSync' : 'themeGuest')}</p>
        {missing && <p className="et-note">{w('delisted')}</p>}
        <div className="next-swatches">
          {themes.items.map((item) => (
            <button
              key={item.id}
              type="button"
              data-choice={item.id}
              aria-pressed={selected === item.id}
              disabled={busy}
              onClick={() => setSelected(item.id)}
            >
              <span data-theme={item.id}>
                <Scene small forceDay variant={item.id} />
              </span>
              <b>{w(item.id)}</b>
            </button>
          ))}
          <button
            type="button"
            data-choice="default"
            aria-pressed={!selected}
            disabled={busy}
            onClick={() => setSelected(null)}
          >
            <b>{w('default')}</b>
            <small>{w(themes.defaultId)}</small>
          </button>
        </div>
        {(error || loadFailed) && (
          <div role="alert" className="et-alert">
            {w(error || 'loadFailed')}
            <button type="button" className="et-link" disabled={busy} onClick={reload}>
              {w('retry')}
            </button>
          </div>
        )}
        <div className="et-actions">
          <button
            type="button"
            className="et-secondary"
            disabled={busy}
            onClick={() => void closeSheet()}
          >
            {w('cancel')}
          </button>
          <button
            type="button"
            className="et-primary"
            data-testid="apply-theme"
            disabled={busy || missing || error === 'changed'}
            onClick={apply}
          >
            {w(busy ? 'loading' : 'apply')}
          </button>
        </div>
      </div>
    </Sheet>
  )
}
