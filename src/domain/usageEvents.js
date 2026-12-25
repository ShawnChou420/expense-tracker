/**
 * 匿名功能使用次數：只有「哪個功能、用了幾次」。
 * 名單以外的一律不記；不得加入金額、日期、輸入內容或任何能認出個人的資料。
 * 後端名單在 UsageCounter.ALLOWED，兩邊要一致（UsageCounterTest 會檢查）。
 */
export const USAGE_EVENTS = Object.freeze({
  open: ['web', 'ios', 'android'],
  // prettier-ignore
  page: ['dashboard', 'finances', 'journey', 'more', 'ledger', 'payroll', 'trips', 'expenses', 'shopping', 'stats', 'autopay'],
  // prettier-ignore
  tool: ['add', 'diary', 'shift', 'copy', 'profile', 'goals', 'budget', 'report', 'jobs', 'categories', 'transfer', 'appearance', 'hide', 'email', 'expense', 'trip', 'register', 'login', 'income', 'rates', 'work-setup', 'fill-week', 'change-currency', 'payslip-import', 'visa-setup', 'account'],
  // prettier-ignore
  funnel: ['rates_saved', 'shift_saved', 'expense_saved', 'login_required', 'signup_started', 'signup_completed', 'guest_import_completed', 'guest_import_failed'],
})

/** @param {string} event @param {string} detail */
export const isUsageEvent = (event, detail) => Boolean(USAGE_EVENTS[event]?.includes(detail))

/** 後台顯示用的名稱 @type {Record<string, string>} */
export const USAGE_LABELS = Object.freeze({
  'open/web': '開啟網頁版',
  'open/ios': '開啟 iPhone App',
  'open/android': '開啟 Android App',
  'page/dashboard': '今日頁',
  'page/finances': '財務頁',
  'page/journey': '旅程頁',
  'page/more': '我的頁',
  'page/ledger': '收支明細',
  'page/payroll': '薪資與班表',
  'page/trips': '車資',
  'page/expenses': '支出紀錄',
  'page/shopping': '採買清單',
  'page/stats': '報表與工具',
  'page/autopay': 'Apple Pay 自動記帳',
  'tool/add': '打開新增選單',
  'tool/diary': '日記與待辦',
  'tool/shift': '新增班次',
  'tool/copy': '複製班表',
  'tool/profile': '旅程設定',
  'tool/goals': '存款目標',
  'tool/budget': '每週預算',
  'tool/report': '收支報告',
  'tool/jobs': '工作與時薪',
  'tool/categories': '分類',
  'tool/transfer': '訪客資料轉移',
  'tool/appearance': '主題外觀',
  'tool/hide': '隱藏或顯示金額',
  'tool/email': '信箱驗證',
  'tool/expense': '新增支出',
  'tool/trip': '新增車資',
  'tool/income': '新增收入',
  'tool/rates': '薪資費率',
  'tool/work-setup': '工作設定',
  'tool/fill-week': '填滿本週班表',
  'tool/change-currency': '切換幣別',
  'tool/payslip-import': '薪資單匯入',
  'tool/visa-setup': '集簽設定',
  'tool/register': '打開註冊',
  'tool/login': '打開登入',
  'tool/account': '會員資料',
  'funnel/rates_saved': '設定好薪資費率',
  'funnel/shift_saved': '存了班次',
  'funnel/expense_saved': '存了支出',
  'funnel/login_required': '想用自動記帳但未登入',
  'funnel/signup_started': '打開註冊畫面',
  'funnel/signup_completed': '註冊成功',
  'funnel/guest_import_completed': '匯入訪客資料成功',
  'funnel/guest_import_failed': '匯入訪客資料失敗',
})

/** 註冊成功與匯入發生在登入之後，所以算在會員；其餘步驟看訪客 */
const AFTER_SIGN_IN = new Set(['signup_completed', 'guest_import_completed', 'guest_import_failed'])

/**
 * 訪客到註冊：固定依使用順序排列，沒有發生的步驟顯示 0。
 * 每一步是次數、不是人數，所以不計算轉換率。
 * @param {Array<{ event: string, detail: string, guest: number, member: number }>} items
 */
export function usageFunnel(items) {
  const find = (event, detail) =>
    items.find((item) => item.event === event && item.detail === detail)
  return [
    {
      detail: 'open',
      label: '訪客開啟 App',
      uses: items.reduce((sum, item) => sum + (item.event === 'open' ? item.guest : 0), 0),
    },
    ...USAGE_EVENTS.funnel.map((detail) => ({
      detail,
      label: USAGE_LABELS[`funnel/${detail}`],
      uses: find('funnel', detail)?.[AFTER_SIGN_IN.has(detail) ? 'member' : 'guest'] ?? 0,
    })),
  ]
}

/** @typedef {{ event: string, detail: string, uses: number }} UsageItem */

/** 把同一個功能的次數加在一起，畫面離開時才一次送出 */
export function createUsageTally() {
  /** @type {Map<string, UsageItem>} */
  const rows = new Map()
  return {
    /** @param {string} event @param {string} detail */
    add(event, detail) {
      if (!isUsageEvent(event, detail)) return
      const key = `${event}/${detail}`
      const row = rows.get(key) ?? { event, detail, uses: 0 }
      row.uses++
      rows.set(key, row)
    },
    /** 取出並清空，一次最多 40 項（後端上限） @returns {UsageItem[]} */
    take() {
      const items = [...rows.values()].slice(0, 40)
      for (const item of items) rows.delete(`${item.event}/${item.detail}`)
      return items
    },
  }
}
