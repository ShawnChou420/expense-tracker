import { describe, expect, it } from 'vitest'
import {
  DISPLAY_CURRENCY_KEY,
  FX_RATES_KEY,
  formatCentsIn,
  maskAmount,
  readCachedRates,
  readSavedDisplayCurrency,
  resolveDisplayCurrency,
  saveCachedRates,
  saveDisplayCurrency,
} from './displayCurrency.js'

const rates = { AUD: 1, TWD: 21.3, USD: 0.66, KRW: 905.5 }

describe('display currency', () => {
  it('keeps AUD formatting unchanged', () => {
    const aud = resolveDisplayCurrency('AUD', rates)
    expect(formatCentsIn(123456, aud)).toBe('$1,234.56')
    expect(formatCentsIn(-1200, aud)).toBe('-$12.00')
  })

  it('converts AUD cents with the exchange rate and the currency’s usual decimals', () => {
    expect(formatCentsIn(100000, resolveDisplayCurrency('TWD', rates))).toBe('NT$21,300')
    expect(formatCentsIn(100000, resolveDisplayCurrency('USD', rates))).toBe('US$660.00')
    expect(formatCentsIn(-5000, resolveDisplayCurrency('KRW', rates))).toBe('-₩45,275')
    expect(formatCentsIn(0, resolveDisplayCurrency('TWD', rates))).toBe('NT$0')
  })

  it('falls back to AUD when the exchange rate is not available', () => {
    const currency = resolveDisplayCurrency('TWD', { AUD: 1 })
    expect(currency).toMatchObject({
      code: 'AUD',
      fallback: true,
      requested: 'TWD',
      pending: false,
    })
    expect(formatCentsIn(100000, currency)).toBe('$1,000.00')
  })

  it('keeps the chosen currency while a rate is still loading', () => {
    const currency = resolveDisplayCurrency('TWD', { AUD: 1 }, { pending: true })
    expect(currency).toMatchObject({ code: 'TWD', pending: true, fallback: false })
    expect(formatCentsIn(100000, currency)).toBe('NT$…')
  })
})

describe('saved display currency', () => {
  function memory() {
    /** @type {Map<string, string>} */
    const items = new Map()
    return {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => items.set(key, String(value)),
      removeItem: (key) => items.delete(key),
      clear: () => items.clear(),
      key: (index) => [...items.keys()][index] ?? null,
      get length() {
        return items.size
      },
    }
  }

  it('remembers a supported currency and the last exchange rates', () => {
    const storage = memory()
    expect(readSavedDisplayCurrency(storage)).toBeNull()
    saveDisplayCurrency('TWD', storage)
    expect(storage.getItem(DISPLAY_CURRENCY_KEY)).toBe('TWD')
    expect(readSavedDisplayCurrency(storage)).toBe('TWD')
    saveDisplayCurrency('NOPE', storage)
    expect(readSavedDisplayCurrency(storage)).toBe('TWD')

    saveCachedRates({ AUD: 1, TWD: 21.3, USD: 'nope', XX: 1 }, storage)
    expect(readCachedRates(storage)).toEqual({ AUD: 1, TWD: 21.3 })
    expect(storage.getItem(FX_RATES_KEY)).toContain('TWD')
  })
})

describe('maskAmount', () => {
  it('保留幣別符號，數字與正負號都換成 •••', () => {
    expect(maskAmount('$1,240.00')).toBe('$•••')
    expect(maskAmount('-NT$300')).toBe('NT$•••')
    expect(maskAmount('¥12,000')).toBe('¥•••')
  })
})
