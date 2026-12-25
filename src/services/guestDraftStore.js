import { computed, ref } from '../lib/state.js'
import { browserStorage, createJsonStore } from './safeStorage.js'
import { createGuestDraft, isPersonalizedDraft, migrateDraft } from '../domain/guestDraft.js'

/**
 * 訪客本機草稿：薪資試算、存款目標、每週預算、旅程設定、費率與工作設定。
 * 存在這台裝置的 LocalStorage（不可用時只在記憶體）；登入且匯入完成後清除。
 */
export const GUEST_DRAFT_KEY = 'et.guestDraft'

function newSessionId() {
  try {
    return crypto.randomUUID()
  } catch {
    return `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  }
}

/** @param {import('./safeStorage.js').StorageLike | null} storage */
export function createGuestDraftStore(storage) {
  const store = createJsonStore(storage)
  const draft = ref(migrateDraft(store.read(GUEST_DRAFT_KEY)))
  // 壞掉或舊版的草稿直接移除，避免每次開啟都重新解析
  if (!draft.value) store.remove(GUEST_DRAFT_KEY)

  return {
    /** null＝這台裝置沒有訪客草稿 */
    draft,
    personalized: computed(() => isPersonalizedDraft(draft.value)),
    /** @param {Partial<import('../domain/guestDraft.js').GuestDraft>} patch */
    update(patch) {
      const base = draft.value ?? createGuestDraft(newSessionId())
      const next = migrateDraft({ ...base, ...patch, updatedAt: new Date().toISOString() })
      if (!next) return false
      draft.value = next
      return store.write(GUEST_DRAFT_KEY, next)
    },
    clear() {
      draft.value = null
      store.remove(GUEST_DRAFT_KEY)
    },
  }
}

export const guestDraftStore = createGuestDraftStore(browserStorage())
