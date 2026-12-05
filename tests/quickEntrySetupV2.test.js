import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  applePayEntryMode,
  isPairingCode,
  isSetupConfirmed,
  pairingOutcome,
  pairingRunUrl,
  wizardStartStep,
} from '../src/domain/quickEntry.js'
import {
  QUICK_ENTRY_LEGACY_SHORTCUT_NAME,
  QUICK_ENTRY_SHORTCUT_NAME,
  QUICK_ENTRY_SHORTCUT_URL,
  QUICK_ENTRY_SHORTCUT_VERSION,
} from '../src/config/quickEntry.js'
import {
  clearSetupProgress,
  loadSetupProgress,
  saveSetupProgress,
} from '../src/services/quickEntrySetupStore.js'

const CODE = `etp_${'A'.repeat(16)}${'b'.repeat(16)}`

describe('Apple Pay 設定 V2：設定與捷徑', () => {
  it('新版捷徑名稱為 ET AutoPay，舊版名稱保留給既有使用者', () => {
    expect(QUICK_ENTRY_SHORTCUT_NAME).toBe('ET AutoPay')
    expect(QUICK_ENTRY_LEGACY_SHORTCUT_NAME).toBe('Expense Tracker 記帳')
    expect(QUICK_ENTRY_SHORTCUT_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
    // 未設定分享連結時是空字串（畫面顯示尚未開放），不帶入舊版或無效連結
    expect(QUICK_ENTRY_SHORTCUT_URL).not.toContain('5d6415827e514b6cbfd4d3202c71aa2c')
  })

  it('捷徑名稱正確 URL encode，網址只帶一次性配對碼', () => {
    expect(pairingRunUrl('ET AutoPay', CODE)).toBe(
      `shortcuts://run-shortcut?name=ET%20AutoPay&input=text&text=${CODE}`,
    )
    expect(pairingRunUrl('Expense Tracker 記帳', CODE)).toContain(
      'name=Expense%20Tracker%20%E8%A8%98%E5%B8%B3',
    )
    // 記帳金鑰或格式不對的字串不能被當成配對碼送出
    expect(() => pairingRunUrl('ET AutoPay', `qe_${'A'.repeat(32)}`)).toThrow()
    expect(() => pairingRunUrl('ET AutoPay', 'etp_short')).toThrow()
    expect(isPairingCode(CODE)).toBe(true)
  })

  it('捷徑產生腳本與版本一致，且公開模板不含任何真實金鑰或配對碼', () => {
    const script = readFileSync('docs/shortcuts/build_shortcut.py', 'utf8')
    expect(script).toContain("NAME = 'ET AutoPay'")
    expect(script).toContain(`VERSION = '${QUICK_ENTRY_SHORTCUT_VERSION}'`)
    expect(script).not.toMatch(/qe_[A-Za-z0-9]{32}/)
    expect(script).not.toMatch(/etp_[A-Za-z0-9]{32}/)
    expect(script).toContain('/quick-entry/activate')
    expect(script).toContain('/quick-entry/confirm')
  })
})

describe('Apple Pay 設定 V2：狀態判斷', () => {
  it('只有後端確認配對才算已連結；未收到交易不算已驗證', () => {
    expect(isSetupConfirmed({ setupState: 'LINKED' })).toBe(false)
    expect(isSetupConfirmed({ setupState: 'PAIRING' })).toBe(false)
    expect(isSetupConfirmed({ setupState: 'WAITING_FOR_TRANSACTION' })).toBe(true)
    expect(isSetupConfirmed({ setupState: 'VERIFIED' })).toBe(true)
    expect(isSetupConfirmed(null)).toBe(false)
    // 有 lastUsedAt 也不算（失敗的請求也會更新）
    expect(isSetupConfirmed({ active: true, lastUsedAt: '2026-12-06T00:00:00Z' })).toBe(false)
  })

  it('支出頁卡片：訪客與未完成設定顯示功能卡，已確認顯示精簡狀態，讀取中不顯示', () => {
    expect(applePayEntryMode({ guest: true, status: null })).toBe('card')
    expect(applePayEntryMode({ guest: false, status: null })).toBe('none')
    for (const state of ['NOT_CONFIGURED', 'PAIRING', 'LINKED', 'REVOKED'])
      expect(applePayEntryMode({ guest: false, status: { setupState: state } })).toBe('card')
    for (const state of ['WAITING_FOR_TRANSACTION', 'VERIFIED'])
      expect(applePayEntryMode({ guest: false, status: { setupState: state } })).toBe('status')
  })

  it('精靈起始步驟以後端狀態為主，前端只記使用者確認過的步驟', () => {
    expect(wizardStartStep({ setupState: 'NOT_CONFIGURED' }, null)).toBe(1)
    expect(wizardStartStep({ setupState: 'NOT_CONFIGURED' }, { installed: true })).toBe(2)
    expect(wizardStartStep({ setupState: 'PAIRING' }, null)).toBe(2)
    // 前端記得做到第 4 步，但後端沒有確認配對 → 回到前面，不會顯示已連結
    expect(wizardStartStep({ setupState: 'LINKED' }, { automationDone: true })).toBe(1)
    expect(wizardStartStep({ setupState: 'WAITING_FOR_TRANSACTION' }, null)).toBe(3)
    expect(wizardStartStep({ setupState: 'VERIFIED' }, { automationDone: true })).toBe(4)
  })

  it('返回網頁後依配對狀態顯示結果：失敗或逾時不會顯示已連結', () => {
    expect(pairingOutcome('LINKED')).toBe('linked')
    expect(pairingOutcome('PAIRING')).toBe('waiting')
    expect(pairingOutcome('ACTIVATED')).toBe('waiting')
    expect(pairingOutcome('EXPIRED')).toBe('expired')
    expect(pairingOutcome('FAILED')).toBe('failed')
    expect(pairingOutcome(undefined)).toBe('unknown')
  })
})

describe('Apple Pay 設定 V2：前端進度暫存', () => {
  beforeEach(() => {
    const store = new Map()
    globalThis.localStorage = /** @type {any} */ ({
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
      dump: () => [...store.values()].join(''),
    })
  })

  it('依使用者分開保存，換帳號讀不到別人的進度，登出清除', () => {
    saveSetupProgress('a@example.com', { pairingId: 'p-1', installed: true })
    expect(loadSetupProgress('a@example.com')).toMatchObject({ pairingId: 'p-1', installed: true })
    expect(loadSetupProgress('b@example.com')).toBeNull()
    clearSetupProgress()
    expect(loadSetupProgress('a@example.com')).toBeNull()
  })

  it('不保存配對碼或記帳金鑰', () => {
    saveSetupProgress(
      'a@example.com',
      /** @type {any} */ ({ pairingCode: CODE, token: 'qe_x', pairingId: 'p-2' }),
    )
    const raw = /** @type {any} */ (globalThis.localStorage).dump()
    expect(raw).not.toContain(CODE)
    expect(raw).not.toContain('qe_x')
    expect(raw).toContain('p-2')
  })
})
