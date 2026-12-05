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
