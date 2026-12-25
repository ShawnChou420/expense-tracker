import { describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from '../src/lib/state.js'
import { createJsonStore } from '../src/services/safeStorage.js'
import { forgetTodayLayout, useTodayLayout } from '../src/composables/useTodayLayout.js'
import { useFuelPrices } from '../src/composables/useFuelPrices.js'
import { fuelFigures } from '../src/domain/fuel.js'

describe('today editor', () => {
  it('persists expansion immediately, commits order/visibility only on save, and isolates owners and guest', () => {
    const storage = createJsonStore(null)
    const home = useTodayLayout(21, storage)
    expect(home.expanded('timeline')).toBe(true)
    expect(home.expanded('fuel')).toBe(false)
    expect(home.cards.value.map((c) => c.id)).toEqual(['fuel', 'savings', 'tasks'])
    home.toggle('fuel')
    home.edit()
    home.move(2, -1)
    home.draft.value[0].visible = false
    expect(useTodayLayout(21, storage).cards.value[0].id).toBe('fuel')
    home.cancel()
    home.edit()
    expect(home.draft.value[0].visible).toBe(true)
    home.move(2, -1)
    home.draft.value[0].visible = false
    home.save()
    expect(home.temporary.value).toBe(true)
    home.edit()
    home.reset()
    home.cancel()
    const again = useTodayLayout(21, storage)
    expect(again.expanded('fuel')).toBe(true)
    expect(again.cards.value.map((c) => c.id)).toEqual(['tasks', 'savings'])
    expect(useTodayLayout(22, storage).expanded('fuel')).toBe(false)
    expect(useTodayLayout(0, storage).cards.value[0].id).toBe('fuel')
    again.edit()
    again.reset()
    again.save()
    expect(again.expanded('fuel')).toBe(false)
    expect(again.cards.value.map((c) => c.id)).toEqual(['fuel', 'savings', 'tasks'])
  })
  it('forgets only the deleted owner, including the in-memory copy', () => {
    const store = createJsonStore(null)
    for (const owner of [0, 21, 22]) useTodayLayout(owner, store).toggle('fuel')
    forgetTodayLayout(21, store)
    expect(useTodayLayout(21, store).expanded('fuel')).toBe(false)
    expect(useTodayLayout(22, store).expanded('fuel')).toBe(true)
    expect(useTodayLayout(0, store).expanded('fuel')).toBe(true)
    forgetTodayLayout(0, store)
    expect(useTodayLayout(0, store).expanded('fuel')).toBe(false)
  })

  it('never reads or writes in preview and keeps fixed tools accessible after hiding everything', () => {
    const store = { read: vi.fn(), write: vi.fn(() => true) }
    const demo = useTodayLayout(0, store, true)
    demo.toggle('tools')
    demo.edit()
    demo.save()
    expect(store.read).not.toHaveBeenCalled()
    expect(store.write).not.toHaveBeenCalled()
    const home = useTodayLayout(3, store)
    home.edit()
    for (const row of home.draft.value) row.visible = false
    home.save()
    expect(home.cards.value).toEqual([])
    home.toggle('tools')
    expect(home.expanded('tools')).toBe(true)
    expect(store.write).toHaveBeenCalledWith('et.today.v1.3', expect.any(Array))
    expect(home.temporary.value).toBe(false)
  })
})

function setup(prefs, preview = false) {
  const scope = effectScope()
  const owner = ref(3)
  const repository = {
    loadPrefs: vi.fn(() => prefs),
    savePrefs: vi.fn(() => true),
    nearby: vi.fn(),
  }
  const locate = vi.fn()
  const state = scope.run(() => useFuelPrices({ repository, locate, owner, preview }))
  return { scope, owner, repository, locate, ...state }
}
const sample = (priceTenths) => ({ stations: [{ priceTenths }], fetchedAt: '2026-12-01T12:00:00Z' })
describe('today fuel', () => {
  it('deduplicates automatically loaded postcodes, ignores late region/fuel responses and clears on account change', async () => {
    const s = setup({ postcode: '2680', fuelType: 'U91' })
    const pending = []
    s.repository.nearby.mockImplementation(() => new Promise((done) => pending.push(done)))
    const initial = s.load()
    const shared = s.load()
    expect(s.repository.nearby).toHaveBeenCalledTimes(1)
    const change = s.chooseFuel('E10')
    s.postcodeDraft.value = '2000'
    const newest = s.usePostcode()
    pending[2](sample(1780))
    await newest
    pending[0](sample(1500))
    pending[1](sample(1900))
    await Promise.all([initial, shared, change])
    expect(s.result.value.stations[0].priceTenths).toBe(1780)
    const retry = s.load()
    s.owner.value = 4
    expect(s.result.value).toBeNull()
    pending[3](sample(1660))
    await retry
    expect(s.result.value).toBeNull()
    s.scope.stop()
  })
  it('does not request GPS implicitly, never persists coordinates, permits manual recovery on denial', async () => {
    const s = setup({ mode: 'GPS', postcode: '2680' })
    await s.load()
    expect(s.locate).not.toHaveBeenCalled()
    expect(s.repository.nearby).not.toHaveBeenCalled()
    s.locate.mockRejectedValueOnce(new Error())
    await s.useCurrentLocation()
    expect(s.editing.value).toBe(true)
    expect(s.error.value).toBe('permissionDenied')
    s.locate.mockResolvedValue({ latitude: -34, longitude: 146 })
    s.repository.nearby.mockResolvedValue(sample(1860))
    await s.useCurrentLocation()
    expect(s.locate).toHaveBeenCalledTimes(2)
    expect(s.repository.nearby).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(s.repository.savePrefs.mock.calls)).not.toContain('latitude')
    s.scope.stop()
  })
  it('makes no request with an unset postcode or in preview; ignores GPS after unmount', async () => {
    const s = setup(null)
    await s.load()
    let finish
    s.locate.mockImplementation(() => new Promise((done) => (finish = done)))
    const lookup = s.useCurrentLocation()
    s.scope.stop()
    finish({ latitude: -34, longitude: 146 })
    await lookup
    expect(s.repository.nearby).not.toHaveBeenCalled()
    const demo = setup({ postcode: '2680' }, true)
    await demo.load()
    await demo.useCurrentLocation()
    expect(demo.repository.loadPrefs).not.toHaveBeenCalled()
    expect(demo.repository.nearby).not.toHaveBeenCalled()
    expect(demo.locate).not.toHaveBeenCalled()
    demo.scope.stop()
  })
  it('separates unsupported, no results, stale and error states; no fake zero or hidden gap', async () => {
    const s = setup({ postcode: '3000' })
    await s.load()
    expect(s.error.value).toBe('unsupported')
    s.postcodeDraft.value = '2680'
    s.repository.nearby.mockResolvedValueOnce({ stations: [] })
    await s.usePostcode()
    expect(s.result.value.stations).toHaveLength(0)
    s.repository.nearby.mockResolvedValueOnce({ ...sample(1640), stale: true })
    await s.load()
    expect(s.result.value.stale).toBe(true)
    s.repository.nearby.mockRejectedValue(new Error('offline'))
    await s.load()
    expect(s.error.value).toBe('unavailable')
    expect(s.result.value).toBeNull()
    const rows = [{ priceTenths: 1799 }, { priceTenths: 1814 }]
    expect(fuelFigures(rows, false)).toEqual({ prices: ['179.9', '181.4'], gap: '1.5' })
    expect(fuelFigures(rows, true)).toEqual({ prices: ['••••', '••••'], gap: null })
    s.scope.stop()
  })
})
