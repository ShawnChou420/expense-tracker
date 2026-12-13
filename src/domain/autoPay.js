import { parseLocalDate } from './date.js'
import { EXPENSE_GROUPS } from './expenses.js'

export const AUTO_PAY_CURRENCIES = ['AUD', 'TWD', 'USD']
export const REVIEW_CATEGORIES = EXPENSE_GROUPS.flatMap((group) =>
  group.categories.map((category) => category.id),
).filter((id) => id !== 'INVESTMENT_LOSS')

export function autoPayPlatform(userAgent = globalThis.navigator?.userAgent || '') {
  if (/Android/i.test(userAgent)) return 'android'
  if (/iPhone/i.test(userAgent)) return 'iphone'
  if (/iPad|iPod|Mobile/i.test(userAgent)) return 'mobile'
  return 'desktop'
}

/** Reject credentials, query strings, malformed IDs and domains impersonating iCloud. */
export function shortcutInstallUrl(value) {
  if (typeof value !== 'string') return ''
  return /^https:\/\/www\.icloud\.com\/shortcuts\/[a-f0-9]{32}$/i.test(value) ? value : ''
}

/** A QR may encode the public guide only. Never append the current query, fragment or any secrets. */
export function autoPayGuideUrl(href) {
  try {
    const base = new URL(href)
    if (base.protocol !== 'https:' || base.hostname === 'localhost') return ''
    return base.origin + '/app?view=autopay'
  } catch {
    return ''
  }
}

/** A video is an optional public link. Do not embed third-party players or pass a referrer. */
export function tutorialUrl(value) {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.hash) return ''
    return url.href
  } catch {
    return ''
  }
}

export function deviceState(device) {
  if (device.revokedAt) return 'revoked'
  if (device.expired) return 'expired'
  if (device.firstEventAt) return 'received'
  if (device.testedAt) return 'tested'
  return 'paired'
}

/** Exact integer conversion for three supported currencies with two decimal places. */
export function autoPayMinor(value) {
  const match = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(String(value ?? '').trim())
  if (!match) return null
  const cents = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'))
  return cents > 0 && cents <= 100000000 ? cents : null
}

export function reviewDraft(item) {
  const currency = AUTO_PAY_CURRENCIES.includes(item.currency) ? item.currency : ''
  // An unknown currency may have a different scale. Do not silently change it to AUD.
  const usable = !item.currency || Boolean(currency)
  return {
    date: item.date,
    amount: usable && item.amountMinor ? (item.amountMinor / 100).toFixed(2) : '',
    currency,
    merchant: item.merchant || '',
    category: REVIEW_CATEGORIES.includes(item.category) ? item.category : 'OTHER',
    refund: item.refund === true,
    remember: false,
  }
}

export function confirmationBody(draft) {
  const amountMinor = autoPayMinor(draft.amount)
  const merchant = String(draft.merchant ?? '').trim()
  if (
    !amountMinor ||
    !parseLocalDate(draft.date) ||
    !AUTO_PAY_CURRENCIES.includes(draft.currency) ||
    !REVIEW_CATEGORIES.includes(draft.category) ||
    merchant.length > 120
  )
    return null
  return {
    date: draft.date,
    amountMinor,
    currency: draft.currency,
    merchant,
    category: draft.category,
    refund: draft.refund === true,
    remember: Boolean(draft.remember && merchant && !draft.refund),
  }
}

export function payErrorKey(error) {
  if (error?.status === 429) return 'tooMany'
  if (error?.status === 409 || error?.status === 404) return 'stale'
  if (error?.status === 403) return 'needsEmail'
  if (error?.status === 400) return 'invalid'
  if (error?.message === 'AUTOPAY_PAUSED') return 'paused'
  return 'network'
}
