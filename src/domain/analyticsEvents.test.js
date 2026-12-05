import { describe, expect, it } from 'vitest'
import { sanitizeEvent } from './analyticsEvents.js'

describe('sanitizeEvent', () => {
  it('不在白名單的事件丟棄', () => {
    expect(sanitizeEvent('salary_amount_entered', {})).toBeNull()
  })
  it('只保留白名單屬性與短代碼，丟掉金額與私人內容', () => {
    expect(
      sanitizeEvent('signup_cta_clicked', {
        source: 'PAY_RATE_COMPLETED',
        state: 'B',
        amountCents: 100_000,
        email: 'someone@example.com',
        step: 'contains spaces and 私人內容',
      }),
    ).toEqual({ name: 'signup_cta_clicked', props: { source: 'PAY_RATE_COMPLETED', state: 'B' } })
  })
  it('source 必須是規格列出的註冊來源', () => {
    expect(sanitizeEvent('signup_started', { source: 'SOMETHING' })).toEqual({
      name: 'signup_started',
      props: {},
    })
  })
})
