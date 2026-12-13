import { quickGrossCents } from './quickEstimate.js'

/** Parse an unsigned decimal exactly. Blank, negative and scientific notation are not amounts. */
export function toHundredths(raw, maximum = 100000000) {
  const text = String(raw ?? '')
    .normalize('NFKC')
    .trim()
  if (!/^\d{1,7}(?:[.]\d{0,2})?$/.test(text)) return null
  const [whole, fraction = ''] = text.split('.')
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  return minor <= maximum ? minor : null
}

export function weeklyEstimate(input) {
  const rateCents = toHundredths(input.rate, 100000)
  const hoursHundredths = toHundredths(input.hours, 16800)
  const spending = toHundredths(input.spending)
  if (rateCents == null || rateCents === 0 || hoursHundredths == null || spending == null)
    return null
  const gross = quickGrossCents(rateCents, hoursHundredths)
  return { rateCents, hoursHundredths, spending, gross, balance: gross - spending }
}

export const DEEP_LINKS = Object.freeze([
  'dashboard',
  'finances',
  'journey',
  'more',
  'payroll',
  'expenses',
  'trips',
  'shopping',
  'admin',
  'autopay',
  'appearance',
  'settings',
  'work-setup',
  'guest',
  'verify',
  'diary',
  'rates',
  'login',
  'register',
  'account',
  'budget',
  'goals',
  'stats',
])
export function targetView(value) {
  return DEEP_LINKS.includes(value) ? value : 'dashboard'
}
