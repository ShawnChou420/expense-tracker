import { ref } from '../lib/state.js'

// Apple Pay 自動記帳設定精靈：全 App 只有一個（App.jsx 掛載），支出頁卡片與帳號頁都用這裡打開。
// 放在模組層級，避免從帳號頁再疊一層 popup。
const isOpen = ref(false)
/** 精靈關閉或狀態改變時遞增，讓支出頁卡片重新讀取設定狀態 */
const revision = ref(0)

export function useQuickEntryWizard() {
  return {
    isOpen,
    revision,
    open() {
      isOpen.value = true
    },
    close() {
      isOpen.value = false
      revision.value += 1
    },
    changed() {
      revision.value += 1
    },
  }
}
