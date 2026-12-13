import { createApp } from 'vue'
import App from './App.vue'
import Vant from 'vant'
import 'vant/lib/index.css'
import './assets/base.css'
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core'
import { installBackNavigation } from './services/backNavigation.js'
import { i18n, applyLocale } from './i18n/index.js'
import './assets/themes.css'

export function mountProduct({ entryView, returnView, locale }) {
  applyLocale(locale, { persist: false })
  const app = createApp(App, { entryView, returnView }).use(i18n).use(Vant)
  installBackNavigation(app)
  app.mount('#app')
  if (Capacitor.getPlatform() === 'android') {
    void SystemBars.setStyle({ style: SystemBarsStyle.Light }).catch(() => {})
  }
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
