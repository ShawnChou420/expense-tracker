/**
 * LocalStorage 的安全包裝：無痕模式、被封鎖、容量不足、JSON 壞掉都不丟錯，
 * 失敗時退回這次開啟的記憶體，畫面照常運作。
 */

/** @typedef {{ getItem(key: string): string | null, setItem(key: string, value: string): void, removeItem(key: string): void }} StorageLike */

/** @returns {StorageLike | null} */
export function browserStorage() {
  try {
    const storage = globalThis.localStorage
    if (!storage) return null
    const probe = '__et_probe__'
    storage.setItem(probe, '1')
    storage.removeItem(probe)
    return storage
  } catch {
    return null
  }
}

/**
 * @param {StorageLike | null} storage
 */
export function createJsonStore(storage) {
  /** @type {Map<string, string>} */
  const memory = new Map()
  return {
    /** @param {string} key */
    read(key) {
      // 這次開啟寫過的值優先（Storage 容量不足時，記憶體才是最新的）
      let text = memory.get(key) ?? null
      if (text === null && storage) {
        try {
          text = storage.getItem(key)
        } catch {
          // 讀取失敗就用記憶體裡的值
        }
      }
      if (text === null) return null
      try {
        return JSON.parse(text)
      } catch {
        return null
      }
    },
    /** @param {string} key @param {unknown} value @returns {boolean} 是否寫入了 Storage */
    write(key, value) {
      const text = JSON.stringify(value)
      memory.set(key, text)
      if (!storage) return false
      try {
        storage.setItem(key, text)
        return true
      } catch {
        return false
      }
    },
    /** @param {string} key */
    remove(key) {
      memory.delete(key)
      try {
        storage?.removeItem(key)
      } catch {
        // 忽略
      }
    },
  }
}
