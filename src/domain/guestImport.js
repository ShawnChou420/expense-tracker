/**
 * 訪客資料匯入計畫：登入或註冊後，把本次開啟的訪客資料補進會員帳號。
 *
 * - 每一筆都有穩定的 key（類型＋client ID 或日期），會員已有同 ID 的資料就略過，
 *   後端也是 upsert，所以重試或連點不會增加相同記錄
 * - completed：本次登入身分已完成的 key；部分失敗後重試只補未完成的項目
 * - 會員已有費率、預算、存款目標等設定時不覆寫（kept 列出被保留的設定，畫面提示用）
 * - 費率與工作設定是兩個請求：費率已存但工作設定失敗時，重試仍要補工作設定，
 *   不能因為會員「看起來已有費率」就把半次匯入當成完整設定
 * - 讀取失敗的會員資料（undefined）不可當成「沒有資料」：該類別這次不匯入
 */

/**
 * @typedef {{ key: string, type: string, payload: any }} ImportTask
 * @typedef {{
 *   passengers: any[], trips: any[], expenses: any[], entries: any[], work: any[],
 *   blackouts: any[], shopping: any[], visa: any, notices: any[], payslips: any[],
 *   savingGoal: any, workDayTarget: number | null, weeklyBudgetCents: number | null,
 *   paySetup: { rates: any, profile: any } | null,
 * }} GuestSnapshot
 * @typedef {{
 *   passengers: any[], trips: any[], expenses: any[], entries?: any[], work: any[],
 *   blackouts: any[], shopping?: any[] | null, visa?: any, notices?: any[],
 *   savingGoal: any, workDayTarget: number | null, weeklyBudgetCents: number | null,
 *   hasPaySetup: boolean,
 * }} MemberSnapshot
 */

/**
 * @param {GuestSnapshot} guest
 * @param {MemberSnapshot} member
 * @param {Set<string>} [completed]
 * @returns {{ tasks: ImportTask[], kept: Array<'pay' | 'weeklyBudget' | 'savingGoal' | 'workDayTarget'> }}
 */
export function planGuestImport(guest, member, completed = new Set()) {
  /** @type {ImportTask[]} */
  const tasks = []
  /** @type {Array<'pay' | 'weeklyBudget' | 'savingGoal' | 'workDayTarget'>} */
  const kept = []
  const add = (
    /** @type {string} */ key,
    /** @type {string} */ type,
    /** @type {any} */ payload,
  ) => {
    if (!completed.has(key)) tasks.push({ key, type, payload })
  }
  /** @param {any[]} guestItems @param {any[] | undefined | null} memberItems @param {string} type */
  const byId = (guestItems, memberItems, type) => {
    if (!Array.isArray(memberItems)) return
    const memberIds = new Set(memberItems.map((item) => String(item.id)))
    for (const item of guestItems || []) {
      if (!memberIds.has(String(item.id))) add(`${type}:${item.id}`, type, item)
    }
  }

  // 順序：乘客要在行程之前（行程參照乘客）
  byId(guest.passengers, member.passengers, 'passenger')
  byId(guest.trips, member.trips, 'trip')
  byId(guest.expenses, member.expenses, 'expense')
  byId(guest.entries, member.entries, 'entry')
  byId(guest.work, member.work, 'work')
  if (Array.isArray(member.blackouts)) {
    const dates = new Set(member.blackouts.map((item) => item.date))
    for (const item of guest.blackouts || [])
      if (!dates.has(item.date)) add(`blackout:${item.date}`, 'blackout', item)
  }
  byId(guest.shopping, member.shopping, 'shopping')
  // visa：會員讀取失敗是 undefined，沒有設定才是 null
  if (guest.visa && member.visa === null) add('visa', 'visa', guest.visa)
  byId(guest.notices, member.notices, 'notice')

  if (guest.savingGoal) {
    if (!member.savingGoal) add('savingGoal', 'savingGoal', guest.savingGoal)
    else if (!completed.has('savingGoal')) kept.push('savingGoal')
  }
  if (guest.workDayTarget) {
    if (!member.workDayTarget) add('workDayTarget', 'workDayTarget', guest.workDayTarget)
    else if (!completed.has('workDayTarget')) kept.push('workDayTarget')
  }
  if (guest.weeklyBudgetCents) {
    if (member.weeklyBudgetCents == null)
      add('weeklyBudget', 'weeklyBudget', guest.weeklyBudgetCents)
    else if (!completed.has('weeklyBudget')) kept.push('weeklyBudget')
  }

  if (guest.paySetup) {
    const payStarted = completed.has('pay:rates')
    if (!member.hasPaySetup || payStarted) {
      add('pay:rates', 'payRates', guest.paySetup.rates)
      add('pay:profile', 'payProfile', guest.paySetup.profile)
    } else {
      kept.push('pay')
    }
  }
  for (const payslip of guest.payslips || []) add(`payslip:${payslip.id}`, 'payslip', payslip)
  return { tasks, kept }
}

/**
 * 依序執行匯入；任何一步失敗就停下，回傳已完成的 key（含之前完成的）與錯誤，讓使用者重試。
 * shouldContinue 回傳 false（例如已登出或換帳號）時立即停止，不把資料寫到下一個帳號。
 * @param {ImportTask[]} tasks
 * @param {Record<string, (payload: any) => Promise<unknown>>} handlers
 * @param {{ completed?: Set<string>, shouldContinue?: () => boolean, onProgress?: (done: number, total: number) => void }} [options]
 * @returns {Promise<{ completed: Set<string>, failed: ImportTask | null, error: unknown, aborted: boolean }>}
 */
export async function runImportTasks(
  tasks,
  handlers,
  { completed = new Set(), shouldContinue = () => true, onProgress } = {},
) {
  const done = new Set(completed)
  let index = 0
  for (const task of tasks) {
    if (!shouldContinue()) return { completed: done, failed: task, error: null, aborted: true }
    const handler = handlers[task.type]
    try {
      if (!handler) throw new Error(`unknown import task ${task.type}`)
      await handler(task.payload)
    } catch (error) {
      return { completed: done, failed: task, error, aborted: false }
    }
    done.add(task.key)
    index += 1
    onProgress?.(index, tasks.length)
  }
  return { completed: done, failed: null, error: null, aborted: false }
}
