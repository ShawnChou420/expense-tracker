import { describe, expect, it } from 'vitest'
import {
  GUEST_DRAFT_VERSION,
  createGuestDraft,
  isPersonalizedDraft,
  migrateDraft,
} from './guestDraft.js'

describe('migrateDraft', () => {
  it('不同版本或壞資料回傳 null', () => {
    expect(migrateDraft(null)).toBeNull()
    expect(migrateDraft({ schemaVersion: 99, guestSessionId: 'a' })).toBeNull()
    expect(migrateDraft({ schemaVersion: GUEST_DRAFT_VERSION })).toBeNull()
  })
  it('超出範圍的試算與壞掉的存款目標被丟棄', () => {
    const draft = migrateDraft({
      ...createGuestDraft('g1'),
      planner: { rateCents: 999_999, hoursHundredths: 3800, rentCents: 0, livingCents: 0 },
      savingGoal: { name: '', targetCents: 100 },
      weeklyBudgetCents: -5,
    })
    expect(draft).toMatchObject({ planner: null, savingGoal: null, weeklyBudgetCents: null })
  })
  it('keeps valid guest goal deadlines after reload and ignores impossible dates', () => {
    const draft = {
      ...createGuestDraft('deadline'),
      savingGoal: {
        name: 'Tasmania',
        targetCents: 500000,
        initialCents: 0,
        startDate: '2026-03-01',
        endDate: '2027-03-01',
      },
    }
    expect(migrateDraft(draft)?.savingGoal?.endDate).toBe('2027-03-01')
    for (const end of ['2026-02-28', '2027-02-29', 'invalid']) {
      draft.savingGoal.endDate = end
      expect(migrateDraft(draft)?.savingGoal?.endDate).toBeNull()
    }
  })
  it('保留有效內容', () => {
    const planner = { rateCents: 3000, hoursHundredths: 3800, rentCents: 20000, livingCents: 25000 }
    const savingGoal = {
      name: '買車',
      targetCents: 800_000,
      initialCents: 0,
      startDate: '2026-12-06',
      endDate: null,
    }
    const draft = migrateDraft({
      ...createGuestDraft('g1'),
      planner,
      plannerTouched: true,
      savingGoal,
    })
    expect(draft).toMatchObject({ planner, plannerTouched: true, savingGoal })
  })
})

describe('isPersonalizedDraft', () => {
  it('預設草稿不算個人化', () => {
    expect(isPersonalizedDraft(null)).toBe(false)
    expect(isPersonalizedDraft(createGuestDraft('g'))).toBe(false)
  })
  it('改過試算、預算、旅程或費率才算', () => {
    expect(isPersonalizedDraft({ ...createGuestDraft('g'), plannerTouched: true })).toBe(true)
    expect(isPersonalizedDraft({ ...createGuestDraft('g'), weeklyBudgetCents: 0 })).toBe(true)
    expect(
      isPersonalizedDraft({
        ...createGuestDraft('g'),
        paySetup: { rates: {}, profile: { payStatus: 'MANUAL' } },
      }),
    ).toBe(true)
  })
})

describe('migrateDraft：試算加成欄位', () => {
  const raw = (planner) => ({ schemaVersion: 1, guestSessionId: 'g-1', planner })
  const base = { rateCents: 3000, hoursHundredths: 3800, rentCents: 20000, livingCents: 25000 }
  it('舊草稿沒有加成欄位：補上預設值，不丟棄試算', () => {
    expect(migrateDraft(raw(base))?.planner).toEqual({
      ...base,
      loadingHundredths: 0,
      loadingBp: 2500,
    })
  })
  it('保留合理的加成設定', () => {
    expect(
      migrateDraft(raw({ ...base, loadingHundredths: 800, loadingBp: 5000 }))?.planner,
    ).toMatchObject({
      loadingHundredths: 800,
      loadingBp: 5000,
    })
  })
  it('不合理的加成比例退回預設', () => {
    expect(
      migrateDraft(raw({ ...base, loadingHundredths: -5, loadingBp: 1234 }))?.planner,
    ).toMatchObject({
      loadingHundredths: 0,
      loadingBp: 2500,
    })
  })
})
