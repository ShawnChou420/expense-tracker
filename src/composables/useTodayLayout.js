import { computed, ref } from '../lib/state.js'
import { normalizeTodayLayout, OPTIONAL_CARDS } from '../domain/todayLayout.js'
import { browserStorage, createJsonStore } from '../services/safeStorage.js'

let localStore
const deviceStore = () => (localStore ??= createJsonStore(browserStorage()))
const keyFor = (userSeq) => 'et.today.v1.' + (userSeq || 'guest')

// A normal sign-out retains preferences. An explicit deletion removes the selected owner's copy.
export function forgetTodayLayout(userSeq, store = deviceStore()) {
  store.remove(keyFor(userSeq))
}

// LifeHub mounts after session restoration, keyed by owner. Never read member data in a preview.
export function useTodayLayout(userSeq, store, preview = false) {
  if (!preview && !store) store = deviceStore()
  const key = keyFor(userSeq)
  const layout = ref(normalizeTodayLayout(preview ? null : store.read(key)))
  const optional = (rows) => rows.filter((card) => OPTIONAL_CARDS.includes(card.id))
  const cards = computed(() => optional(layout.value).filter((card) => card.visible))
  const expanded = (id) => layout.value.some((card) => card.id === id && card.expanded)
  const temporary = ref(false)
  const draft = ref(null)
  function commit(rows) {
    if (preview) return
    layout.value = normalizeTodayLayout(rows)
    temporary.value = !store.write(key, layout.value)
  }
  function toggle(id) {
    commit(layout.value.map((row) => (row.id === id ? { ...row, expanded: !row.expanded } : row)))
  }
  function edit() {
    if (!preview) draft.value = optional(normalizeTodayLayout(layout.value))
  }
  function cancel() {
    draft.value = null
  }
  function move(from, direction) {
    const to = from + direction
    const rows = draft.value
    if (!rows?.[from] || !rows[to]) return
    rows.splice(to, 0, ...rows.splice(from, 1))
  }
  function reset() {
    if (draft.value) draft.value = optional(normalizeTodayLayout())
  }
  function save() {
    if (!draft.value) return
    commit([...draft.value, ...layout.value])
    cancel()
  }
  return { cards, draft, expanded, temporary, toggle, edit, move, reset, cancel, save }
}
