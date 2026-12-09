import { describe, expect, it } from 'vitest'
import { extractAmounts, MAX_LINE_CHARS, parseReceipt } from './receiptParser.js'

const TODAY = '2026-12-09'
const parse = (text) => parseReceipt(text, { today: TODAY })

// 樣本依真實收據的版面寫成（店號、ABN、卡號都是假的）。真實收據實測另見 PR 說明。
const WOOLWORTHS = `
Woolworths
Griffith  Ph: 02 6962 0000
ABN 88 000 014 675
TAX INVOICE
BANANAS CAVENDISH          2.45
  0.612 kg @ $4.00/kg
#MILK 2L                   3.10
2 @ $1.50                  3.00
SUBTOTAL                  8.55
Total includes GST $0.28
TOTAL                     $8.55
EFTPOS                     8.55
CHANGE                     0.00
Everyday Rewards 1234
Points earned 8
04/12/2026 18:42  Store 1234
`

const COLES = `
coles
Coles Supermarkets Australia Pty Ltd
Griffith NSW 2680
COLES BREAD WHITE          3.50
CHICKEN BREAST FILLET     12.00
Promotional Price Saving  -2.00
Total for 3 items:       $13.50
Mastercard               $13.50
GST included in total     $0.32
Date: 05/12/26  Time: 09:15 AM
`

const ALDI = `
ALDI STORES
A Limited Partnership
FARMDALE EGGS 12PK         5.49
SUBTOTAL                  5.49
TOTAL                     5.49
CARD                      5.49
GST                       0.00
07.12.2026  2:31 PM
`

const KMART_CASH = `
Kmart
Kmart Griffith
STORAGE BOX                10.00
TOTAL INC GST             20.00
CASH                      50.00
CHANGE                    30.00
08-Dec-2026 11:02
`

