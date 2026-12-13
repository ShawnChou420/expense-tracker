import { getGuestWorkSetup } from '../repositories/workSetupRepositories.js'
import { getGuestDashboardSettings } from '../repositories/inMemoryDashboardSettingsRepository.js'
import { guestId, readGuest, guestRevision } from './guestData.js'
import { guestProfile, guestTools } from './lifePreferences.js'
import { guestDraftStore } from './guestDraftStore.js'

export function guestItems() {
  void guestRevision.value
  const items = []
  const add = (type, data) => {
    if (data) items.push({ type, data })
  }
  for (const [key, type] of Object.entries({
    passengers: 'passenger',
    trips: 'trip',
    expenses: 'expense',
    entries: 'entry',
    work: 'work',
    blackouts: 'blackout',
    notices: 'notice',
    shopping: 'shopping',
    journals: 'journal',
    visa: 'visa',
  }))
    for (const row of readGuest(key)) add(type, row)
  const stamps = readGuest('completions')
  for (const row of readGuest('tasks')) {
    const completions = stamps
      .filter((s) => String(s).startsWith(row.id + '|'))
      .map((s) => s.split('|')[1])
    add('task', { ...row, completions })
  }
  const settings = getGuestDashboardSettings()
  add('savingGoal', settings.savingGoal)
  if (settings.weeklyBudgetCents)
    add('weeklyBudget', { weeklyBudgetCents: settings.weeklyBudgetCents })
  if (settings.workDayTarget) add('workDayTarget', { target: settings.workDayTarget })
  const setup = getGuestWorkSetup()
  const rates = guestDraftStore.draft.value?.paySetup?.rates
  if (
    setup.profile &&
    setup.profile.payStatus !== 'NOT_CONFIGURED' &&
    Number(rates?.baseRate) > 0
  ) {
    add('payRates', {
      ...rates.confirmedLoadingRates,
      baseRate: rates.baseRate,
      ppeAllowance: rates.ppeAllowance ?? 0,
      withholdingTaxRate: rates.withholdingTaxRate ?? 0,
    })
    add('payProfile', setup.profile)
  }
  for (const slip of setup.payslips) add('payslip', slip)
  const profile = guestProfile()
  if (profile.journey || readGuest('profile').length) add('journey', profile)
  const tools = guestTools()
  if (Object.values(tools).some((rows) => rows.length)) add('tools', tools)
  // Salary trials and demo payments are never real shifts, rates or transactions.
  return JSON.parse(JSON.stringify(items))
}

export async function importDraft() {
  const items = guestItems()
  const seed = guestDraftStore.draft.value?.guestSessionId || guestId()
  if (!crypto.subtle) return { requestId: seed, items }
  const bytes = new TextEncoder().encode(JSON.stringify([seed, items]))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return { requestId: Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join(''), items }
}
