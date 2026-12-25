import { useEffect } from 'react'
import { authToken, restoreUnavailable } from '../services/authSession.js'
import { AddSheet } from './components/AddSheet'
import { AuthSheet } from './components/AuthSheet'
import { BottomNav } from './components/BottomNav'
import { LanguageSheet } from './components/LanguageSheet'
import { LegalSheet } from './components/LegalSheet'
import { ThemeSheet } from './components/ThemeSheet'
import { useI18n } from './i18n'
import { Board } from './pages/Board'
import { Today } from './pages/Today'
import { Me } from './pages/Me'
import { useRoute, type Sheet } from './router'
import { boot, leave, useSession } from './session'
import { useShared } from './shared'
import { Toast } from './toast'

function Boot() {
  const { status, slow } = useSession()
  const { w } = useI18n()
  const offline = useShared(restoreUnavailable)
  const member = Boolean(useShared(authToken))
  return (
    <div className="next-boot" role="status" aria-live="polite">
      <img src="/waypoint.svg" width="64" height="64" alt="Expense Tracker" />
      {status === 'failed' ? (
        <>
          <p>{w(offline ? 'offline' : 'loadFailed')}</p>
          <button type="button" className="et-primary" onClick={() => void boot()}>
            {w('retry')}
          </button>
          {member && (
            <button
              type="button"
              className="et-secondary"
              onClick={() => void leave({ force: true })}
            >
              {w('signOut')}
            </button>
          )}
        </>
      ) : (
        <p>{w(slow ? 'slow' : 'loading')}</p>
      )}
    </div>
  )
}

function SheetView({ sheet }: { sheet: Sheet }) {
  const member = Boolean(useShared(authToken))
  switch (sheet) {
    case 'add':
      return <AddSheet />
    case 'appearance':
      return <ThemeSheet />
    case 'language':
      return <LanguageSheet />
    case 'privacy':
    case 'terms':
      return <LegalSheet page={sheet} />
    case 'login':
    case 'register':
      // 登入後按「下一頁」回到這筆歷史時，不再顯示登入面板
      return member ? null : <AuthSheet initialMode={sheet} />
  }
}

export function App() {
  const { status } = useSession()
  const { view, sheets } = useRoute()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [view])
  return (
    <>
      {status === 'ready' ? (
        <div className="page">
          <main className="et-page">
            {view === 'dashboard' ? <Today /> : view === 'more' ? <Me /> : <Board view={view} />}
          </main>
          <BottomNav />
          {sheets.map((sheet) => (
            <SheetView key={sheet} sheet={sheet} />
          ))}
        </div>
      ) : (
        <Boot />
      )}
      <Toast />
    </>
  )
}
