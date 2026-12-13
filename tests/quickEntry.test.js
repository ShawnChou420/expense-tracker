import { describe, expect, it } from 'vitest'
import {
  AUTO_CHECK_MAX_MS,
  authorizationHeader,
  firstAutoExpense,
  isAppleMobile,
  isRecentlyLinked,
  maskKey,
  reusableKey,
  shortcutRunUrl,
  shouldKeepAutoChecking,
} from '../src/domain/quickEntry.js'
import { createExpense, getExpensesNeedingReview } from '../src/domain/expenses.js'

describe('Apple Pay 自動記帳', () => {
  it('builds the shortcut header', () => {
    expect(authorizationHeader(' qe_abc ')).toBe('Bearer qe_abc')
  })

  it('detects iPhone', () => {
    expect(isAppleMobile('Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)')).toBe(true)
    expect(isAppleMobile('Mozilla/5.0 (Linux; Android 15; SM-F766B)')).toBe(false)
  })

  it('masks the key', () => {
    expect(maskKey('qe_AbCd')).toBe('qe_AbCd••••••••')
    expect(maskKey('')).toBe('')
  })

  it('keeps Apple Pay fields until the expense is confirmed', () => {
    const pending = createExpense({
      id: 'applepay-1',
      date: '2026-12-02',
      group: 'FOOD',
      category: 'GROCERIES',
      amountCents: 1250,
      status: 'PAID',
      source: 'APPLE_PAY',
      merchant: 'Woolworths',
      card: 'CommBank',
      needsReview: true,
    })
    expect(pending).toMatchObject({
      source: 'APPLE_PAY',
      merchant: 'Woolworths',
      needsReview: true,
    })
    const confirmed = createExpense({ ...pending, needsReview: false })
    expect(confirmed.needsReview).toBeUndefined()
    expect(confirmed.source).toBe('APPLE_PAY')
    const manual = createExpense({ ...pending, id: 'x', source: undefined, needsReview: undefined })
    expect(getExpensesNeedingReview([manual, confirmed, pending]).map((e) => e.id)).toEqual([
      'applepay-1',
    ])
  })

  it('lists pending expenses newest first across weeks', () => {
    const make = (id, date) =>
      createExpense({
        id,
        date,
        group: 'OTHER',
        category: 'OTHER',
        amountCents: 100,
        status: 'PAID',
        needsReview: true,
      })
    expect(
      getExpensesNeedingReview([make('a', '2026-11-01'), make('b', '2026-12-02')]).map((e) => e.id),
    ).toEqual(['b', 'a'])
  })

  it('builds the run-shortcut link with an encoded name and key', () => {
    expect(shortcutRunUrl('Expense Tracker 記帳', 'qe_Ab12')).toBe(
      'shortcuts://run-shortcut?name=Expense%20Tracker%20%E8%A8%98%E5%B8%B3&input=text&text=qe_Ab12',
    )
  })

  it('treats a ping after tapping link as linked', () => {
    const tapped = Date.parse('2026-12-03T05:50:00Z')
    expect(isRecentlyLinked('2026-12-03T05:50:03Z', tapped)).toBe(true)
    expect(isRecentlyLinked('2026-12-03T05:49:58Z', tapped)).toBe(true)
    expect(isRecentlyLinked('2026-12-03T05:40:00Z', tapped)).toBe(false)
    expect(isRecentlyLinked(null, tapped)).toBe(false)
  })

  it('reuses the key saved on this device only while it is still the active one', () => {
    const key = 'qe_' + 'Ab12'.repeat(8)
    expect(reusableKey(key, { active: true, prefix: key.slice(0, 7) })).toBe(key)
    expect(reusableKey(key, { active: true, prefix: 'qe_Zz99' })).toBeNull()
    expect(reusableKey(key, { active: false })).toBeNull()
    expect(reusableKey(null, { active: true, prefix: key.slice(0, 7) })).toBeNull()
    expect(reusableKey('qe_short', { active: true, prefix: 'qe_shor' })).toBeNull()
  })
})

describe('Apple Pay 第一筆消費', () => {
  it('只挑 Apple Pay 自動記帳中最早建立的一筆', () => {
    const expenses = [
      { id: 'm1', source: 'MANUAL', createdAt: '2026-12-01T01:00:00Z' },
      { id: 'a2', source: 'APPLE_PAY', createdAt: '2026-12-09T02:00:00Z' },
      { id: 'a1', source: 'APPLE_PAY', createdAt: '2026-12-09T01:00:00Z' },
    ]
    expect(firstAutoExpense(expenses)?.id).toBe('a1')
  })
  it('沒有自動記帳的紀錄時回傳 null', () => {
    expect(firstAutoExpense([{ id: 'm1', source: 'MANUAL' }])).toBeNull()
    expect(firstAutoExpense(null)).toBeNull()
  })
  it('自動檢查最多 10 分鐘', () => {
    expect(shouldKeepAutoChecking({ startedAt: 0, now: AUTO_CHECK_MAX_MS - 1 })).toBe(true)
    expect(shouldKeepAutoChecking({ startedAt: 0, now: AUTO_CHECK_MAX_MS })).toBe(false)
    expect(shouldKeepAutoChecking({ startedAt: Number.NaN, now: 0 })).toBe(false)
  })
})
