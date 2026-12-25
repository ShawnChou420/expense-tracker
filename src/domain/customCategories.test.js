import { describe, it, expect } from 'vitest'
import { customCategory, keywordCategory, categoryKey } from './customCategories.js'
import { createCashExpense, createExpense } from './expenses.js'
import { getBudgetLines, getSpendingDistribution } from './weeklyBudget.js'
import { getFinanceItems } from './finances.js'
import { findPossibleDuplicates } from './receiptEntry.js'

function requiredCategory(item) {
  const selection = customCategory(item)
  if (!selection) throw new Error('Invalid test category')
  return selection
}
const categories = [
  { id: 'custom-other', group: 'FOOD', name: 'Morning tea', keyword: '' },
  { id: 'custom-1', name: 'Farm lunch', group: 'FOOD', keyword: 'MARKET' },
  { id: 'custom-2', name: 'Flowers', group: 'FOOD', keyword: 'Flower market' },
]
const date = '2026-12-07',
  range = { start: date, end: date }
const base = { date, amountCents: 1250, title: 'Flower Market', time: '06:30' }

describe('個人分類、時間與支出統計', () => {
  it('只比對非空白關鍵字，規則按正規化後的長度決定', () => {
    expect(keywordCategory('  ＦＬＯＷＥＲ  Market VIC  ', categories)?.customCategoryId).toBe(
      'custom-2',
    )
    expect(keywordCategory('Market', categories)?.customCategoryId).toBe('custom-1')
    expect(keywordCategory('Cafe', categories)).toBeNull()
  })
  it('保留歷史分類名稱與時間，切換回內建分類時移除快照', () => {
    const record = createCashExpense({ ...base, ...requiredCategory(categories[2]) })
    const edited = createExpense({ ...record, note: 'new' })
    expect(edited).toMatchObject({
      customCategoryName: 'Flowers',
      time: '06:30',
      category: 'CUSTOM',
      amountCents: 1250,
    })
    expect(createExpense({ ...edited, category: 'GROCERIES' })).not.toHaveProperty(
      'customCategoryId',
    )
    expect(getFinanceItems({ expenses: [edited], range })[0]).toMatchObject({
      title: 'Flower Market',
      customCategoryName: 'Flowers',
    })
  })
  it('同一群組中的不同分類各自統計，自訂保險仍排除於生活費', () => {
    const expenses = categories.map((item) =>
      createCashExpense({ ...base, ...requiredCategory(item) }),
    )
    expenses.push(
      createCashExpense({ ...base, ...requiredCategory({ ...categories[0], group: 'INSURANCE' }) }),
    )
    const { lines } = getBudgetLines({ expenses, range })
    expect(lines.length).toBe(3)
    const { totalCents, detail } = getSpendingDistribution(lines)
    expect(totalCents).toBe(3750)
    expect(new Set(detail.map(categoryKey)).size).toBe(3)
  })
  it('拒絕損壞快照，非法時間不會進入時間軸', () => {
    expect(() => createCashExpense({ ...base, group: 'FOOD', category: 'CUSTOM' })).toThrow()
    expect(customCategory({ ...categories[0], id: 'invalid' })).toBeNull()
    expect(customCategory({ ...categories[1], name: '\t' })).toBeNull()
    expect(
      createCashExpense({ ...base, time: '25:88', ...requiredCategory(categories[0]) }),
    ).not.toHaveProperty('time')
  })
  it('重試沿用相同識別碼，重複偵測仍涵蓋其他來源', () => {
    const request = createCashExpense({ ...base, ...requiredCategory(categories[1]) })
    const retry = createCashExpense({ ...request })
    expect(retry.id).toBe(request.id)
    expect(findPossibleDuplicates([request], { ...retry, merchant: 'FLOWER MARKET' })).toHaveLength(
      1,
    )
  })
})
