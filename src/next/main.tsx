import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../assets/base.css'
import '../assets/themes.css'
import './next.css'
import { bindAppearance } from '../services/lifePreferences.js'
import { App } from './App'
import { trackKeyboard } from './keyboard'
import { watchGuestData } from './ledger'
import { startRouter } from './router'
import { boot, watchSession } from './session'

bindAppearance()
trackKeyboard()
startRouter()
watchSession()
watchGuestData()
void boot()

createRoot(document.getElementById('app')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
