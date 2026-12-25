import { migrateGuestLedger, migrateGuestExtras } from '../domain/guestLedger.js'
import { ref } from '../lib/state.js'
import { browserStorage, createJsonStore } from './safeStorage.js'

const KEY = 'et.guest-data.v2'
const storage = browserStorage()
const store = createJsonStore(storage)
const sections = new Set([
  'work',
  'trips',
  'passengers',
  'entries',
  'expenses',
  'journals',
  'tasks',
  'completions',
  'goals',
  'jobs',
  'categories',
  'savings',
  'landing',
  'shopping',
  'notices',
  'blackouts',
  'visa',
  'workTarget',
  'profile',
])
export const guestVolatile = ref(!storage)
export const guestRevision = ref(0)
const saved = store.read(KEY)
const initial = () => ({
  version: 2,
  id: globalThis.crypto?.randomUUID?.() || 'draft-' + Date.now(),
})
let data =
  saved?.version === 2 && typeof saved.id === 'string' && saved.id.length <= 80 ? saved : initial()
// PR #91 stored guest records in two separate keys. Only retire a valid old copy
// after its replacement is durable. A prior v2.2 save takes precedence.
const ledger = migrateGuestLedger(store.read('et.guestLedger'))
const extras = migrateGuestExtras(store.read('et.guestExtras'))
if (ledger || extras) {
  const legacy = {
    work: ledger?.workRecords,
    expenses: ledger?.expenses,
    entries: ledger?.entries,
    trips: ledger?.trips,
    passengers: ledger?.passengers,
    shopping: extras?.shopping?.items,
    blackouts: extras?.blackouts,
    notices: extras?.notices,
    visa: extras?.visa ? [extras.visa] : [],
  }
  for (const [section, rows] of Object.entries(legacy)) {
    if (!rows?.length) continue
    const current = Array.isArray(data[section]) ? data[section] : []
    if (section === 'visa' && current.length) continue
    const key = (row) => (section === 'blackouts' ? row?.date : String(row?.id))
    const seen = new Set(current.map(key))
    data[section] = [...current, ...rows.filter((row) => !seen.has(key(row)))]
  }
  if (store.write(KEY, data)) {
    if (ledger) store.remove('et.guestLedger')
    if (extras) store.remove('et.guestExtras')
  } else guestVolatile.value = true
}
export const guestId = () => data.id
export function readGuest(section) {
  if (!sections.has(section) || !Array.isArray(data[section])) return []
  return JSON.parse(JSON.stringify(data[section]))
}
export function writeGuest(section, rows) {
  if (!sections.has(section) || !Array.isArray(rows)) return false
  try {
    data[section] = JSON.parse(JSON.stringify(rows))
    if (!store.write(KEY, data)) guestVolatile.value = true
    guestRevision.value += 1
    return !guestVolatile.value
  } catch {
    guestVolatile.value = true
    return false
  }
}
export function hasGuestData() {
  void guestRevision.value
  return [...sections].some((key) => data[key]?.length)
}
const resetters = new Set()
export function onGuestCleared(reset) {
  resetters.add(reset)
  return () => resetters.delete(reset)
}
export function clearGuestData() {
  data = initial()
  store.remove(KEY)
  store.remove('et.guestLedger')
  store.remove('et.guestExtras')
  for (const reset of resetters) reset()
  guestRevision.value += 1
}
