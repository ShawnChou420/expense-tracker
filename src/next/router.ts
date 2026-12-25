import { createStore } from './shared'

export const VIEWS = ['dashboard', 'finances', 'journey', 'more'] as const
export type View = (typeof VIEWS)[number]
export type Sheet = 'add' | 'login' | 'register' | 'appearance' | 'language' | 'privacy' | 'terms'
export type Route = { view: View; sheets: Sheet[] }

/*
 * 返回鍵（瀏覽器、Android、iOS 邊緣滑動）的順序和 Vue 版相同：
 * 先關最上層的面板 → 其他分頁回到今日 → 在今日才離開。
 * 做法是讓瀏覽器歷史和畫面一致：今日永遠在最下面，其他分頁疊一層，每個面板再疊一層。
 */
const store = createStore<Route>({ view: 'dashboard', sheets: [] })
export const useRoute = store.use
export const currentRoute = store.get

export function parseView(search: string): View {
  const value = new URLSearchParams(search).get('view')
  return VIEWS.find((view) => view === value) ?? 'dashboard'
}
const urlOf = (view: View) => location.pathname + (view === 'dashboard' ? '' : `?view=${view}`)
const write = (method: 'pushState' | 'replaceState', route: Route) => {
  history[method](route, '', urlOf(route.view))
  store.set(route)
}

let canClose = () => true
/** 面板忙碌（例如送出登入中）時不讓返回鍵關掉它。回傳取消登記的函式。 */
export function guardSheet(check: () => boolean) {
  canClose = check
  return () => {
    if (canClose === check) canClose = () => true
  }
}

let goingBack: { done: () => void; promise: Promise<void> } | null = null
/** 連點兩下只退一層，避免多退一層而離開 App。 */
function back(): Promise<void> {
  if (!goingBack) {
    let done = () => {}
    const promise = new Promise<void>((resolve) => (done = resolve))
    goingBack = { done, promise }
    history.back()
  }
  return goingBack.promise
}

function onPopState(event: PopStateEvent) {
  const now = store.get()
  if (!goingBack && now.sheets.length && !canClose()) {
    history.pushState(now, '', urlOf(now.view))
    return
  }
  const next = event.state as Partial<Route> | null
  store.set({ view: next?.view ?? parseView(location.search), sheets: next?.sheets ?? [] })
  goingBack?.done()
  goingBack = null
}

export function startRouter() {
  const view = parseView(location.search)
  const kept = history.state as Partial<Route> | null
  if (kept?.view === view) {
    // 重新整理：留在同一頁，但不重新打開面板
    write('replaceState', { view, sheets: [] })
  } else {
    write('replaceState', { view: 'dashboard', sheets: [] })
    if (view !== 'dashboard') write('pushState', { view, sheets: [] })
  }
  window.addEventListener('popstate', onPopState)
  return () => window.removeEventListener('popstate', onPopState)
}

export function goTo(view: View) {
  const now = store.get()
  if (goingBack || now.sheets.length || now.view === view) return
  if (view === 'dashboard') void back()
  else write(now.view === 'dashboard' ? 'pushState' : 'replaceState', { view, sheets: [] })
}

export function openSheet(sheet: Sheet) {
  const now = store.get()
  if (goingBack || now.sheets.includes(sheet)) return
  write('pushState', { view: now.view, sheets: [...now.sheets, sheet] })
}

/** 關閉最上層面板。force：流程已完成，不管忙碌狀態。 */
export async function closeSheet({ force = false } = {}) {
  if (!store.get().sheets.length || (!force && !canClose())) return
  await back()
}
