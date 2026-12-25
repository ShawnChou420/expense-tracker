/**
 * 匿名功能使用次數：只有「哪個功能、用了幾次」。
 * 名單以外的一律不記；不得加入金額、日期、輸入內容或任何能認出個人的資料。
 * 後端名單在 UsageCounter.ALLOWED，兩邊要一致（UsageCounterTest 會檢查）。
 */
export const USAGE_EVENTS = Object.freeze({
  open: ['web', 'ios', 'android'],
  // prettier-ignore
  page: ['dashboard', 'finances', 'journey', 'more', 'ledger', 'payroll', 'trips', 'expenses', 'shopping', 'stats', 'autopay', 'account'],
  // prettier-ignore
  tool: ['add', 'diary', 'shift', 'copy', 'profile', 'goals', 'budget', 'report', 'jobs', 'categories', 'transfer', 'appearance', 'hide', 'email', 'expense', 'trip', 'register', 'login', 'income', 'rates', 'work-setup', 'fill-week', 'change-currency', 'payslip-import', 'visa-setup'],
  // prettier-ignore
  funnel: ['guest_home_view', 'salary_calculated', 'pay_rate_completed', 'saving_goal_configured', 'journey_configured', 'signup_prompt_shown', 'signup_prompt_dismissed', 'signup_cta_clicked', 'signup_started', 'login_required', 'guest_import_started', 'guest_import_completed', 'guest_import_failed'],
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
  'page/account': '會員資料',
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
  'funnel/guest_home_view': '看到訪客首頁',
  'funnel/salary_calculated': '試算薪資',
  'funnel/pay_rate_completed': '完成薪資設定',
  'funnel/saving_goal_configured': '設定存款目標',
  'funnel/journey_configured': '設定旅程',
  'funnel/signup_prompt_shown': '看到註冊邀請',
  'funnel/signup_prompt_dismissed': '關閉註冊邀請',
  'funnel/signup_cta_clicked': '點註冊按鈕',
  'funnel/signup_started': '開始註冊',
  'funnel/login_required': '需要登入才能用',
  'funnel/guest_import_started': '開始匯入訪客資料',
  'funnel/guest_import_completed': '匯入完成',
  'funnel/guest_import_failed': '匯入失敗',
})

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
