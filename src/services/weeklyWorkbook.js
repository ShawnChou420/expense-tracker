import writeExcelFile from 'write-excel-file/universal'

const HEADERS = {
  'zh-TW': [
    '日期',
    '開始時間',
    '結束時間',
    '計薪分鐘',
    '稅前預估 (AUD)',
    '累計工時',
    '備註',
    '合計',
  ],
  'en-AU': [
    'Date',
    'Start',
    'Finish',
    'Paid minutes',
    'Est. gross (AUD)',
    'Running hours',
    'Notes',
    'Total',
  ],
  ja: ['日付', '開始', '終了', '有給時間（分）', '概算給与 (AUD)', '累計時間', 'メモ', '合計'],
  ko: [
    '날짜',
    '시작',
    '종료',
    '유급 시간(분)',
    '예상 세전 급여 (AUD)',
    '누적 시간',
    '메모',
    '합계',
  ],
}

export function weeklyRows(records, locale) {
  const labels = HEADERS[locale] ?? HEADERS['en-AU']
  const rows = [labels.slice(0, 7).map((value) => ({ value, fontWeight: 'bold' }))]
  let minutes = 0
  let cents = 0
  for (const record of [...records].sort(
    (a, b) => a.workDate.localeCompare(b.workDate) || a.startTime.localeCompare(b.startTime),
  )) {
    minutes += record.paidMinutes
    cents += Math.round(record.grossPay * 100)
    rows.push([
      record.workDate,
      record.startTime,
      record.endTime,
      record.paidMinutes,
      { value: record.grossPay, format: '#,##0.00' },
      Number((minutes / 60).toFixed(4)),
      { value: String(record.remark ?? ''), type: String },
    ])
  }
  rows.push([
    labels[7],
    null,
    null,
    minutes,
    { value: cents / 100, format: '#,##0.00' },
    Number((minutes / 60).toFixed(4)),
    null,
  ])
  return rows
}

export function weeklyWorkbook(records, locale) {
  return writeExcelFile(weeklyRows(records, locale), {
    sheet: 'Weekly Summary',
    stickyRowsCount: 1,
    columns: [16, 14, 14, 19, 25, 20, 40].map((width) => ({ width })),
  }).toBlob()
}
