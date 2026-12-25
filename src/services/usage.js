// 匿名功能使用次數：先在記憶體累加，離開畫面時送一次。
// 不帶登入 token、不寫入裝置，也不含任何輸入內容；瀏覽器要求不要追蹤時完全不記。
import { Capacitor } from '@capacitor/core'
import { createUsageTally } from '../domain/usageEvents.js'
import { setAnalyticsSink } from './analytics.js'
import {
  absoluteEndpoint,
  authToken,
  hasSavedSession,
  isApiAvailable,
  isSuperAdmin,
} from './authSession.js'

// 分開累加：訪客登入後，登入前的次數仍算訪客
const guest = createUsageTally()
const member = createUsageTally()
let started = false

const refused = () =>
  globalThis.navigator?.globalPrivacyControl === true || globalThis.navigator?.doNotTrack === '1'

/** @param {string} event @param {string} detail */
export function countUse(event, detail) {
  if (started) (authToken.value || hasSavedSession() ? member : guest).add(event, detail)
}

/** @param {boolean} isMember @param {import('../domain/usageEvents.js').UsageItem[]} items */
function post(isMember, items) {
  if (!items.length) return
  fetch(absoluteEndpoint('/usage'), {
    method: 'POST',
    keepalive: true,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ member: isMember, items }),
  }).catch(() => {}) // 送不出去就算了，不重試也不影響畫面
}

function send() {
  post(false, guest.take())
  const items = member.take()
  // 管理員自己的操作不算，才不會蓋過真正的使用者（開啟當下還不知道角色，所以送出前才判斷）
  if (!isSuperAdmin.value) post(true, items)
}

export function startUsage() {
  if (started || !isApiAvailable || !import.meta.env?.PROD || refused()) return
  started = true
  setAnalyticsSink(({ name }) => countUse('funnel', name))
  countUse('open', Capacitor.getPlatform())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') send()
  })
}
