import { createInMemoryExpenseRepository } from './inMemoryExpenseRepository.js'
import {
  createInMemoryPassengerRepository,
  createInMemoryTripRepository,
} from './inMemoryTripRepositories.js'
import { apiRequest, authToken } from '../services/authSession.js'
import { guestLedgerStore } from '../services/guestLedgerStore.js'

const listeners = new Set()
const notify = () => listeners.forEach((listener) => listener())
export const notifyLedgerChanged = notify
// 登入身分變更時不另外通知：各頁面已自行監看 authToken 重新讀取，重複通知會讓每個清單多讀一次

export function subscribeToLedgerChanges(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// 訪客資料：記憶體為主，每次變更同步保存到這台裝置（guestLedgerStore），重新整理後仍在。
// 只有訪客寫入的路徑會呼叫這些儲存；會員一律走 API。
const passengers = createInMemoryPassengerRepository(guestLedgerStore.read('passengers'), (items) =>
  guestLedgerStore.write('passengers', items),
)
const trips = createInMemoryTripRepository(guestLedgerStore.read('trips'), (items) =>
  guestLedgerStore.write('trips', items),
)
const expenses = createInMemoryExpenseRepository(guestLedgerStore.read('expenses'), (items) =>
  guestLedgerStore.write('expenses', items),
)
// 通用手動交易（一般收入、移轉、外幣支出）
const entries = createInMemoryExpenseRepository(guestLedgerStore.read('entries'), (items) =>
  guestLedgerStore.write('entries', items),
)

/**
 * 清除訪客帳本：記憶體與這台裝置保存的資料。只在「清除這台裝置的訪客資料」或
 * 登入後訪客資料已全部匯入帳號時呼叫；不影響任何會員資料。
 */
export function clearGuestLedger() {
  passengers.reset()
  trips.reset()
  expenses.reset()
  entries.reset()
  guestLedgerStore.clear()
}

// These adapters remain in memory only; the wrapper shares their single instance across pages.
export const passengerRepository = {
  list: () => (authToken.value ? apiRequest('/passengers') : passengers.list()),
  async save(passenger) {
    const saved = authToken.value
      ? await apiRequest(`/passengers/${encodeURIComponent(passenger.id)}`, {
          method: 'PUT',
          body: passenger,
        })
      : await passengers.save(passenger)
    notify()
    return saved
  },
}

export const tripRepository = {
  list: () => (authToken.value ? apiRequest('/trips') : trips.list()),
  async listByDateRange(start, end) {
    const all = await this.list()
    return all.filter((trip) => trip.date >= start && trip.date <= end)
  },
  async save(trip) {
    const saved = authToken.value
      ? await apiRequest(`/trips/${encodeURIComponent(trip.id)}`, { method: 'PUT', body: trip })
      : await trips.save(trip)
    notify()
    return saved
  },
  async remove(id) {
    if (authToken.value) await apiRequest(`/trips/${encodeURIComponent(id)}`, { method: 'DELETE' })
    else await trips.remove(id)
    notify()
  },
  async addPayment(tripId, passengerId, payment) {
    if (!authToken.value) throw new Error('部分收款需登入後保存')
    const result = await apiRequest(
      `/trips/${encodeURIComponent(tripId)}/charges/${encodeURIComponent(passengerId)}/payments`,
      { method: 'POST', body: payment },
    )
    notify()
    return result
  },
}

export const expenseRepository = {
  list: () => (authToken.value ? apiRequest('/expenses') : expenses.list()),
  async save(expense) {
    const saved = authToken.value
      ? await apiRequest(`/expenses/${encodeURIComponent(expense.id)}`, {
          method: 'PUT',
          body: expense,
        })
      : await expenses.save(expense)
    notify()
    return saved
  },
  async remove(id) {
    if (authToken.value)
      await apiRequest(`/expenses/${encodeURIComponent(id)}`, { method: 'DELETE' })
    else await expenses.remove(id)
    notify()
  },
  async recordPayment(id, payment) {
    if (!authToken.value) throw new Error('請先登入再記錄實際付款日期')
    const saved = await apiRequest(`/expenses/${encodeURIComponent(id)}/payments`, {
      method: 'POST',
      body: payment,
    })
    notify()
    return saved
  },
}

export const salaryDepositRepository = {
  list: () => (authToken.value ? apiRequest('/salary-deposits') : Promise.resolve(null)),
  async save(deposit) {
    if (!authToken.value) throw new Error('請先登入再記錄薪資入帳')
    const saved = await apiRequest(`/salary-deposits/${encodeURIComponent(deposit.id)}`, {
      method: 'PUT',
      body: deposit,
    })
    notify()
    return saved
  },
  async remove(id) {
    if (!authToken.value) throw new Error('請先登入')
    await apiRequest(`/salary-deposits/${encodeURIComponent(id)}`, { method: 'DELETE' })
    notify()
  },
}

/**
 * 個人商家分類記憶（只影響之後的 Apple Pay 自動記帳）。Apple Pay 自動記帳只開放會員，訪客沒有規則。
 */
export const merchantRuleRepository = {
  list: () => (authToken.value ? apiRequest('/merchant-category-rules') : Promise.resolve([])),
  /** @param {{ merchant: string, group: string, category: string }} rule */
  save: (rule) => apiRequest('/merchant-category-rules', { method: 'PUT', body: rule }),
  /** @param {number} id */
  remove: (id) =>
    apiRequest(`/merchant-category-rules/${encodeURIComponent(id)}`, { method: 'DELETE' }),
}

export const financialEntryRepository = {
  list: () => (authToken.value ? apiRequest('/financial-entries') : entries.list()),
  async save(entry) {
    // 會員以後端回傳為準（換算後的 AUD cents 由後端計算）
    const saved = authToken.value
      ? await apiRequest(`/financial-entries/${encodeURIComponent(entry.id)}`, {
          method: 'PUT',
          body: entry,
        })
      : await entries.save(entry)
    notify()
    return saved
  },
  async remove(id) {
    if (authToken.value)
      await apiRequest(`/financial-entries/${encodeURIComponent(id)}`, { method: 'DELETE' })
    else await entries.remove(id)
    notify()
  },
}

export async function getGuestLedgerSnapshot() {
  const [guestPassengers, guestTrips, guestExpenses, guestEntries] = await Promise.all([
    passengers.list(),
    trips.list(),
    expenses.list(),
    entries.list(),
  ])
  return {
    passengers: guestPassengers,
    trips: guestTrips,
    expenses: guestExpenses,
    entries: guestEntries,
  }
}
