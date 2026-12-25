// Only these cards can be reordered. The timeline and tools are always reachable.
export const OPTIONAL_CARDS = ['fuel', 'savings', 'tasks']

/** @param {unknown} [saved] */
export function normalizeTodayLayout(saved) {
  const rows = new Map()
  for (const row of Array.isArray(saved) ? saved : []) {
    if (!row || rows.has(row.id) || !['timeline', ...OPTIONAL_CARDS, 'tools'].includes(row.id))
      continue
    rows.set(row.id, row)
  }
  const ids = [...new Set([...rows.keys(), ...OPTIONAL_CARDS])].filter((id) =>
    OPTIONAL_CARDS.includes(id),
  )
  return ['timeline', ...ids, 'tools'].map((id) => {
    const row = rows.get(id)
    return {
      id,
      visible: !OPTIONAL_CARDS.includes(id) || row?.visible !== false,
      expanded: typeof row?.expanded === 'boolean' ? row.expanded : id === 'timeline',
    }
  })
}

/**
 * Pick actionable records first, then restore the original chronological order.
 * @param {any[]} rows
 * @param {{id:number|string} | null} [upcoming]
 */
export function timelinePreview(rows, upcoming = null) {
  if (rows.length <= 3) return rows
  const priority = (row) => {
    if (row.shift && upcoming && row.shift.id === upcoming.id) return 0
    if (row.shift && row.done && !row.confirmed) return 1
    if (row.shift && !row.done) return 2
    if (!row.done) return 3
    return 4
  }
  const selected = new Set([...rows].sort((a, b) => priority(a) - priority(b)).slice(0, 3))
  return rows.filter((row) => selected.has(row))
}

// IDs without an action open the corresponding existing report, including hidden cards.
export function todayTools({ hasVisa = true, hasPayslip = false } = {}) {
  return [
    {
      label: 'work',
      items: [
        { id: 'today-shift' },
        { id: 'weekly-pay' },
        hasPayslip
          ? { id: 'latest-payslip' }
          : { id: 'latest-payslip', action: 'payslip', label: 'payslip' },
        { id: 'payroll', action: 'payroll', label: 'payroll' },
        { id: 'rates', action: 'rates', label: 'rates' },
        { id: 'work-setup', action: 'work-setup', label: 'work-setup' },
      ],
    },
    {
      label: 'life',
      items: [
        { id: 'weekly-budget' },
        { id: 'pending-fares' },
        { id: 'daily-quote' },
        { id: 'today-tasks' },
        { id: 'mood-journal' },
        { id: 'quick-actions', action: 'add' },
        { id: 'trips', action: 'trips', label: 'trips' },
        { id: 'shopping', action: 'shopping', label: 'shopping' },
      ],
    },
    {
      label: 'money',
      items: [
        { id: 'weekly-balance' },
        { id: 'ledger', action: 'ledger', label: 'ledger' },
        ...(hasVisa ? [{ id: 'visa-progress' }] : []),
        { id: 'tax-progress' },
        { id: 'advanced' },
        { id: 'change-currency', action: 'change-currency', label: 'change-currency' },
      ],
    },
  ]
}
