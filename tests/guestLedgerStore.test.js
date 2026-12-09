import { describe, expect, it } from 'vitest'
import { GUEST_LEDGER_KEY, createGuestLedgerStore } from '../src/services/guestLedgerStore.js'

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
