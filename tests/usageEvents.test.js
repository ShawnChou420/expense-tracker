import { describe, expect, it } from 'vitest'
import {
  USAGE_EVENTS,
  USAGE_LABELS,
  createUsageTally,
  usageFunnel,
} from '../src/domain/usageEvents.js'

describe('匿名功能使用次數', () => {
  it('同一功能累加，取出後歸零，名單以外不記', () => {
    const tally = createUsageTally()
    tally.add('page', 'ledger')
    tally.add('page', 'ledger')
    tally.add('page', 'admin')
    tally.add('page', 'someone@example.com')
    tally.add('amount', '123.45')
    expect(tally.take()).toEqual([{ event: 'page', detail: 'ledger', uses: 2 }])
    expect(tally.take()).toEqual([])
  })

  it('一次最多 40 項，剩下的留到下次', () => {
    const tally = createUsageTally()
    for (const [event, list] of Object.entries(USAGE_EVENTS))
      for (const detail of list) tally.add(event, detail)
    const total = Object.values(USAGE_EVENTS).flat().length
    expect(tally.take()).toHaveLength(40)
    expect(tally.take()).toHaveLength(total - 40)
  })

  it('每一項都有後台名稱', () => {
    for (const [event, list] of Object.entries(USAGE_EVENTS))
      for (const detail of list) expect(USAGE_LABELS[`${event}/${detail}`], detail).toBeTruthy()
  })

  it('訪客到註冊依順序排列，登入前看訪客、登入後看會員，沒發生顯示 0', () => {
    const rows = usageFunnel([
      { event: 'open', detail: 'web', guest: 5, member: 9 },
      { event: 'open', detail: 'ios', guest: 2, member: 0 },
      { event: 'funnel', detail: 'shift_saved', guest: 3, member: 40 },
      { event: 'funnel', detail: 'signup_completed', guest: 0, member: 1 },
    ])
    expect(rows.map((row) => row.uses)).toEqual([7, 0, 3, 0, 0, 0, 1, 0, 0])
    expect(rows.every((row) => row.label)).toBe(true)
  })
})
