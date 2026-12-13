import { readGuest, writeGuest } from '../services/guestData.js'
import { apiRequest, authToken } from '../services/authSession.js'

const listeners = new Set()
const notify = () => listeners.forEach((listener) => listener())
export const notifyLedgerChanged = notify
// 登入身分變更時不另外通知：各頁面已自行監看 authToken 重新讀取，重複通知會讓每個清單多讀一次

export function subscribeToLedgerChanges(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// Guest state is versioned and never filled by an API response. Read on demand so clearing works
// from every page, including a successful import while the account stays signed in.
function guestTable(name) {
  const list = () => readGuest(name).filter((row) => row && row.id != null)
  return {
    async list() {
      return list()
    },
    async save(row) {
      const rows = list()
      const at = rows.findIndex((item) => item.id === row.id)
      if (at < 0) rows.push(row)
      else rows[at] = row
      writeGuest(name, rows)
      return { ...row }
    },
    async remove(id) {
      writeGuest(
        name,
        list().filter((row) => row.id !== id),
      )
    },
  }
}
const passengers = guestTable('passengers')
const trips = guestTable('trips')
const expenses = guestTable('expenses')
const entries = guestTable('entries')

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
