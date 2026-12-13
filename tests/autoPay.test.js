import { describe, expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'
import { translations } from '../src/components/autopay/text.js'
import {
  autoPayGuideUrl,
  autoPayMinor,
  autoPayPlatform,
  confirmationBody,
  deviceState,
  payErrorKey,
  reviewDraft,
  shortcutInstallUrl,
  tutorialUrl,
} from '../src/domain/autoPay.js'
import { saveSetupProgress } from '../src/services/quickEntrySetupStore.js'

describe('AutoPay installation, privacy and device state', () => {
  it('keeps iCloud and guide links public, with no link credentials or query replay', () => {
    const path = 'https://www.icloud.com/shortcuts/' + '1234abcd'.repeat(4)
    expect(shortcutInstallUrl(path)).toBe(path)
    for (const bad of [
      undefined,
      'javascript:void(0)',
      path + '?token=abc',
      path + '#secret',
      path.replace('.com/', '.com.example/'),
      path.replace('https', 'http'),
    ])
      expect(shortcutInstallUrl(bad)).toBe('')
    expect(autoPayGuideUrl('https://example.test/email?secret=1#private')).toBe(
      'https://example.test/app?view=autopay',
    )
    expect(autoPayGuideUrl('https://name:pass@example.test/app')).toBe(
      'https://example.test/app?view=autopay',
    )
    expect(autoPayGuideUrl('capacitor://localhost/app')).toBe('')
    expect(tutorialUrl('javascript:void(0)')).toBe('')
    expect(tutorialUrl('https://name:pass@example.org')).toBe('')
    expect(tutorialUrl('https://example.org/tutorial')).toBe('https://example.org/tutorial')
  })
  it('never offers iOS shortcut installation to Android', () => {
    expect(autoPayPlatform('iPhone; OS 26')).toBe('iphone')
    expect(autoPayPlatform('Mozilla/5 Android Mobile')).toBe('android')
    expect(autoPayPlatform('Macintosh Safari')).toBe('desktop')
    expect(autoPayPlatform('iPad Mobile')).toBe('mobile')
  })
  it('distinguishes a link, test, first transaction and revoked or expired device', () => {
    const data = { testedAt: 'now' }
    expect(deviceState({})).toBe('paired')
    expect(deviceState(data)).toBe('tested')
    expect(deviceState({ ...data, firstEventAt: 'now' })).toBe('received')
    expect(deviceState({ ...data, firstEventAt: 'now', revokedAt: 'now' })).toBe('revoked')
    expect(deviceState({ expired: true })).toBe('expired')
  })
  it('stores guide progress via an allowlist and drops all credential fields', () => {
    const storage = globalThis.localStorage
    try {
      let saved = ''
      globalThis.localStorage = {
        getItem: () => null,
        setItem: (_, value) => {
          saved = value
        },
      }
      saveSetupProgress('synthetic', {
        guideStep: 5,
        code: 'apc_fake',
        authToken: 'apd_fake',
        pairingId: 'qe_fixture',
      })
      expect(JSON.parse(saved).guideStep).toBe(5)
      expect(saved).not.toMatch(/fake|fixture/)
    } finally {
      globalThis.localStorage = storage
    }
  })
})

describe('AutoPay review', () => {
  it('converts decimal and comma input to integer cents without floats or coercion', () => {
    for (const [amount, minor] of [
      ['0.01', 1],
      ['2,10', 210],
      ['123.4', 12340],
      ['1000000.00', 100000000],
    ])
      expect(autoPayMinor(amount)).toBe(minor)
    for (const value of [
      0,
      '',
      null,
      undefined,
      '-10',
      '1e3',
      '12.345',
      '1,234.56',
      'abc',
      '1000000.01',
    ])
      expect(autoPayMinor(value)).toBeNull()
  })
  it('requires explicit currency and does not relabel unsupported currencies', () => {
    const event = { date: '2026-12-13', amountMinor: 1200, merchant: 'Sample', category: 'DINING' }
    const missing = reviewDraft(event)
    expect(missing.currency).toBe('')
    expect(confirmationBody(missing)).toBeNull()
    const yen = reviewDraft({ ...event, currency: 'JPY' })
    expect(confirmationBody({ ...yen, currency: 'AUD' })).toBeNull()
    expect(
      confirmationBody({ ...missing, currency: 'USD', refund: true, remember: true }),
    ).toMatchObject({
      amountMinor: 1200,
      currency: 'USD',
      refund: true,
      remember: false,
    })
  })
  it('never exposes server error content as a UI string', () => {
    expect(payErrorKey({ status: 503, message: 'private information' })).toBe('network')
    expect(payErrorKey({ status: 409 })).toBe('stale')
    expect(payErrorKey({ status: 429 })).toBe('tooMany')
  })
  it.each(['zh-TW', 'en-AU', 'ja', 'ko'])(
    'renders all translated instructions and safe placeholders for %s',
    (locale) => {
      const idx = ['zh-TW', 'en-AU', 'ja', 'ko'].indexOf(locale)
      const dict = Object.fromEntries(
        Object.entries(translations).map(([key, row]) => [key, row[idx]]),
      )
      const i18n = createI18n({ legacy: false, locale, messages: { [locale]: dict } })
      for (const [key, label] of Object.entries(dict)) {
        expect(label).toBeTruthy()
        const value = i18n.global.t(key, {
          step: 3,
          name: 'Test',
          time: '5:00',
          amount: 'AUD 30.00',
          code: 'JPY',
          count: 2,
        })
        expect(value).not.toMatch(/[{}]/)
        if (locale === 'en-AU') expect(value).not.toMatch(/\p{Script=Han}/u)
      }
    },
  )
})
