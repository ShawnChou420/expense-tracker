import { describe, expect, it } from 'vitest'
import {
  detectReceiptPaymentMethod,
  findPossibleDuplicates,
  suggestReceiptCategory,
  validateReceiptForm,
} from './receiptEntry.js'

describe('suggestReceiptCategory', () => {
  it('使用者的商家分類規則優先', () => {
    const rules = [{ merchant: 'WOOLWORTHS', group: 'FOOD', category: 'DINING' }]
    expect(suggestReceiptCategory('Woolworths', rules)).toEqual({
      group: 'FOOD',
      category: 'DINING',
    })
    expect(suggestReceiptCategory('Woolworths Griffith', rules)).toEqual({
      group: 'FOOD',
      category: 'DINING',
    })
  })
  it('已知商家的預設分類', () => {
    expect(suggestReceiptCategory('Coles')).toEqual({ group: 'FOOD', category: 'GROCERIES' })
    expect(suggestReceiptCategory('Kmart')).toEqual({ group: 'LIFE', category: 'SHOPPING' })
    expect(suggestReceiptCategory('Ampol')).toEqual({ group: 'TRANSPORT', category: 'FUEL' })
    expect(suggestReceiptCategory('QANTAS AIRWAYS')).toEqual({ group: 'LIFE', category: 'TRAVEL' })
    expect(suggestReceiptCategory('Spirit of Tasmania')).toEqual({
      group: 'LIFE',
      category: 'TRAVEL',
    })
  })
  it('不認得或空白時不建議', () => {
    expect(suggestReceiptCategory('Corner Cafe')).toBeNull()
    expect(suggestReceiptCategory('')).toBeNull()
  })
})

describe('detectReceiptPaymentMethod', () => {
  it('刷卡、現金、無法判斷', () => {
    expect(detectReceiptPaymentMethod('TOTAL 5.00\nEFTPOS 5.00')).toBe('CARD')
    expect(detectReceiptPaymentMethod(['TOTAL 5.00', 'Mastercard 5.00'])).toBe('CARD')
    expect(detectReceiptPaymentMethod('TOTAL 5.00\nCASH 10.00\nCHANGE 5.00')).toBe('CASH')
    expect(detectReceiptPaymentMethod('TOTAL 5.00')).toBe('UNKNOWN')
  })
})

describe('validateReceiptForm', () => {
  const base = {
    merchant: 'Coles',
    date: '2026-12-05',
    time: '09:15',
    amount: '13.50',
    currency: 'AUD',
  }
  const today = '2026-12-09'

  it('正常資料轉成 cents', () => {
    expect(validateReceiptForm(base, { today })).toEqual({ errors: {}, amountCents: 1350 })
    expect(validateReceiptForm({ ...base, time: '' }, { today }).errors).toEqual({})
  })
  it('金額必填、必須是合法正數、有上限，拒絕 NaN／Infinity／超過兩位小數', () => {
    for (const amount of ['abc', 'NaN', 'Infinity', '-5', '0', '1.234', '1e5', '99999999'])
      expect(validateReceiptForm({ ...base, amount }, { today }).errors.amount, amount).toBe(
        'invalid',
      )
    expect(validateReceiptForm({ ...base, amount: '' }, { today }).errors.amount).toBe('required')
  })
  it('日期必填、不可是未來或不存在的日期', () => {
    expect(validateReceiptForm({ ...base, date: '' }, { today }).errors.date).toBe('required')
    expect(validateReceiptForm({ ...base, date: '2026-12-10' }, { today }).errors.date).toBe(
      'invalid',
    )
    expect(validateReceiptForm({ ...base, date: '2026-02-30' }, { today }).errors.date).toBe(
      'invalid',
    )
  })
  it('時間格式、商家長度與幣別', () => {
    expect(validateReceiptForm({ ...base, time: '25:00' }, { today }).errors.time).toBe('invalid')
    expect(
      validateReceiptForm({ ...base, merchant: 'x'.repeat(121) }, { today }).errors.merchant,
    ).toBe('tooLong')
    expect(validateReceiptForm({ ...base, currency: 'us' }, { today }).errors.currency).toBe(
      'invalid',
    )
    expect(validateReceiptForm({ ...base, currency: 'NZD' }, { today }).errors.currency).toBe(
      'audOnly',
    )
  })
})

describe('findPossibleDuplicates', () => {
  const expenses = [
    { id: 'a', date: '2026-12-05', amountCents: 1350, frequency: 'NONE', title: 'Coles' },
    {
      id: 'b',
      date: '2026-12-05',
      amountCents: 1350,
      frequency: 'NONE',
      merchant: 'COLES 1234 GRIFFITH',
    },
    { id: 'c', date: '2026-12-05', amountCents: 1350, frequency: 'NONE', title: 'Woolworths' },
    { id: 'd', date: '2026-12-05', amountCents: 1350, frequency: 'NONE' },
    { id: 'e', date: '2026-12-05', amountCents: 1350, frequency: 'WEEKLY', title: 'Coles' },
    { id: 'f', date: '2026-12-06', amountCents: 1350, frequency: 'NONE', title: 'Coles' },
  ]
  it('同日、同金額、名稱相近（或舊紀錄沒有名稱）才提醒；週期支出不算', () => {
    const ids = findPossibleDuplicates(expenses, {
      date: '2026-12-05',
      amountCents: 1350,
      merchant: 'Coles',
    }).map((item) => item.id)
    expect(ids).toEqual(['a', 'b', 'd'])
  })
  it('沒有商家名稱時，同日同金額都提醒', () => {
    expect(
      findPossibleDuplicates(expenses, { date: '2026-12-05', amountCents: 1350 }),
    ).toHaveLength(4)
  })
})
