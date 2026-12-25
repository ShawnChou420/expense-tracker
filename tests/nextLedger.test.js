import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ handler: async () => [] }))
vi.mock('../src/services/authSession.js', async () => {
  const { ref } = await import('vue')
  return {
    authToken: ref(null),
    userSeq: ref(null),
    getAuthConfig: async () => null,
    apiRequest: (path, options) => api.handler(path, options),
  }
})
vi.mock('../src/next/toast.tsx', () => ({ showToast: vi.fn() }))

const shift = (id, more = {}) => ({
  id,
  workDate: '2026-11-12',
  startTime: '15:00',
  endTime: '23:50',
  confirmed: false,
  grossPay: 254.59,
  ...more,
})
const member =
  (overrides = {}) =>
  async (path, options) => {
    if (overrides[path]) return overrides[path](options)
    if (path === '/salary-rates') return { ppeAllowance: 12.5, withholdingTaxRate: 0.15 }
    return []
  }

describe('React 版的班表與收支資料', () => {
  let ledger
  let auth
  beforeEach(async () => {
    vi.resetModules()
    vi.stubGlobal('fetch', async () => {
      throw Error('測試不連線')
    })
    ledger = await import('../src/next/ledger.ts')
    auth = await import('../src/services/authSession.js')
    auth.authToken.value = null
  })

  it('確認工時只改那一筆，並存到帳號', async () => {
    const puts = []
    api.handler = member({
      '/work-records': () => [shift(1), shift(2)],
      '/work-records/2': (options) => puts.push(options.body),
    })
    auth.authToken.value = 'member-a'
    await ledger.loadMemberLedger({ displayCurrency: 'AUD' })
    expect(await ledger.confirmShift(2)).toBe(true)
    expect(puts).toHaveLength(1)
    expect(puts[0]).toMatchObject(shift(2, { confirmed: true }))
    expect(ledger.ledgerSource.value.workRecords[0].confirmed).toBe(false)
  })

  it('存檔失敗時回報未完成，畫面保留修改等待重試', async () => {
    api.handler = member({
      '/work-records': () => [shift(1)],
      '/work-records/1': () => Promise.reject(Error('連線失敗')),
    })
    auth.authToken.value = 'member-a'
    await ledger.loadMemberLedger(null)
    expect(await ledger.confirmShift(1)).toBe(false)
    expect(ledger.ledgerSource.value.workRecords[0].confirmed).toBe(true)
  })

  it('讀取途中換了帳號，不會套用前一個帳號的資料', async () => {
    let release
    const waiting = new Promise((resolve) => (release = resolve))
    api.handler = member({ '/work-records': () => waiting })
    auth.authToken.value = 'member-a'
    const loading = ledger.loadMemberLedger(null)
    auth.authToken.value = 'member-b'
    release([shift(1)])
    await expect(loading).rejects.toThrow('SESSION_CHANGED')
    expect(ledger.ledgerSource.value.workRecords).toEqual([])
  })
})
