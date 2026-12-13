import { describe, expect, it, vi } from 'vitest'
import { GUEST_LEDGER_KEY, createGuestLedgerStore } from '../src/services/guestLedgerStore.js'
import { GUEST_EXTRAS_KEY, createGuestExtrasStore } from '../src/services/guestExtrasStore.js'

function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  }
}

describe('guestLedgerStore', () => {
  it('寫入後重新建立（模擬重新整理）仍讀得回來', () => {
    const storage = fakeStorage()
    createGuestLedgerStore(storage).write('expenses', [{ id: 'e1', amountCents: 1250 }])
    const reloaded = createGuestLedgerStore(storage)
    expect(reloaded.read('expenses')).toEqual([{ id: 'e1', amountCents: 1250 }])
    expect(reloaded.read('trips')).toEqual([])
  })
  it('壞掉的 JSON 視為沒有帳本並移除', () => {
    const storage = fakeStorage({ [GUEST_LEDGER_KEY]: '{oops' })
    const store = createGuestLedgerStore(storage)
    expect(store.read('expenses')).toEqual([])
    expect(storage.data.has(GUEST_LEDGER_KEY)).toBe(false)
  })
  it('清除後不再保存任何訪客資料', () => {
    const storage = fakeStorage()
    const store = createGuestLedgerStore(storage)
    store.write('workRecords', [{ id: 1, workDate: '2026-12-10' }])
    store.clear()
    expect(store.read('workRecords')).toEqual([])
    expect(storage.data.has(GUEST_LEDGER_KEY)).toBe(false)
  })
  it('Storage 不可用時仍可在記憶體使用', () => {
    const store = createGuestLedgerStore(null)
    store.write('entries', [{ id: 'x1' }])
    expect(store.read('entries')).toEqual([{ id: 'x1' }])
  })
})

describe('guestExtrasStore', () => {
  it('採買清單與禁休日在重新建立後仍讀得回來，清除後消失', () => {
    const storage = fakeStorage()
    const store = createGuestExtrasStore(storage)
    store.write('shopping', { id: 'guest-1', title: '', items: [{ id: 'i1', name: 'Milk' }] })
    store.write('blackouts', [{ date: '2026-12-24', reason: '' }])
    const reloaded = createGuestExtrasStore(storage)
    expect(reloaded.read('shopping')?.items).toEqual([{ id: 'i1', name: 'Milk' }])
    expect(reloaded.read('blackouts')).toEqual([{ date: '2026-12-24', reason: '' }])
    reloaded.clear()
    expect(reloaded.read('shopping')).toBeNull()
    expect(storage.data.has(GUEST_EXTRAS_KEY)).toBe(false)
  })
})

it.each([false, true])('升級 #91 本機資料，寫入失敗保留舊副本 (容量不足 %s)', async (full) => {
  const storage = fakeStorage()
  createGuestLedgerStore(storage).write('workRecords', [{ id: 8 }])
  createGuestExtrasStore(storage).write('shopping', {
    id: 'list',
    title: 'Market',
    items: [{ id: 'fruit' }],
  })
  storage.setItem(
    'et.guest-data.v2',
    JSON.stringify({ version: 2, id: 'current', work: [{ id: 9 }] }),
  )
  const save = storage.setItem
  if (full)
    storage.setItem = (key, value) => {
      if (key === 'et.guest-data.v2') throw Error('quota')
      return save(key, value)
    }
  vi.stubGlobal('localStorage', storage)
  try {
    for (let reload = 0; reload < 2; reload++) {
      vi.resetModules()
      const { readGuest, guestVolatile } = await import('../src/services/guestData.js')
      expect(readGuest('work')).toEqual([{ id: 9 }, { id: 8 }])
      expect(readGuest('shopping')).toEqual([{ id: 'fruit' }])
      expect(guestVolatile.value).toBe(full)
      expect(storage.data.has(GUEST_LEDGER_KEY)).toBe(full)
      expect(storage.data.has(GUEST_EXTRAS_KEY)).toBe(full)
    }
  } finally {
    vi.unstubAllGlobals()
    vi.resetModules()
  }
})
