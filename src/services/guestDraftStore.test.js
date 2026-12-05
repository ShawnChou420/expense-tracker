import { describe, expect, it } from 'vitest'
import { GUEST_DRAFT_KEY, createGuestDraftStore } from './guestDraftStore.js'
import { CONVERSION_KEY, createGuestConversion } from './guestConversion.js'

function fakeStorage(initial = {}, { failWrites = false } = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      if (failWrites) throw new Error('QuotaExceededError')
      data.set(key, value)
    },
    removeItem: (key) => data.delete(key),
  }
}

describe('guestDraftStore', () => {
  it('寫入後重新建立（重新整理）仍讀得到', () => {
    const storage = fakeStorage()
    const store = createGuestDraftStore(storage)
    expect(store.update({ plannerTouched: true, weeklyBudgetCents: 30_000 })).toBe(true)
    const reloaded = createGuestDraftStore(storage)
    expect(reloaded.draft.value).toMatchObject({ plannerTouched: true, weeklyBudgetCents: 30_000 })
    expect(reloaded.personalized.value).toBe(true)
  })
  it('JSON 壞掉時丟棄並移除', () => {
    const storage = fakeStorage({ [GUEST_DRAFT_KEY]: '{not json' })
    const store = createGuestDraftStore(storage)
    expect(store.draft.value).toBeNull()
    expect(storage.data.has(GUEST_DRAFT_KEY)).toBe(false)
  })
  it('Storage 不可用或容量不足時退回記憶體', () => {
    const none = createGuestDraftStore(null)
    expect(none.update({ plannerTouched: true })).toBe(false)
    expect(none.draft.value?.plannerTouched).toBe(true)
    const full = createGuestDraftStore(fakeStorage({}, { failWrites: true }))
    expect(full.update({ weeklyBudgetCents: 100 })).toBe(false)
    expect(full.draft.value?.weeklyBudgetCents).toBe(100)
  })
  it('clear 清除本機草稿', () => {
    const storage = fakeStorage()
    const store = createGuestDraftStore(storage)
    store.update({ plannerTouched: true })
    store.clear()
    expect(store.draft.value).toBeNull()
    expect(createGuestDraftStore(storage).draft.value).toBeNull()
  })
})

describe('guestConversion', () => {
  it('費率提示顯示一次後，重新開啟也不再顯示', () => {
    const storage = fakeStorage()
    const service = createGuestConversion(storage)
    expect(service.canShowPayPrompt()).toBe(true)
    service.markPromptShown('PAY_RATE_COMPLETED')
    expect(createGuestConversion(storage).canShowPayPrompt()).toBe(false)
    expect(JSON.parse(storage.data.get(CONVERSION_KEY)).source).toBe('PAY_RATE_COMPLETED')
  })
  it('略過只影響本次 Session 的主動提示', () => {
    const service = createGuestConversion(fakeStorage())
    service.dismiss()
    expect(service.canShowPayPrompt()).toBe(false)
  })
})
