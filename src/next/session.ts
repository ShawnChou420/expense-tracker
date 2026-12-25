import { watch } from 'vue'
import {
  apiRequest,
  authToken,
  restoreSavedSession,
  restoreUnavailable,
  sessionExpired,
  signOut,
} from '../services/authSession.js'
import { loadPreferences } from '../services/lifePreferences.js'
import { applyAccountLocale } from '../services/localePreference.js'
import { accountRepository } from '../repositories/accountRepository.js'
import { t } from '../i18n/index.js'
import { flushRecords, loadGuestLedger, loadMemberLedger } from './ledger'
import { createStore } from './shared'
import { showToast } from './toast'

type Session = {
  status: 'loading' | 'ready' | 'failed'
  /** 等超過 4 秒，改顯示「正在連線」 */
  slow: boolean
  nickname: string
}
const store = createStore<Session>({ status: 'loading', slow: false, nickname: '' })
export const useSession = store.use

let run = 0
let switching = false

async function enterGuest(current: number) {
  await loadGuestLedger()
  if (current !== run || authToken.value) return
  // 主題清單讀不到時沿用快取，不擋訪客使用
  void loadPreferences()
  store.set({ status: 'ready', slow: false, nickname: '' })
}

async function loadMember(current: number) {
  const token = authToken.value
  const [ready, settings] = await Promise.all([
    loadPreferences(),
    apiRequest('/dashboard-settings'),
  ])
  if (current !== run) return
  if (!ready || token !== authToken.value) throw new Error('MEMBER_LOAD')
  await loadMemberLedger(settings)
  if (current !== run) return
  applyAccountLocale(settings?.language)
  store.set({ status: 'ready', slow: false })
  accountRepository
    .get()
    .then((account) => {
      if (token === authToken.value) store.set({ nickname: account.nickname || '' })
    })
    .catch(() => {})
}

/** 開啟 App、登入後、按「重試」都走這裡。 */
export async function boot() {
  const current = ++run
  store.set({ status: 'loading', slow: false, nickname: '' })
  const slowTimer = setTimeout(() => {
    if (current === run) store.set({ slow: true })
  }, 4000)
  switching = true
  try {
    const member = Boolean(authToken.value) || (await restoreSavedSession())
    if (current !== run) return
    // 連不上後端時保留登入，讓使用者重試；不可默默變成訪客
    if (restoreUnavailable.value) throw new Error('OFFLINE')
    if (member) await loadMember(current)
    else {
      await enterGuest(current)
      if (sessionExpired.value) showToast(t('app.sessionExpired', undefined))
    }
  } catch {
    if (current !== run) return
    if (!authToken.value && !restoreUnavailable.value) await enterGuest(current)
    else store.set({ status: 'failed', slow: false })
  } finally {
    clearTimeout(slowTimer)
    if (current === run) switching = false
  }
}

export type LeaveResult = 'done' | 'unconfirmed' | 'pending'
/**
 * 登出。pending：還有班表沒存到帳號，先問使用者，確定後用 force 再呼叫一次。
 * unconfirmed：本機已登出，但後端沒有收到。
 */
export async function leave({ force = false } = {}): Promise<LeaveResult> {
  if (!force && !(await flushRecords()) && authToken.value) return 'pending'
  const current = ++run
  switching = true
  store.set({ status: 'loading', slow: false })
  let failed = false
  try {
    await signOut()
  } catch {
    // 本機登入已清除，只是後端沒有收到
    failed = true
  }
  if (current !== run) return 'done'
  await enterGuest(current)
  switching = false
  return failed ? 'unconfirmed' : 'done'
}

/** 登入在使用中失效（例如在別台裝置改了密碼）時，回到訪客狀態。 */
export function watchSession() {
  return watch(
    authToken,
    (token) => {
      if (token || switching) return
      // 先收起會員的畫面，再換成訪客資料
      store.set({ status: 'loading', slow: false, nickname: '' })
      void enterGuest(++run)
    },
    { flush: 'sync' },
  )
}
