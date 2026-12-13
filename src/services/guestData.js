import { ref } from 'vue'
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
  for (const reset of resetters) reset()
  guestRevision.value += 1
}
