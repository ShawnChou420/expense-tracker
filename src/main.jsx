import { createRoot } from 'react-dom/client'
import { Welcome } from './components/welcome/Welcome.jsx'
import { captureVerificationLink } from './components/email/verificationLink.js'
import { targetView } from './domain/landing.js'
import { LOCALE_STORAGE_KEY, resolveInitialLocale } from './domain/locale.js'

// The token exists only in memory. Remove it before starting auth, analytics or navigation.
captureVerificationLink()
const path = location.pathname.replace(/\/$/, '') || '/'
const search = new URLSearchParams(location.search)
const value = (key) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const language = resolveInitialLocale({
  saved: value(LOCALE_STORAGE_KEY),
  browserLanguages: navigator.languages,
})
document.documentElement.lang = language
const savedSession = value('expense-tracker.session')
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone
const direct = {
  '/login': 'login',
  '/signup': 'register',
  '/register': 'register',
  '/more': 'more',
  '/admin': 'admin',
  '/privacy': 'privacy',
  '/terms': 'terms',
  '/verify-email': 'verify',
}
let loading = false
let landing
async function openProduct(view, locale = language) {
  if (loading) return
  loading = true
  const root = document.getElementById('app')
  root.setAttribute('aria-busy', 'true')
  try {
    const { mountProduct } = await import('./product.jsx')
    if (landing) {
      landing.unmount()
      if (view === 'guest' || view === 'rates') {
        try {
          localStorage.setItem('et.guest.entered', 'yes')
        } catch {
          /* memory only */
        }
      }
      history.pushState(null, '', view === 'login' ? '/login' : '/app')
      window.addEventListener('popstate', () => {
        if (location.pathname === '/') location.reload()
      })
      window.scrollTo(0, 0)
    }
    mountProduct({ entryView: view, returnView: targetView(search.get('returnTo')), locale })
  } catch {
    const retry = document.createElement('button')
    retry.type = 'button'
    retry.textContent = {
      'zh-TW': '無法載入，點此重試',
      'en-AU': 'Couldn’t load. Try again',
      ja: '読み込みに失敗しました。再試行',
      ko: '불러오기 실패 · 다시 시도',
    }[locale]
    retry.onclick = () => location.reload()
    if (landing && root.querySelector('.et-welcome')) {
      loading = false
      root.querySelector('.et-retry')?.remove()
      retry.className = 'et-retry'
      root.prepend(retry)
    } else {
      root.classList.add('et-launch')
      root.replaceChildren(retry)
    }
    retry.focus()
  } finally {
    root.removeAttribute('aria-busy')
  }
}
if (
  path === '/' &&
  !savedSession &&
  location.hash !== '#/admin' &&
  !(standalone && value('et.guest.entered') === 'yes')
) {
  landing = createRoot(document.getElementById('app'))
  landing.render(<Welcome onEnter={openProduct} />)
} else {
  openProduct(
    direct[path] || (location.hash === '#/admin' ? 'admin' : targetView(search.get('view'))),
  )
}
if (
  import.meta.env.PROD &&
  'serviceWorker' in navigator &&
  !window.Capacitor?.isNativePlatform?.() &&
  path !== '/verify-email'
) {
  window.addEventListener(
    'load',
    () => {
      navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {})
    },
    { once: true },
  )
}
