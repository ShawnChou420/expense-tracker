// React 版已搬好的頁面；基準和預期值與 vue.mjs 共用。還沒搬的頁面不要列在這裡。
import { screens as vue } from './vue.mjs'

export const entry = '/next'
export const ready = '[data-nav=dashboard]'
export const screens = {
  dashboard: vue.dashboard,
  'dashboard-last-week': vue['dashboard-last-week'],
}
