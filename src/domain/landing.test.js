import { describe, expect, it } from 'vitest'
import { targetView, toHundredths, weeklyEstimate } from './landing.js'
describe('landing', () => {
  it('uses cents, permits zero hours and negatives only in the balance', () => {
    expect(weeklyEstimate({ rate: '30', hours: '38', spending: '185' })).toMatchObject({
      gross: 114000,
      balance: 95500,
    })
    expect(weeklyEstimate({ rate: '31.67', hours: '0', spending: '12.50' })).toMatchObject({
      gross: 0,
      balance: -1250,
    })
    expect(weeklyEstimate({ rate: '31.67', hours: '0.5', spending: 0 })?.gross).toBe(1584)
    expect(weeklyEstimate({ rate: '０．０１', hours: 168, spending: 0 })?.gross).toBe(168)
  })
  it('never silently rounds invalid input or follows a remote redirect', () => {
    for (const value of ['-2', '42.213', '1e5', '1+2', '', 'Infinity', '0x30'])
      expect(toHundredths(value)).toBeNull()
    expect(weeklyEstimate({ rate: 12, hours: 169, spending: 1 })).toBeNull()
    expect(targetView('//example.com')).toBe('dashboard')
    expect(targetView('autopay')).toBe('autopay')
  })
})
