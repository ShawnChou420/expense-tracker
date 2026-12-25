/**
 * 自訂分類是支出當下的快照，刪除或改名不會覆寫歷史。
 * category 保持短碼以相容舊帳本。圖表及篩選按 customCategoryId 區分。
 */
const groupCodes = new Set([
  'HOUSING',
  'FOOD',
  'TRANSPORT',
  'LIFE',
  'INSURANCE',
  'FINANCE',
  'OTHER',
])

export function customCategory(item) {
  const name = typeof item?.name === 'string' ? item.name.trim() : ''
  if (
    !groupCodes.has(item?.group) ||
    !/^custom-[a-zA-Z0-9_-]{1,64}$/.test(item?.id || '') ||
    !name ||
    name.length > 60 ||
    /\p{Cc}/u.test(name)
  )
    return null
  return {
    group: item.group,
    category: 'CUSTOM',
    customCategoryId: item.id,
    customCategoryName: name,
  }
}

export function categorySnapshot(record) {
  return record?.category === 'CUSTOM'
    ? customCategory({
        group: record.group,
        id: record.customCategoryId,
        name: record.customCategoryName,
      })
    : null
}

export function categoryKey(item) {
  return item.group + ':' + (categorySnapshot(item)?.customCategoryId || item.category)
}

export function matchText(value) {
  return String(value || '')
    .normalize('NFKC')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/** 最長的關鍵字優先。同長按使用者順序，未設定關鍵字不會匹配所有商家。 */
export function keywordCategory(merchant, items = []) {
  const text = matchText(merchant)
  if (!text) return null
  let length = 0
  /** @type {ReturnType<typeof customCategory>} */
  let result = null
  for (const item of items) {
    const keyword = matchText(item?.keyword)
    if (keyword.length <= length || !text.includes(keyword)) continue
    const snapshot = customCategory(item)
    if (!snapshot) continue
    length = keyword.length
    result = snapshot
  }
  return result
}
