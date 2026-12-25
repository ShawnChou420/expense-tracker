import { createRoot } from 'react-dom/client'
import './ui/vant.css'
import './ui/ui.css'
import { App } from './App.jsx'
import { Boundary } from './lib/component.js'
import { Feedback } from './ui/index.js'
import './assets/base.css'
import { bindAppearance } from './services/lifePreferences.js'
import { installBackNavigation } from './services/backNavigation.js'
import { applyLocale } from './i18n/index.js'
import './assets/themes.css'

export function mountProduct({ entryView, returnView, locale }) {
  applyLocale(locale, { persist: false })
  installBackNavigation()
  bindAppearance()
  createRoot(document.getElementById('app')).render(
    <Boundary>
      <App entryView={entryView} returnView={returnView} />
      <Feedback />
    </Boundary>,
  )
  // iOS overlays its keyboard on the layout viewport, including a fixed tab bar.
  const visual = window.visualViewport
  if (visual) {
    const adjust = () => {
      const inset = Math.max(0, window.innerHeight - visual.height - visual.offsetTop)
      const typing = document.activeElement?.matches('input, textarea, [contenteditable=true]')
      const keyboard = Boolean(typing && visual.scale === 1 && inset > 100)
      document.documentElement.classList.toggle('et-keyboard', keyboard)
      document.documentElement.style.setProperty('--keyboard-inset', (keyboard ? inset : 0) + 'px')
      if (
        keyboard &&
        document.activeElement.getBoundingClientRect().bottom > visual.height + visual.offsetTop - 8
      ) {
        document.activeElement.scrollIntoView({ block: 'center', behavior: 'instant' })
      }
    }
    visual.addEventListener('resize', adjust)
    window.addEventListener('focusin', adjust)
    window.addEventListener('focusout', () => requestAnimationFrame(adjust))
  }
}
