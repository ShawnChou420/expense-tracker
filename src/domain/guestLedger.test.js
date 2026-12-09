import { describe, expect, it } from 'vitest'
import {
  GUEST_LEDGER_VERSION,
  MAX_ITEMS,
  createGuestLedger,
  isGuestLedgerEmpty,
  migrateGuestLedger,
} from './guestLedger.js'

describe('migrateGuestLedger', () => {
  it('不同版本或壞資料回傳 null', () => {
    expect(migrateGuestLedger(null)).toBeNull()
    expect(migrateGuestLedger([])).toBeNull()
    expect(migrateGuestLedger({ schemaVersion: 99 })).toBeNull()
  })
  it('保留有 id 的紀錄，逐筆丟棄壞項目', () => {
    const ledger = migrateGuestLedger({
      schemaVersion: GUEST_LEDGER_VERSION,
      expenses: [{ id: 'e1', amountCents: 1250 }, null, 'x', { amountCents: 1 }, { id: '' }],
      workRecords: [{ id: 3, workDate: '2026-12-10' }],
      trips: 'not-a-list',
    })
    expect(ledger?.expenses).toEqual([{ id: 'e1', amountCents: 1250 }])
    expect(ledger?.workRecords).toEqual([{ id: 3, workDate: '2026-12-10' }])
    expect(ledger?.trips).toEqual([])
    expect(ledger?.passengers).toEqual([])
  })
  it('超過上限時保留最新的紀錄', () => {
    const many = Array.from({ length: MAX_ITEMS + 5 }, (_, index) => ({ id: `e${index}` }))
    const ledger = migrateGuestLedger({ schemaVersion: GUEST_LEDGER_VERSION, expenses: many })
    expect(ledger?.expenses).toHaveLength(MAX_ITEMS)
    expect(ledger?.expenses[0].id).toBe('e5')
  })
  it('回傳的是複本，不與輸入共用物件', () => {
    const expense = { id: 'e1', amountCents: 100 }
    const ledger = migrateGuestLedger({ schemaVersion: GUEST_LEDGER_VERSION, expenses: [expense] })
    expense.amountCents = 999
    expect(ledger?.expenses[0].amountCents).toBe(100)
  })
})

describe('isGuestLedgerEmpty', () => {
  it('沒有帳本或全部為空', () => {
    expect(isGuestLedgerEmpty(null)).toBe(true)
    expect(isGuestLedgerEmpty(createGuestLedger())).toBe(true)
  })
  it('任一類有資料就不是空的', () => {
    expect(isGuestLedgerEmpty({ ...createGuestLedger(), trips: [{ id: 't1' }] })).toBe(false)
  })
})
