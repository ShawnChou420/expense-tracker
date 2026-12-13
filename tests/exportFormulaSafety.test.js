import { strFromU8, unzipSync } from 'fflate'
import { weeklyRows, weeklyWorkbook } from '../src/services/weeklyWorkbook.js'
import { describe, expect, it } from 'vitest'

const DANGEROUS = [
  '=HYPERLINK("http://example.com","click")',
  '+1+1',
  '-2+3',
  '@SUM(A1:A2)',
  "=cmd|' /C calc'!A0",
]

const rows = DANGEROUS.map((remark) => ({
  workDate: '2026-12-01',
  startTime: '08:00',
  endTime: '16:00',
  paidMinutes: 480,
  grossPay: 248,
  remark,
}))

describe('Excel 匯出不會執行公式', () => {
  it('備註使用純文字型別，保留原始輸入', () => {
    const data = weeklyRows(rows, 'zh-TW')
    DANGEROUS.forEach((remark, i) => {
      expect(data[i + 1][6]).toEqual({ value: remark, type: String })
    })
  })
  it('解壓實際 XLSX，檢查試算表 XML 無公式，備註仍在', async () => {
    const blob = await weeklyWorkbook(rows, 'en-AU')
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml'])
    expect(sheet).not.toMatch(/<f[ >]/)
    expect(sheet).toContain('1240')
    const text = (files['xl/sharedStrings.xml'] ? strFromU8(files['xl/sharedStrings.xml']) : sheet)
      .replaceAll('&quot;', '"')
      .replaceAll('&apos;', "'")
      .replaceAll('&#39;', "'")
    for (const remark of DANGEROUS) expect(text).toContain(remark)
  })
})
