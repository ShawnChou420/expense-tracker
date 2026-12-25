import { describe, expect, it } from 'vitest'
import { USAGE_EVENTS, USAGE_LABELS, createUsageTally } from '../src/domain/usageEvents.js'
import { ANALYTICS_EVENTS } from '../src/domain/analyticsEvents.js'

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

  it('每一項都有後台名稱，漏斗事件都真的存在', () => {
    for (const [event, list] of Object.entries(USAGE_EVENTS))
      for (const detail of list) expect(USAGE_LABELS[`${event}/${detail}`], detail).toBeTruthy()
    for (const name of USAGE_EVENTS.funnel) expect(ANALYTICS_EVENTS).toContain(name)
  })
})
