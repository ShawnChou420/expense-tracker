import { SIGNUP_SOURCES } from './guestConversion.js'

/**
 * 匿名轉換事件：只接受白名單事件名稱與白名單屬性。
 * 不得帶入薪資金額、銀行通知、日記、照片、Token、密碼、卡號或可識別個人的資料，
 * 所以屬性只保留下列幾個「分類」欄位，而且值只能是短的英數代碼。
 */
export const ANALYTICS_EVENTS = Object.freeze([
  'guest_home_view',
  'salary_calculated',
  'advanced_pay_rate_opened',
  'pay_rate_completed',
  'budget_configured',
  'saving_goal_configured',
  'journey_configured',
  'timeline_demo_viewed',
  'signup_prompt_shown',
  'signup_prompt_dismissed',
  'signup_cta_clicked',
  'signup_started',
  'signup_completed',
  'login_required',
  'guest_import_started',
  'guest_import_completed',
  'guest_import_failed',
  'first_schedule_saved',
  'first_expense_created',
  'first_diary_saved',
  'first_photo_uploaded',
])

const ALLOWED_PROPS = Object.freeze(['source', 'step', 'state', 'result'])
const CODE = /^[A-Za-z0-9_-]{1,40}$/

/**
 * 整理成可以送出的事件；不在白名單的事件回傳 null。
 * source 必須是規格列出的註冊來源；其他屬性只接受短代碼。
 * @param {string} name
 * @param {Record<string, unknown>} [props]
 * @returns {{ name: string, props: Record<string, string> } | null}
 */
export function sanitizeEvent(name, props = {}) {
  if (!ANALYTICS_EVENTS.includes(name)) return null
  /** @type {Record<string, string>} */
  const clean = {}
  for (const key of ALLOWED_PROPS) {
    const value = props?.[key]
    if (typeof value !== 'string' || !CODE.test(value)) continue
    if (key === 'source' && !SIGNUP_SOURCES.includes(value)) continue
    clean[key] = value
  }
  return { name, props: clean }
}
