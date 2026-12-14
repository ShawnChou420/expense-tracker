import { describe, expect, it } from 'vitest'
import {
  applyKeypadInput,
  CASH_QUICK_CATEGORIES,
  createCashExpense,
  createExpense,
  canChangePaymentStatus,
  expenseDetailDraft,
  isExpenseDetailChanged,
  getExpenseSourceKind,
  getPaymentMethod,
  paymentMethodForForm,
  getQuickCategories,
  getUserNote,
  groupExpensesByDate,
} from '../src/domain/expenses.js'
import { getBudgetLines, getSpendingDistribution } from '../src/domain/weeklyBudget.js'

const applePay = {
  id: 'applepay-abc',
  date: '2026-12-05',
  amountCents: 4354,
  group: 'FOOD',
  category: 'GROCERIES',
  title: 'Coles',
  status: 'PAID',
  frequency: 'NONE',
  source: 'APPLE_PAY',
  paymentMethod: 'APPLE_PAY',
  merchant: 'Coles',
  merchantLocation: 'Griffith Plaza',
  transactionAt: '2026-12-05T17:07:00+11:00',
  transactionId: 'tx-1',
  currency: 'AUD',
  categorySource: 'HINT',
  card: 'CommBank Debit',
  createdAt: '2026-12-05T06:07:00Z',
}

describe('自動記帳中繼資料', () => {
  it('編輯備註或分類時保留所有中繼資料', () => {
    const edited = createExpense({ ...applePay, note: '和朋友分帳', category: 'DINING' })
    for (const field of [
      'source',
      'paymentMethod',
      'merchant',
      'merchantLocation',
      'transactionAt',
      'transactionId',
      'currency',
      'categorySource',
      'card',
    ])
      expect(edited[field], field).toBe(applePay[field])
    expect(edited.note).toBe('和朋友分帳')
    expect(edited.frequency).toBe('NONE')
    expect(edited.needsReview).toBeUndefined()
  })

  it('拒絕未知的付款方式', () => {
    expect(() => createExpense({ ...applePay, paymentMethod: 'BITCOIN' })).toThrow('付款方式無效')
  })

  it('舊資料沒有付款方式時不當成現金', () => {
    expect(getPaymentMethod({})).toBe('UNKNOWN')
    expect(getPaymentMethod({ source: 'APPLE_PAY' })).toBe('APPLE_PAY')
    expect(getPaymentMethod({ paymentMethod: 'CASH' })).toBe('CASH')
    expect(paymentMethodForForm({ source: 'APPLE_PAY', paymentMethod: 'APPLE_PAY' })).toBe('CARD')
    expect(paymentMethodForForm({ paymentMethod: 'CASH' })).toBe('CASH')
    expect(paymentMethodForForm({})).toBe('')
    expect(getExpenseSourceKind({ frequency: 'NONE' })).toBe('MANUAL')
    expect(getExpenseSourceKind(applePay)).toBe('AUTO')
    expect(getExpenseSourceKind({ frequency: 'MONTHLY' })).toBe('RECURRING')
    expect(getExpenseSourceKind({ frequency: 'NONE', paymentMethod: 'CASH' })).toBe('CASH')
  })
})

describe('現金快速記帳', () => {
  it('只需要金額與分類，商家與備註可以空白', () => {
    const cash = createCashExpense({
      amountCents: 1500,
      group: 'FOOD',
      category: 'DINING',
      date: '2026-12-05',
    })
    expect(cash).toMatchObject({
      amountCents: 1500,
      status: 'PAID',
      frequency: 'NONE',
      source: 'MANUAL',
      paymentMethod: 'CASH',
      title: '',
      note: '',
    })
  })

  it('拒絕 0 元與負數', () => {
    for (const amountCents of [0, -100, 12.5])
      expect(() =>
        createCashExpense({ amountCents, group: 'FOOD', category: 'DINING', date: '2026-12-05' }),
      ).toThrow()
  })

  it('常用分類固定為外食、採買、加油、旅遊、房租、咖啡、其他', () => {
    expect(getQuickCategories([], 7, CASH_QUICK_CATEGORIES).map((item) => item.category)).toEqual([
      'DINING',
      'GROCERIES',
      'FUEL',
      'TRAVEL',
      'RENT',
      'COFFEE',
      'OTHER',
    ])
  })

  it('數字鍵盤：一個小數點、最多兩位小數、開頭不留 0、最多 5 位整數', () => {
    const type = (keys) => keys.reduce((text, key) => applyKeypadInput(text, key), '')
    expect(type(['1', '5', '.', '0', '0'])).toBe('15.00')
    expect(type(['.', '5'])).toBe('0.5')
    expect(type(['0', '0', '7'])).toBe('7')
    expect(type(['1', '.', '2', '3', '4'])).toBe('1.23')
    expect(type(['1', '.', '.', '2'])).toBe('1.2')
    expect(type(['9', '9', '9', '9', '9', '9'])).toBe('99999')
    expect(type(['4', '2', 'BACKSPACE'])).toBe('4')
    expect(applyKeypadInput('', 'BACKSPACE')).toBe('')
    expect(applyKeypadInput('3', 'x')).toBe('3')
  })
})

