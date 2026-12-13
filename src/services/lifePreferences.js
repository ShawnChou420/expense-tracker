import { ref, computed, watch } from 'vue'
import { authToken, apiRequest, getAuthConfig } from './authSession.js'
import { guestDraftStore } from './guestDraftStore.js'
import { browserStorage, createJsonStore } from './safeStorage.js'
import { guestVolatile, readGuest, writeGuest, onGuestCleared } from './guestData.js'
import { normalizeJourney } from '../domain/lifeJourney.js'
import { DEFAULT_ZONE, zoneOrDefault, localNow } from '../domain/shiftClock.js'
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core'

export const themes = ['classic', 'passport', 'minimal', 'adventure', 'rpg']
const storage = createJsonStore(browserStorage())
const publicKey = 'et.theme-release.v1'
const guestChoice = 'et.guest.theme'
const fallback = { revision: 0, defaultId: 'classic', items: [{ id: 'classic', published: true }] }
const validCatalog = (data) =>
  data &&
  Number.isSafeInteger(data.revision) &&
  themes.includes(data.defaultId) &&
  Array.isArray(data.items) &&
  data.items.every((item) => themes.includes(item?.id) && item?.published) &&
  data.items.some((item) => item.id === 'classic') &&
  data.items.some((item) => item.id === data.defaultId)
const cached = storage.read(publicKey)
export const catalog = ref(validCatalog(cached) ? cached : fallback)
export const personalTheme = ref(null)
export const themeId = computed(() =>
  catalog.value.items.some((t) => t.id === personalTheme.value)
    ? personalTheme.value
    : catalog.value.defaultId,
)
export const timeZone = ref(DEFAULT_ZONE)
export const journey = ref(null)
export const privateMode = ref(false)
export const preferenceError = ref(false)
export const now = ref(Date.now())
export const localClock = computed(() => localNow(timeZone.value, now.value))
export const today = computed(() => localClock.value.toPlainDate().toString())
export const night = computed(() => localClock.value.hour < 6 || localClock.value.hour >= 18)
export const toolState = ref({ jobs: [], categories: [], savings: [] })
export const toolsRevision = ref(0)
let revision = 0

export function setCatalog(value) {
  if (!validCatalog(value)) throw Error('INVALID_CATALOG')
  catalog.value = value
  storage.write(publicKey, value)
}

export function guestProfile() {
  const profile = readGuest('profile')[0]
  return {
    timeZone: zoneOrDefault(profile?.timeZone),
    journey: normalizeJourney(profile?.journey ?? guestDraftStore.draft.value?.journey),
  }
}
export function guestTools() {
  return {
    jobs: readGuest('jobs').filter((j) => j?.id && j?.name && Number.isInteger(j.rateCents)),
    categories: readGuest('categories').filter((c) => c?.id && c?.name),
    savings: readGuest('savings').filter(
      (row) => row?.date && Number.isSafeInteger(row.amountCents),
    ),
  }
}
function reset(token) {
  revision++
  preferenceError.value = false
  // Do not flash a previous account's preference or return its private view state.
  personalTheme.value = token ? null : storage.read(guestChoice)
  const profile = token ? null : guestProfile()
  timeZone.value = profile?.timeZone ?? DEFAULT_ZONE
  journey.value = profile?.journey ?? null
  privateMode.value = false
  toolState.value = token ? { jobs: [], categories: [], savings: [] } : guestTools()
  toolsRevision.value = 0
}
watch(authToken, reset, { immediate: true, flush: 'sync' })
onGuestCleared(() => {
  storage.remove(guestChoice)
  if (!authToken.value) reset(null)
})

export async function loadPreferences() {
  const call = ++revision
  const token = authToken.value
  try {
    const prefs = token
      ? await apiRequest('/life/preferences')
      : { catalog: (await getAuthConfig())?.themes }
    if (token !== authToken.value || call !== revision) return false
    setCatalog(prefs.catalog)
    if (token) {
      personalTheme.value = prefs.theme ?? null
      journey.value = normalizeJourney(prefs.journey)
      timeZone.value = zoneOrDefault(prefs.timeZone)
      toolState.value = prefs.tools ?? { jobs: [], categories: [], savings: [] }
      toolsRevision.value = prefs.toolsRevision ?? 0
    }
    preferenceError.value = false
    return true
  } catch {
    if (token === authToken.value && call === revision) preferenceError.value = true
    return false
  }
}
function unchanged(token) {
  if (token !== authToken.value) throw Error('SESSION_CHANGED')
}
export async function chooseTheme(id, version = catalog.value.revision) {
  const owner = authToken.value
  if (id != null && !catalog.value.items.some((item) => item.id === id))
    throw Error('THEME_UNAVAILABLE')
  if (owner) await apiRequest('/life/theme', { method: 'PUT', body: { id, revision: version } })
  else if (!storage.write(guestChoice, id)) guestVolatile.value = true
  unchanged(owner)
  personalTheme.value = id
}
export async function saveProfile(nextJourney, zone = timeZone.value) {
  const owner = authToken.value
  const body = { timeZone: zoneOrDefault(zone), journey: normalizeJourney(nextJourney) }
  if (owner) await apiRequest('/life/profile', { method: 'PUT', body })
  else {
    writeGuest('profile', [body])
    guestDraftStore.update({ journey: body.journey })
  }
  unchanged(owner)
  journey.value = body.journey
  timeZone.value = body.timeZone
}

export async function saveTools(patch, expected = toolsRevision.value) {
  const token = authToken.value
  if (expected !== toolsRevision.value)
    throw Object.assign(new Error('TOOLS_CHANGED'), { status: 409 })
  const tools = JSON.parse(JSON.stringify({ ...toolState.value, ...patch }))
  let next = { revision: expected + 1, tools }
  if (token)
    next = await apiRequest('/life/tools', { method: 'PUT', body: { tools, revision: expected } })
  else
    for (const key of ['jobs', 'categories', 'savings'])
      if (key in patch) writeGuest(key, tools[key])
  unchanged(token)
  toolState.value = next.tools
  toolsRevision.value = next.revision
}
export function scenery(id, dark = false, small = false) {
  if (id === 'classic') return ''
  return (
    '/scenery/' +
    id +
    (id === 'adventure' && dark ? '-night' : '') +
    (small ? '-small' : '') +
    '.webp'
  )
}

export function bindAppearance() {
  const tick = () => {
    now.value = Date.now()
  }
  const timer = setInterval(tick, 30000)
  document.addEventListener('visibilitychange', tick)
  const stop = watch(
    [themeId, night],
    ([id, dark]) => {
      document.documentElement.dataset.theme = id
      document.documentElement.dataset.sky = dark ? 'night' : 'day'
      const isDark = id === 'rpg'
      const bg = {
        classic: '#f7f8fa',
        minimal: '#f5f9fc',
        passport: '#f8f6f0',
        adventure: '#edf7fa',
        rpg: '#171d36',
      }
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', bg[id])
      if (Capacitor.getPlatform() === 'android') {
        void SystemBars.setStyle({
          style: isDark ? SystemBarsStyle.Dark : SystemBarsStyle.Light,
        }).catch(() => {})
      }
    },
    { immediate: true },
  )
  return () => {
    stop()
    clearInterval(timer)
    document.removeEventListener('visibilitychange', tick)
  }
}
