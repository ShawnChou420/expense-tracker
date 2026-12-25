import { afterEach, expect, it, vi } from 'vitest'
import { nextTick, ref } from '../src/lib/state.js'

function memory() {
  const data = new Map()
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  }
}
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

it('persists real guest transactions, tasks and journals, never member data', async () => {
  const storage = memory()
  vi.stubGlobal('localStorage', storage)
  const { expenseRepository } = await import('../src/repositories/appRepositories.js')
  const { todayRepository } = await import('../src/repositories/todayRepository.js')
  const { authToken } = await import('../src/services/authSession.js')
  const date = '2026-12-09'
  await expenseRepository.save({ id: 'coffee', amountCents: 1250, date })
  await todayRepository.saveJournal(date, { content: 'trip', mood: 'GREAT' })
  const task = await todayRepository.createTask({
    title: 'pack',
    taskDate: date,
    repeatType: 'DAILY',
  })
  await todayRepository.updateTask(task.id, { completed: true, occurrenceDate: date })
  authToken.value = 'test-session'
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new globalThis.Response(JSON.stringify({ id: 'member-only' }))),
  )
  await expenseRepository.save({ id: 'member-only', amountCents: 2500, date })
  expect(storage.getItem('et.guest-data.v2')).not.toContain('member-only')
  vi.resetModules()
  const guest = (await import('../src/repositories/todayRepository.js')).todayRepository
  const ledger = (await import('../src/repositories/appRepositories.js')).expenseRepository
  expect((await ledger.list()).map((e) => e.amountCents)).toEqual([1250])
  expect((await guest.journalFor(date)).content).toBe('trip')
  expect((await guest.tasksFor(date))[0].completed).toBe(true)
  expect((await guest.tasksFor('2026-12-10'))[0].completed).toBe(false)
  const { clearGuestData } = await import('../src/services/guestData.js')
  clearGuestData()
  expect(await ledger.list()).toEqual([])
  expect((await guest.journalFor(date)).saved).toBe(false)
  expect(await guest.tasksFor(date)).toEqual([])
})
it('discards late shift responses after logout and prevents delayed edits leaking into a guest draft', async () => {
  vi.stubGlobal('localStorage', memory())
  const { authToken } = await import('../src/services/authSession.js')
  const { useWorkRecordsPersistence } =
    await import('../src/composables/useWorkRecordsPersistence.js')
  const records = ref([])
  const store = useWorkRecordsPersistence(records, vi.fn())
  const row = { id: 11, workDate: '2026-12-09' }
  records.value = [row]
  await nextTick()
  authToken.value = 'account1'
  await store.loadMemberRecords([{ ...row, id: 55 }])
  records.value[0].remark = 'do not persist'
  authToken.value = null
  await nextTick()
  await store.restoreGuestRecords()
  expect(records.value).toEqual([row])
  authToken.value = 'account2'
  let finish
  const answer = new Promise((resolve) => {
    finish = resolve
  })
  vi.stubGlobal('fetch', () => answer)
  const load = store.loadMemberRecords()
  authToken.value = null
  finish(new globalThis.Response(JSON.stringify([{ ...row, id: 88 }])))
  await load
  expect(records.value).toEqual([row])
})