describe('最近消費與消費分布', () => {
  it('依日期分組，新的在前', () => {
    const groups = groupExpensesByDate([
      { id: 'a', date: '2026-12-04', createdAt: '1' },
      { id: 'b', date: '2026-12-05', createdAt: '1' },
      { id: 'c', date: '2026-12-05', createdAt: '2' },
    ])
    expect(groups.map((group) => [group.date, group.items.map((item) => item.id)])).toEqual([
      ['2026-12-05', ['c', 'b']],
      ['2026-12-04', ['a']],
    ])
  })

  it('預算卡與圓環圖使用同一份 lines，總額一致；房租不計入', () => {
    const range = { start: '2026-11-30', end: '2026-12-06' }
    const expenses = [
      applePay,
      { ...applePay, id: 'shell', amountCents: 5000, group: 'TRANSPORT', category: 'FUEL' },
      { ...applePay, id: 'cash', amountCents: 2100, group: 'FOOD', category: 'GROCERIES' },
      { ...applePay, id: 'lunch', amountCents: 2900, group: 'FOOD', category: 'DINING' },
      { ...applePay, id: 'rent', amountCents: 25000, group: 'HOUSING', category: 'RENT' },
    ]
    const { lines } = getBudgetLines({ expenses, range })
    const distribution = getSpendingDistribution(lines)
    expect(distribution.totalCents).toBe(14354)
    expect(distribution.totalCents).toBe(lines.reduce((sum, line) => sum + line.amountCents, 0))
    expect(distribution.slices.map((slice) => [slice.category, slice.amountCents])).toEqual([
      ['GROCERIES', 6454],
      ['FUEL', 5000],
      ['DINING', 2900],
    ])
    expect(distribution.restCents).toBe(0)
  })

  it('小額分類在圓環上合併，明細保留原始分類', () => {
    const items = ['A', 'B', 'C', 'D', 'E', 'F'].map((category, index) => ({
      group: 'X',
      category,
      amountCents: (6 - index) * 100,
    }))
    const distribution = getSpendingDistribution(items, { maxSlices: 4 })
    expect(distribution.slices.map((slice) => slice.category)).toEqual(['A', 'B', 'C'])
    expect(distribution.restCents).toBe(300 + 200 + 100)
    expect(distribution.detail).toHaveLength(6)
  })
})

describe('getUserNote：手動與自動記帳的備註只放使用者自己的文字', () => {
  it('手動記帳的備註原樣回傳（去頭尾空白）', () => {
    const cash = createCashExpense({
      amountCents: 500,
      group: 'FOOD',
      category: 'DINING',
      date: '2026-12-05',
      note: '  和同事吃午餐 ',
    })
    expect(getUserNote(cash)).toBe('和同事吃午餐')
  })

  it('舊版自動記帳寫進備註的「Apple Pay · 卡片」不當成備註', () => {
    expect(
      getUserNote({
        source: 'APPLE_PAY',
        card: 'CommBank Debit',
        note: 'Apple Pay · CommBank Debit',
      }),
    ).toBe('')
    expect(getUserNote({ source: 'APPLE_PAY', card: '', note: 'Apple Pay ·' })).toBe('')
  })

  it('自動記帳後使用者自己補的備註照常顯示', () => {
    expect(getUserNote({ source: 'APPLE_PAY', card: 'CommBank Debit', note: '幫室友代付' })).toBe(
      '幫室友代付',
    )
    expect(getUserNote({ source: 'APPLE_PAY', card: '', note: '' })).toBe('')
  })

  it('不是自動記帳時，即使文字長得一樣也保留', () => {
    expect(getUserNote({ source: 'MANUAL', card: 'X', note: 'Apple Pay · X' })).toBe(
      'Apple Pay · X',
    )
  })
})

describe('Apple Pay 自動記帳的付款狀態', () => {
  it('Apple Pay 自動記帳的已付款支出不能改成待付，其他支出照常可以切換', () => {
    expect(canChangePaymentStatus({ source: 'APPLE_PAY', status: 'PAID' })).toBe(false)
    expect(canChangePaymentStatus({ source: 'MANUAL', status: 'PAID' })).toBe(true)
    expect(canChangePaymentStatus({ status: 'PLANNED' })).toBe(true)
    // 舊資料若已經是待付，仍可改回已付款
    expect(canChangePaymentStatus({ source: 'APPLE_PAY', status: 'PLANNED' })).toBe(true)
    expect(canChangePaymentStatus(null)).toBe(false)
  })
})

describe('消費詳情的明細修改', () => {
  const original = expenseDetailDraft({ ...applePay, note: '' }, '2026-12-01')

  it('初始值帶入商家、金額、日期與備註', () => {
    expect(original).toMatchObject({ title: 'Coles', amount: '43.54', date: '2026-12-05' })
    expect(expenseDetailDraft(null, '2026-12-01')).toEqual({
      title: '',
      note: '',
      amount: '',
      date: '2026-12-01',
    })
  })

  it('沒改或只差格式時不算修改，改了任何欄位才顯示儲存', () => {
    expect(isExpenseDetailChanged({ ...original }, original)).toBe(false)
    expect(isExpenseDetailChanged({ ...original, title: ' Coles ' }, original)).toBe(false)
    expect(isExpenseDetailChanged({ ...original, amount: '43.540' }, original)).toBe(false)
    expect(isExpenseDetailChanged({ ...original, amount: '40' }, original)).toBe(true)
    expect(isExpenseDetailChanged({ ...original, note: '午餐' }, original)).toBe(true)
    expect(isExpenseDetailChanged({ ...original, date: '2026-12-06' }, original)).toBe(true)
    expect(isExpenseDetailChanged({ ...original, title: 'Woolworths' }, original)).toBe(true)
    // 金額清空或打錯也要讓使用者看到儲存（由儲存時的驗證提示錯誤）
    expect(isExpenseDetailChanged({ ...original, amount: '' }, original)).toBe(true)
  })
})
