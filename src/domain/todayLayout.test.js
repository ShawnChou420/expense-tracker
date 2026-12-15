import { DASHBOARD_MODULES } from './dashboardLayout.js'
import { describe, expect, it } from 'vitest'
import { normalizeTodayLayout, timelinePreview, todayTools } from './todayLayout.js'

describe('today layout', () => {
  it('keeps the core fixed, cleans the order and restores missing cards', () => {
    expect(
      normalizeTodayLayout([
        { id: 'tasks', visible: false, expanded: true, email: 'do not persist' },
        { id: 'timeline', visible: false, expanded: false },
        { id: 'tasks', visible: true },
        { id: '__proto__' },
        null,
        { id: 'fuel', expanded: 'yes' },
      ]),
    ).toEqual([
      { id: 'timeline', visible: true, expanded: false },
      { id: 'tasks', visible: false, expanded: true },
      { id: 'fuel', visible: true, expanded: false },
      { id: 'savings', visible: true, expanded: false },
      { id: 'tools', visible: true, expanded: false },
    ])
  })

  it('keeps the next shift and pending confirmations in time order', () => {
    const rows = [
      { done: true },
      { done: false },
      { shift: { id: 1 }, done: true, confirmed: false },
      { done: true },
      { shift: { id: 2 }, done: false },
      { done: true },
    ]
    expect(timelinePreview(rows, { id: 2 })).toEqual([rows[1], rows[2], rows[4]])
    expect(timelinePreview(rows.slice(0, 2))).toEqual(rows.slice(0, 2))
  })
})

it('keeps every legacy module reachable and respects the opt-out and missing payslip', () => {
  const modules = todayTools({ hasPayslip: true }).flatMap((g) => g.items)
  const reachable = new Set(['fuel-prices', 'savings-goal', ...modules.map((item) => item.id)])
  expect(DASHBOARD_MODULES.filter((row) => !reachable.has(row.id))).toEqual([])
  const optOut = todayTools({ hasVisa: false }).flatMap((g) => g.items)
  expect(optOut.some((i) => i.id === 'visa-progress')).toBe(false)
  expect(optOut.find((i) => i.id === 'latest-payslip')).toMatchObject({ action: 'payslip' })
})
