import { computed, nextTick, ref, type Ref } from 'vue'
import { useLedgerSnapshot as createSnapshot } from '../composables/useLedgerSnapshot.js'
import { useWorkRecordsPersistence as createPersistence } from '../composables/useWorkRecordsPersistence.js'
import {
  readCachedRates,
  readSavedDisplayCurrency,
  resolveDisplayCurrency,
  saveCachedRates,
  saveDisplayCurrency,
} from '../domain/displayCurrency.js'
import { apiRequest, authToken } from '../services/authSession.js'
import { guestDraftStore } from '../services/guestDraftStore.js'
import { createStore } from './shared'
import { showToast } from './toast'

/*
 * 班表、收支與費率。讀取和存檔都用 Vue 版同一組函式（包含會員班表的重試與訪客存檔），
 * 這裡只決定什麼時候讀、把結果交給畫面。
 */
export type WorkRecord = {
  id: number | string
  workDate: string
  startTime: string
  endTime: string
  shiftType?: string
  jobName?: string
  confirmed?: boolean
}

const records = ref([]) as Ref<WorkRecord[]>
const persistence = createPersistence(records, (error: Error) => showToast(error.message))
const snapshot = createSnapshot(
  () => status.set({ failed: true }),
  () => status.set({ failed: false }),
)
/** failed：收支讀取失敗；pendingSync：有班表修改還沒存到帳號 */
const status = createStore({ failed: false, pendingSync: false })
export const useLedgerStatus = status.use
export const ledgerLoaded = snapshot.loaded
export const refreshLedger = snapshot.refresh

/** domain 計算共用的資料來源，和 App.vue 的 lifeSource 相同 */
export const ledgerSource = computed(() => ({
  workRecords: records.value,
  trips: snapshot.trips.value,
  expenses: snapshot.expenses.value,
  entries: snapshot.entries.value,
  salaryDeposits: snapshot.salaryDeposits.value || [],
  passengerNames: Object.fromEntries(
    snapshot.passengers.value.map((row: { id: string; name: string }) => [row.id, row.name]),
  ),
}))

// --- 費率與顯示幣別 ---
type Rates = { ppeAllowance: number; withholdingTaxRate: number }
const toRates = (row?: Partial<Record<keyof Rates, unknown>> | null): Rates => ({
  ppeAllowance: Number(row?.ppeAllowance) || 0,
  withholdingTaxRate: Number(row?.withholdingTaxRate) || 0,
})
const rates = createStore<Rates>(toRates())
export const useRates = rates.use

const cachedRates = readCachedRates() as Record<string, number> | null
const currency = createStore({
  code: (readSavedDisplayCurrency() || 'AUD') as string,
  table: cachedRates || ({ AUD: 1 } as Record<string, number>),
  failed: false,
})
export function useCurrency() {
  const { code, table, failed } = currency.use()
  // 匯率還沒回來時維持所選幣別，不先畫成澳幣
  return resolveDisplayCurrency(code, table, { pending: !(table[code] > 0) && !failed })
}
async function loadExchangeRates() {
  if (currency.get().code === 'AUD') return
  try {
    const response = await fetch('https://open.er-api.com/v6/latest/AUD', {
      referrerPolicy: 'no-referrer',
    })
    const data = await response.json()
    if (!data?.rates) throw new Error('NO_RATES')
    saveCachedRates(data.rates)
    currency.set({ table: data.rates, failed: false })
  } catch {
    // 有快取就沿用；完全沒有匯率時才退回澳幣
    currency.set({ failed: true })
  }
}

// --- 載入 ---
export async function loadGuestLedger() {
  await persistence.restoreGuestRecords()
  if (authToken.value) return
  rates.set(toRates(guestDraftStore.draft.value?.paySetup?.rates))
  currency.set({ code: readSavedDisplayCurrency() || 'AUD' })
  status.set({ failed: false, pendingSync: false })
  snapshot.ensureLoaded()
  void loadExchangeRates()
}

/** 先讀完、確認還是同一個帳號，才換掉畫面上的資料 */
export async function loadMemberLedger(settings: { displayCurrency?: string } | null) {
  const token = authToken.value
  const [work, salary] = await Promise.all([
    apiRequest('/work-records'),
    apiRequest('/salary-rates'),
  ])
  if (token !== authToken.value) throw new Error('SESSION_CHANGED')
  await persistence.loadMemberRecords(work)
  rates.set(toRates(salary))
  const code = settings?.displayCurrency || readSavedDisplayCurrency() || 'AUD'
  saveDisplayCurrency(code)
  currency.set({ code })
  status.set({ failed: false, pendingSync: false })
  snapshot.ensureLoaded()
  void loadExchangeRates()
}

// --- 存檔 ---
/** 把還沒存到帳號的班表送出；回傳是否全部存好。 */
export async function flushRecords(): Promise<boolean> {
  const token = authToken.value
  // 讓班表的監看先跑完，才知道有哪些變更
  await nextTick()
  try {
    await persistence.flush()
  } catch {
    // 沒送出的紀錄會留著重試
  }
  if (token !== authToken.value) return false
  const pendingSync = persistence.hasPendingChanges()
  status.set({ pendingSync })
  return !pendingSync
}

export async function confirmShift(id: WorkRecord['id']): Promise<boolean> {
  records.value = records.value.map((row) => (row.id === id ? { ...row, confirmed: true } : row))
  return flushRecords()
}

/**
 * 訪客資料整份存在這台裝置。從 Vue 版按返回鍵回來、或另一個分頁改了資料時，
 * 這頁手上的是舊資料；重新載入，避免之後存檔蓋掉新紀錄。
 */
export function watchGuestData() {
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) location.reload()
  })
  window.addEventListener('storage', (event) => {
    if (event.key === 'et.guest-data.v2' && !authToken.value) location.reload()
  })
}
