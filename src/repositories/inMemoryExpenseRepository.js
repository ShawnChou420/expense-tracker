/**
 * 訪客用的記憶體儲存。可傳入初始資料與 onChange：appRepositories 用它把訪客資料
 * 同步保存到這台裝置（guestLedgerStore）；沒有傳入時行為與原本相同（重新整理就消失）。
 * @param {any[]} [initialRecords]
 * @param {(records: any[]) => void} [onChange] 每次新增、修改、刪除後收到完整清單（複本）
 */
export function createInMemoryExpenseRepository(initialRecords = [], onChange = () => {}) {
  const records = new Map(initialRecords.map((record) => [record.id, { ...record }]))
  const snapshot = () => [...records.values()].map((record) => ({ ...record }))
  return {
    async list() {
      return snapshot()
    },
    async save(record) {
      records.set(record.id, { ...record })
      onChange(snapshot())
      return { ...record }
    },
    async remove(id) {
      records.delete(id)
      onChange(snapshot())
    },
    /** 清空（不觸發 onChange：由呼叫端決定是否同時清除保存的資料） */
    reset() {
      records.clear()
    },
  }
}
