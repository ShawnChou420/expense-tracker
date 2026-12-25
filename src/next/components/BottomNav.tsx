import { goTo, openSheet, useRoute } from '../router'
import { useI18n } from '../i18n'
import { Glyph } from './Glyph'

const ITEMS = ['dashboard', 'finances', 'add', 'journey', 'more'] as const

export function BottomNav() {
  const { view } = useRoute()
  const { w } = useI18n()
  return (
    <nav className="et-nav" aria-label={w('dashboard')}>
      <div className="et-nav-content">
        <span className="et-nav-brand">
          <img src="/waypoint.svg" alt="" width="34" height="34" /> Expense Tracker
        </span>
        {ITEMS.map((item) => (
          <button
            key={item}
            type="button"
            data-nav={item}
            aria-label={w(item)}
            aria-current={view === item ? 'page' : undefined}
            className={[
              'van-tabbar-item',
              item === 'add' && 'et-nav-add',
              view === item && 'van-tabbar-item--active',
            ]
              .filter(Boolean)
              .join(' ')}
            onClick={() => (item === 'add' ? openSheet('add') : goTo(item))}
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
}
