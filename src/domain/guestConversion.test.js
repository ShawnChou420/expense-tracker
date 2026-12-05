import { describe, expect, it } from 'vitest'
import {
  createConversionState,
  isSafeReturnTab,
  normalizeConversionState,
  shouldShowPayPrompt,
} from './guestConversion.js'

const now = new Date('2026-12-06T10:00:00Z')

describe('shouldShowPayPrompt', () => {
  it('第一次完成費率時顯示', () => {
    expect(shouldShowPayPrompt(createConversionState(), { now, sessionDismissed: false })).toBe(
      true,
    )
  })
  it('只顯示一次', () => {
    const state = { ...createConversionState(), payPromptShownAt: '2026-11-01T00:00:00Z' }
    expect(shouldShowPayPrompt(state, { now, sessionDismissed: false })).toBe(false)
  })
  it('本次 Session 略過後不再顯示', () => {
    expect(shouldShowPayPrompt(createConversionState(), { now, sessionDismissed: true })).toBe(
      false,
    )
  })
  it('冷卻時間內不顯示，可設定時數', () => {
    const state = { ...createConversionState(), lastPromptAt: '2026-12-06T00:00:00Z' }
    expect(shouldShowPayPrompt(state, { now, sessionDismissed: false })).toBe(false)
    expect(shouldShowPayPrompt(state, { now, sessionDismissed: false, cooldownHours: 6 })).toBe(
      true,
    )
  })
  it('裝置時間倒退時仍視為冷卻中', () => {
    const state = { ...createConversionState(), lastPromptAt: '2026-12-08T00:00:00Z' }
    expect(shouldShowPayPrompt(state, { now, sessionDismissed: false })).toBe(false)
  })
})

describe('normalizeConversionState', () => {
  it('丟棄未知欄位與錯誤型別', () => {
    expect(
      normalizeConversionState({ payPromptShownAt: 'nope', source: 'EVIL', extra: 1 }),
    ).toEqual(createConversionState())
    expect(normalizeConversionState('x')).toEqual(createConversionState())
  })
  it('保留有效值', () => {
    const state = {
      payPromptShownAt: '2026-12-01T00:00:00Z',
      lastPromptAt: null,
      dismissedAt: null,
      source: 'PAY_RATE_COMPLETED',
    }
    expect(normalizeConversionState(state)).toEqual(state)
  })
})

describe('isSafeReturnTab', () => {
  it('只接受站內分頁', () => {
    expect(isSafeReturnTab('payroll')).toBe(true)
    expect(isSafeReturnTab('https://evil.example')).toBe(false)
    expect(isSafeReturnTab('//evil.example')).toBe(false)
    expect(isSafeReturnTab('admin')).toBe(false)
    expect(isSafeReturnTab(undefined)).toBe(false)
  })
})
