// 收據 OCR v1.1 §11：試算表公式注入（Formula Injection）檢查。
// 目前唯一的 Excel 匯出是 App.vue 的 exportWeeklyXlsx（班表「備註事項」），收據 OCR 的商家與品名不會進入匯出。
// SheetJS 的 json_to_sheet 會把字串寫成文字儲存格（t: 's'，沒有 f 公式欄位），開啟時不會被當成公式執行；
// 這個測試固定這個行為，日後若改成 CSV 或自行組儲存格時會被擋下來。
import * as XLSX from 'xlsx'
import { describe, expect, it } from 'vitest'

const DANGEROUS = [
  '=HYPERLINK("http://example.com","click")',
  '+1+1',
  '-2+3',
  '@SUM(A1:A2)',
  "=cmd|' /C calc'!A0",
]

describe('Excel 匯出不會執行公式', () => {
  it('json_to_sheet 把公式字元開頭的文字存成純文字儲存格', () => {
    const sheet = XLSX.utils.json_to_sheet(DANGEROUS.map((remark) => ({ 備註事項: remark })))
    DANGEROUS.forEach((remark, index) => {
      const cell = sheet[`A${index + 2}`]
      expect(cell.t).toBe('s')
      expect(cell.v).toBe(remark)
      expect(cell.f).toBeUndefined()
    })
  })

  it('寫出再讀回後仍然沒有公式', () => {
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.json_to_sheet(DANGEROUS.map((remark) => ({ 備註事項: remark }))),
      'Weekly Summary',
    )
    const roundTrip = XLSX.read(XLSX.write(book, { type: 'array', bookType: 'xlsx' }), {
      type: 'array',
      cellFormula: true,
    })
    const sheet = roundTrip.Sheets['Weekly Summary']
    DANGEROUS.forEach((remark, index) => {
      expect(sheet[`A${index + 2}`].f).toBeUndefined()
      expect(sheet[`A${index + 2}`].v).toBe(remark)
    })
  })
})
