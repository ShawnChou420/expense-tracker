// 設定精靈的前端進度（每位使用者一份）：只記配對 ID 與使用者自己確認過的步驟，不存任何金鑰或配對碼。
// 關掉頁面後回來可以接著設定；登出或換帳號時清掉。
const STORAGE_KEY = 'expense-tracker.quick-entry-setup'

/**
 * @typedef {{ owner: string, pairingId?: string, installed?: boolean, automationDone?: boolean, guideStep?: number }} SetupProgress
 */

/** @param {string} owner 目前登入的 Email */
export function loadSetupProgress(owner) {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    return saved && owner && saved.owner === owner ? /** @type {SetupProgress} */ (saved) : null
  } catch {
    return null
  }
}

/**
 * @param {string} owner
 * @param {Partial<SetupProgress>} patch
 */
export function saveSetupProgress(owner, patch) {
  if (!owner) return
  try {
    const current = loadSetupProgress(owner) || { owner }
    const fields = { ...current, ...patch }
    const next = {
      owner,
      pairingId:
        typeof fields.pairingId === 'string' && !/^(?:ap[cd]|etp|qe)_/.test(fields.pairingId)
          ? fields.pairingId
          : undefined,
      installed: fields.installed === true,
      automationDone: fields.automationDone === true,
      guideStep: [1, 2, 3, 4, 5, 6].includes(Number(fields.guideStep))
        ? Number(fields.guideStep)
        : undefined,
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // ignore（無痕模式等：只是不能接續進度）
  }
}

export function clearSetupProgress() {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore
  }
}