describe('parseReceipt', () => {
  it('Woolworths：TOTAL 與 EFTPOS 相符，GST、Subtotal、找零都不當總額', () => {
    expect(parse(WOOLWORTHS)).toMatchObject({
      merchant: 'Woolworths',
      date: '2026-12-04',
      time: '18:42',
      totalCents: 855,
      currency: 'AUD',
      warnings: [],
    })
  })

  it('Coles：Total for N items、Mastercard、上午時間與兩位數年份', () => {
    expect(parse(COLES)).toMatchObject({
      merchant: 'Coles',
      date: '2026-12-05',
      time: '09:15',
      totalCents: 1350,
    })
  })

  it('ALDI：點分隔日期與下午時間', () => {
    expect(parse(ALDI)).toMatchObject({
      merchant: 'ALDI',
      date: '2026-12-07',
      time: '14:31',
      totalCents: 549,
    })
  })

  it('Kmart 現金付款：TOTAL INC GST 是總額，不取現金付款或找零', () => {
    expect(parse(KMART_CASH)).toMatchObject({
      merchant: 'Kmart',
      date: '2026-12-08',
      time: '11:02',
      totalCents: 2000,
    })
  })

  it('接受一行一筆的陣列輸入', () => {
    expect(parse(['ALDI', 'TOTAL 5.49', '07/12/2026']).totalCents).toBe(549)
  })

  it('不認得的商家不自動填入，只提供建議', () => {
    const result = parse('GRIFFITH CORNER CAFE\nFLAT WHITE 5.50\nTOTAL 5.50\n06/12/2026')
    expect(result.merchant).toBeNull()
    expect(result.merchantSuggestion).toBe('Griffith Corner Cafe')
    expect(result.totalCents).toBe(550)
  })

  it('品名裡出現的商家名稱（不在最上方）不算', () => {
    const lines = ['SOME LOCAL SHOP', ...Array(10).fill('ITEM 1.00'), 'COLES BRAND RICE 2.00']
    expect(parse(lines.join('\n')).merchant).toBeNull()
  })

  it('OCR 把 TOTAL 看成 T0TAL、小數點看成逗號', () => {
    expect(parse('T0TAL    12,34').totalCents).toBe(1234)
  })

  it('標籤和金額被拆成兩行', () => {
    expect(parse('GRAND TOTAL\n$45.60\nVISA 45.60').totalCents).toBe(4560)
  })

  it('GRAND TOTAL 優先於一般 TOTAL', () => {
    expect(parse('TOTAL 40.00\nTIP 5.00\nGRAND TOTAL 45.00').totalCents).toBe(4500)
  })

  it('多個不同的 TOTAL：用刷卡金額確認', () => {
    expect(parse('TOTAL 30.00\nTOTAL 45.00\nVISA 45.00').totalCents).toBe(4500)
  })

  it('多個不同的 TOTAL 又無法確認時不猜，回傳 null 並提醒', () => {
    const result = parse('TOTAL 30.00\nTOTAL 45.00')
    expect(result.totalCents).toBeNull()
    expect(result.warnings).toContain('AMBIGUOUS_TOTAL')
  })

  it('沒有 TOTAL 行時，單一刷卡金額可當總額；多個不同刷卡金額則不猜', () => {
    expect(parse('EFTPOS PURCHASE\nAUD $23.40').totalCents).toBe(2340)
    expect(parse('VISA 10.00\nMASTERCARD 12.00').totalCents).toBeNull()
  })

  it('信用卡可用餘額、折扣、會員點數、找零都不是總額', () => {
    const text = [
      'AVAILABLE BALANCE 1234.56',
      'TOTAL DISCOUNT 5.00',
      'TOTAL SAVINGS 3.00',
      'REWARDS 2.00',
      'CHANGE 4.00',
      'TOTAL 9.99',
    ].join('\n')
    expect(parse(text).totalCents).toBe(999)
  })

  it('沒有任何總額線索時回傳 null', () => {
    expect(parse('MILK 3.10\nBREAD 3.50').totalCents).toBeNull()
  })

  it('負數與超過上限的金額不採用', () => {
    expect(parse('TOTAL -12.00').totalCents).toBeNull()
    expect(parse('TOTAL 1234567.00').totalCents).toBeNull()
  })

  it('日期：未來日期、兩年前、退貨期限都排除', () => {
    expect(parse('31/12/2026 10:00\nTOTAL 1.00').date).toBeNull()
    expect(parse('01/01/2020\nTOTAL 1.00').date).toBeNull()
    expect(parse('Returns accepted until 20/11/2026\nDATE 01/12/2026').date).toBe('2026-12-01')
  })

  it('日期：不存在的日期與澳洲日在前', () => {
    expect(parse('31/02/2026').date).toBeNull()
    expect(parse('03/04/2026').date).toBe('2026-04-03')
  })

  it('日期：月份英文與 ISO 格式', () => {
    expect(parse('12 Nov 2026').date).toBe('2026-11-12')
    expect(parse('12NOV26').date).toBe('2026-11-12')
    expect(parse('Nov 12, 2026').date).toBe('2026-11-12')
    expect(parse('2026-11-12T10:00').date).toBe('2026-11-12')
  })

  it('兩個不同日期又沒有標籤時不猜', () => {
    const result = parse('01/12/2026\n02/12/2026')
    expect(result.date).toBeNull()
    expect(result.warnings).toContain('AMBIGUOUS_DATE')
  })

  it('時間：12 AM／PM 與不合法時間', () => {
    expect(parse('12:05 AM').time).toBe('00:05')
    expect(parse('12:05 PM').time).toBe('12:05')
    expect(parse('25:61').time).toBeNull()
  })

  it('幣別：預設 AUD，收據明確標示其他幣別時才改', () => {
    expect(parse('TOTAL AUD 5.00').currency).toBe('AUD')
    expect(parse('TOTAL NZD 5.00').currency).toBe('NZD')
    expect(parse('TOTAL 5.00').currency).toBe('AUD')
  })

  it('空輸入', () => {
    expect(parse('')).toMatchObject({
      merchant: null,
      date: null,
      time: null,
      totalCents: null,
      currency: 'AUD',
    })
  })

  it('HTML、SQL、試算表公式字元當成一般文字，不影響解析', () => {
    const result = parse(
      '<script>alert(1)</script>\n=HYPERLINK("x")\n\'; DROP TABLE expense_record;--\nTOTAL 7.00',
    )
    expect(result.totalCents).toBe(700)
  })

  it('超長行與大量行數在時間內完成（避免 ReDoS）', () => {
    const longLine = `TOTAL ${'1,'.repeat(5000)}00 ${'9'.repeat(10000)}:${'.'.repeat(10000)}`
    const many = Array(5000)
      .fill(`${'A '.repeat(150)}12/12/12/12 TOTAL 1.00`)
      .join('\n')
    const started = performance.now()
    parse(longLine)
    parse(many)
    expect(performance.now() - started).toBeLessThan(1000)
    expect(MAX_LINE_CHARS).toBe(200)
  })
})

describe('extractAmounts', () => {
  it('支援千分位、$ 符號，忽略長數字中段與日期', () => {
    expect(extractAmounts('$1,234.56')).toEqual([123456])
    expect(extractAmounts('2 @ 1.50  3.00')).toEqual([150, 300])
    expect(extractAmounts('12345678.90')).toEqual([])
    expect(extractAmounts('12.12.26')).toEqual([])
    expect(extractAmounts('1,234')).toEqual([])
  })
})
