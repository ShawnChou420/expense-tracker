// 怎麼走到每一頁、要核對的數字在哪裡。
import { LAST_WEEK } from './fixture.mjs'

export const entry = '/app'
export const ready = '[data-nav=dashboard]'

const nav = (page, key) => page.locator(`[data-nav=${key}]`).click()
const fromMore = async (page, key) => {
  await nav(page, 'more')
  await page.locator(`[data-open=${key}]`).click()
}
const board = (page, view) => page.locator(`.et-board.is-${view}`).waitFor()
const pickDate = async (page, date) => {
  await page.locator('.et-date-label input').fill(date)
  await page.locator('.et-date-label input').dispatchEvent('change')
}
const dashboard = {
  weekNet: '[data-testid=weekly-balance]',
  weekGross: '.et-overview .et-pair button >> nth=0 >> strong',
  weekSpent: '.et-overview .et-pair button >> nth=1 >> strong',
}
const finances = {
  periodNet: '.et-cash-title strong',
  periodIncome: '.et-overview .et-pair button >> nth=0 >> strong',
  periodSpent: '.et-overview .et-pair button >> nth=1 >> strong',
}
const openFinances = async (page) => {
  await nav(page, 'finances')
  await board(page, 'finances')
}
const openLedger = async (page) => {
  await openFinances(page)
  await page.locator('.et-overview .et-pair button').nth(0).click()
  await page.locator('[data-testid=finances-actual]').waitFor()
}
const openPayroll = async (page, tab) => {
  await fromMore(page, 'payroll')
  await page.locator('.payroll-page').waitFor()
  await page.locator('.payroll-views [role=tab]').nth(tab).click()
}

/** 每一頁：open 走到該頁；values 是要核對的數字（名稱 → 選擇器）。 */
export const screens = {
  dashboard: {
    open: async (page) => {
      await nav(page, 'dashboard')
      await board(page, 'dashboard')
    },
    values: { ...dashboard, forecast: '.et-forecast' },
  },
  'dashboard-last-week': {
    open: async (page) => {
      await nav(page, 'dashboard')
      await pickDate(page, LAST_WEEK)
      await page.locator('.et-return').waitFor()
    },
    values: dashboard,
  },
  finances: { open: openFinances, values: finances },
  'finances-last-week': {
    open: async (page) => {
      await openFinances(page)
      await page.locator('.et-date-line > .et-square').first().click()
    },
    values: finances,
  },
  'finances-month': {
    open: async (page) => {
      await openFinances(page)
      await page.locator('.et-toggle button').nth(1).click()
    },
    values: finances,
  },
  journey: {
    open: async (page) => {
      await nav(page, 'journey')
      await board(page, 'journey')
    },
  },
  more: { open: (page) => nav(page, 'more') },
  'payroll-schedule': { open: (page) => openPayroll(page, 0) },
  'payroll-week': {
    open: (page) => openPayroll(page, 1),
    values: {
      shifts: '.weekly-summary-card .weekly-summary__value >> nth=0',
      ppe: '.weekly-summary-card .weekly-summary__value >> nth=1',
      gross: '.weekly-summary-card .weekly-summary__value >> nth=2',
      tax: '.weekly-summary-card .weekly-summary__value >> nth=3',
      net: '.weekly-summary-card .weekly-summary__total-value',
    },
  },
  'payroll-settings': { open: (page) => openPayroll(page, 2) },
  ledger: {
    open: openLedger,
    values: {
      net: '[data-testid=finances-actual] .actual__net strong',
      income: '[data-testid=finances-actual] .actual__split strong >> nth=0',
      spent: '[data-testid=finances-actual] .actual__split strong >> nth=1',
      estimatedPay: '.side-card >> nth=0 >> strong',
      receivable: '.side-card >> nth=1 >> strong',
    },
  },
  expenses: {
    open: async (page) => {
      await openFinances(page)
      await page.locator('.et-overview .et-pair button').nth(1).click()
      await page.locator('.expense-row').first().waitFor()
    },
  },
  trips: {
    open: async (page) => {
      await openLedger(page)
      await page.locator('.shortcuts button').nth(1).click()
      await page.locator('.trip-card').first().waitFor()
    },
  },
  shopping: { open: (page) => fromMore(page, 'shopping') },
  stats: {
    open: async (page) => {
      await fromMore(page, 'stats')
      await page.locator('.home-header').waitFor()
    },
  },
}
