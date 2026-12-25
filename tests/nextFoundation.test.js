import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { translateWord } from '../src/next/i18n.ts'
import { createStore, subscribeShared } from '../src/next/shared.ts'
import { nextWords } from '../src/next/words.ts'
import { words } from '../src/components/life/v22/words.js'

/** 只模擬路由用到的 History API；返回和瀏覽器一樣是非同步的。 */
function fakeBrowser(url) {
  const entries = [{ state: null, url }]
  let at = 0
  let listener
  const location = {
    get pathname() {
      return entries[at].url.split('?')[0]
    },
    get search() {
      return entries[at].url.includes('?') ? '?' + entries[at].url.split('?')[1] : ''
    },
  }
  vi.stubGlobal('location', location)
  const history = {
    get state() {
      return entries[at].state
    },
    pushState(state, _, next) {
      entries.splice(++at, Infinity, { state, url: next })
    },
    replaceState(state, _, next) {
      entries[at] = { state, url: next }
    },
    back() {
      void Promise.resolve().then(() => {
        if (at === 0) throw Error('離開了 App')
        at--
        listener({ state: entries[at].state })
      })
    },
  }
  vi.stubGlobal('history', history)
  vi.stubGlobal('window', {
    history,
    addEventListener: (_, run) => (listener = run),
    removeEventListener: () => {},
  })
  return { urls: () => entries.slice(0, at + 1).map((entry) => entry.url) }
}

describe('/next 路由', () => {
  let router
  beforeEach(async () => {
    vi.resetModules()
    router = await import('../src/next/router.ts')
  })
  afterEach(() => vi.unstubAllGlobals())
  const pressBack = async () => {
    globalThis.history.back()
    await Promise.resolve()
  }

  it('直接開分頁網址時，返回鍵先回今日', async () => {
    const browser = fakeBrowser('/next?view=journey')
    router.startRouter()
    expect(router.currentRoute().view).toBe('journey')
    expect(browser.urls()).toEqual(['/next', '/next?view=journey'])
    await pressBack()
    expect(router.currentRoute().view).toBe('dashboard')
  })

  it('連續切換分頁不會越疊越多層', () => {
    const browser = fakeBrowser('/next')
    router.startRouter()
    for (const view of ['finances', 'journey', 'more']) router.goTo(view)
    expect(browser.urls()).toEqual(['/next', '/next?view=more'])
  })

  it('返回鍵一次只關最上層面板', async () => {
    fakeBrowser('/next')
    router.startRouter()
    router.goTo('more')
    router.openSheet('login')
    router.openSheet('privacy')
    await pressBack()
    expect(router.currentRoute()).toEqual({ view: 'more', sheets: ['login'] })
    await pressBack()
    expect(router.currentRoute()).toEqual({ view: 'more', sheets: [] })
  })

  it('連點兩下關閉只退一層', async () => {
    fakeBrowser('/next')
    router.startRouter()
    router.goTo('more')
    router.openSheet('login')
    await Promise.all([router.closeSheet(), router.closeSheet()])
    expect(router.currentRoute()).toEqual({ view: 'more', sheets: [] })
  })

  it('送出中不能關閉，完成後強制關閉可以', async () => {
    fakeBrowser('/next')
    router.startRouter()
    router.openSheet('login')
    const release = router.guardSheet(() => false)
    await router.closeSheet()
    await pressBack()
    expect(router.currentRoute().sheets).toEqual(['login'])
    await router.closeSheet({ force: true })
    expect(router.currentRoute().sheets).toEqual([])
    release()
    router.openSheet('login')
    await router.closeSheet()
    expect(router.currentRoute().sheets).toEqual([])
  })

  it('不認得的分頁回到今日', () => {
    expect(router.parseView('?view=admin')).toBe('dashboard')
    expect(router.parseView('')).toBe('dashboard')
  })
})

describe('/next 共用狀態與文字', () => {
  it('服務的狀態改變時立即通知，取消後不再通知', () => {
    const source = ref('a')
    const seen = []
    const stop = subscribeShared(source, () => seen.push(source.value))
    source.value = 'b'
    stop()
    source.value = 'c'
    expect(seen).toEqual(['b'])
  })

  it('小型狀態只更新指定欄位', () => {
    const store = createStore({ a: 1, b: 2 })
    store.set({ b: 3 })
    expect(store.get()).toEqual({ a: 1, b: 3 })
  })

  it('新增文字四種語言都有，且沒有和共用文字撞名', () => {
    for (const [key, values] of Object.entries(nextWords)) {
      expect(values.filter(Boolean), key).toHaveLength(4)
      expect(words[key], key).toBeUndefined()
    }
    expect(translateWord('signedOut', 'ja')).toBe('ログアウトしました')
  })
})
