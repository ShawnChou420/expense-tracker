import { useState } from 'react'
import { normalizeTodayLayout } from '../domain/todayLayout.js'
import { browserStorage, createJsonStore } from '../services/safeStorage.js'

const store = createJsonStore(browserStorage())

/** 今日頁卡片的收合與顯示。和 Vue 版讀寫同一份設定（composables/useTodayLayout.js）。 */
export function useTodayLayout(owner: number | null) {
  const key = 'et.today.v1.' + (owner || 'guest')
  const [rows, setRows] = useState(() => normalizeTodayLayout(store.read(key)))
  const [temporary, setTemporary] = useState(false)
  const find = (id: string) => rows.find((row) => row.id === id)
  return {
    /** 裝置存不了設定，只在這次開啟期間有效 */
    temporary,
    visible: (id: string) => Boolean(find(id)?.visible),
    expanded: (id: string) => Boolean(find(id)?.expanded),
    toggle(id: string) {
      const next = normalizeTodayLayout(
        rows.map((row) => (row.id === id ? { ...row, expanded: !row.expanded } : row)),
      )
      setRows(next)
      setTemporary(!store.write(key, next))
    },
  }
}
