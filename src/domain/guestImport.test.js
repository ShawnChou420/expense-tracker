import { describe, expect, it } from 'vitest'
import { planGuestImport, runImportTasks } from './guestImport.js'

/** @returns {import('./guestImport.js').GuestSnapshot} */
const guest = (overrides = {}) => ({
  passengers: [],
  trips: [],
  expenses: [],
  entries: [],
  work: [],
  blackouts: [],
  shopping: [],
  visa: null,
  notices: [],
  payslips: [],
  savingGoal: null,
  workDayTarget: null,
  weeklyBudgetCents: null,
  paySetup: null,
  ...overrides,
})
/** @returns {import('./guestImport.js').MemberSnapshot} */
const member = (overrides = {}) => ({
  passengers: [],
  trips: [],
  expenses: [],
  entries: [],
  work: [],
  blackouts: [],
  shopping: [],
  visa: null,
  notices: [],
  savingGoal: null,
  workDayTarget: null,
  weeklyBudgetCents: null,
  hasPaySetup: false,
  ...overrides,
})
const keys = (/** @type {{ tasks: Array<{ key: string }> }} */ plan) =>
  plan.tasks.map((task) => task.key)

describe('planGuestImport', () => {
  it('沒有訪客資料：沒有任務', () => {
    expect(planGuestImport(guest(), member()).tasks).toEqual([])
  })

  it('只設定了週預算也會匯入', () => {
    expect(keys(planGuestImport(guest({ weeklyBudgetCents: 30000 }), member()))).toEqual([
      'weeklyBudget',
    ])
  })

  it('按 ID 去重：會員已有同 ID 的支出與班表不重送', () => {
    const plan = planGuestImport(
      guest({ expenses: [{ id: 'e1' }, { id: 'e2' }], work: [{ id: 3 }, { id: 4 }] }),
      member({ expenses: [{ id: 'e1' }], work: [{ id: '3' }] }),
    )
    expect(keys(plan)).toEqual(['expense:e2', 'work:4'])
  })

  it('會員已有週預算、費率、存款目標：不覆寫，列為保留', () => {
    const plan = planGuestImport(
      guest({
        weeklyBudgetCents: 30000,
        savingGoal: { name: 'Trip' },
        paySetup: { rates: { baseRate: 30 }, profile: { payStatus: 'MANUAL' } },
      }),
      member({ weeklyBudgetCents: 25000, savingGoal: { name: 'Car' }, hasPaySetup: true }),
    )
    expect(plan.tasks).toEqual([])
    expect(plan.kept).toEqual(['savingGoal', 'weeklyBudget', 'pay'])
  })

  it('費率已存、工作設定失敗後重試：仍補工作設定，不當成會員已有完整設定', () => {
    const paySetup = { rates: { baseRate: 30 }, profile: { payStatus: 'MANUAL' } }
    const plan = planGuestImport(
      guest({ paySetup }),
      member({ hasPaySetup: true }),
      new Set(['pay:rates']),
    )
    expect(keys(plan)).toEqual(['pay:profile'])
    expect(plan.kept).toEqual([])
  })

  it('重試只補未完成的項目', () => {
    const plan = planGuestImport(
      guest({ payslips: [{ id: 'p1' }, { id: 'p2' }], weeklyBudgetCents: 30000 }),
      member(),
      new Set(['payslip:p1', 'weeklyBudget']),
    )
    expect(keys(plan)).toEqual(['payslip:p2'])
  })

  it('會員資料讀取失敗（undefined）的類別這次不匯入，避免無法比對而重複', () => {
    const plan = planGuestImport(
      guest({
        entries: [{ id: 'x' }],
        shopping: [{ id: 's' }],
        notices: [{ id: 'n' }],
        visa: { goal: 'SECOND' },
      }),
      member({ entries: undefined, shopping: null, notices: undefined, visa: undefined }),
    )
    expect(plan.tasks).toEqual([])
  })

  it('乘客排在行程之前', () => {
    const plan = planGuestImport(
      guest({ trips: [{ id: 't' }], passengers: [{ id: 'p' }] }),
      member(),
    )
    expect(keys(plan)).toEqual(['passenger:p', 'trip:t'])
  })
})

describe('runImportTasks', () => {
  const tasks = [
    { key: 'expense:a', type: 'expense', payload: 'a' },
    { key: 'pay:rates', type: 'payRates', payload: 'r' },
    { key: 'pay:profile', type: 'payProfile', payload: 'p' },
  ]

  it('全部成功', async () => {
    const calls = []
    const handler = async (/** @type {any} */ payload) => void calls.push(payload)
    const result = await runImportTasks(tasks, {
      expense: handler,
      payRates: handler,
      payProfile: handler,
    })
    expect(result.failed).toBeNull()
    expect([...result.completed]).toEqual(['expense:a', 'pay:rates', 'pay:profile'])
    expect(calls).toEqual(['a', 'r', 'p'])
  })

  it('一步失敗就停下，保留已完成的項目', async () => {
    const ok = async () => {}
    const result = await runImportTasks(tasks, {
      expense: ok,
      payRates: ok,
      payProfile: async () => {
        throw new Error('network')
      },
    })
    expect(result.failed?.key).toBe('pay:profile')
    expect([...result.completed]).toEqual(['expense:a', 'pay:rates'])
  })

  it('登出或換帳號時立即停止，不寫到下一個帳號', async () => {
    let signedIn = true
    const calls = []
    const result = await runImportTasks(
      tasks,
      {
        expense: async () => {
          calls.push('expense')
          signedIn = false
        },
        payRates: async () => calls.push('rates'),
        payProfile: async () => calls.push('profile'),
      },
      { shouldContinue: () => signedIn },
    )
    expect(result.aborted).toBe(true)
    expect(calls).toEqual(['expense'])
  })
})
