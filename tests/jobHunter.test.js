import { describe, it, expect } from 'vitest'
import {
  emptyProfile,
  fromAud,
  salaryLabel,
  searchBrief,
  manualBatch,
  parseBatch,
  sortedJobs,
} from '../src/domain/jobHunter.js'

describe('求職資料交換', () => {
  it('抵達金額邊界時不截斷，不把未知當零', () => {
    expect(fromAud('32.01')).toBe(3201)
    expect(fromAud('')).toBeNull()
    expect(() => fromAud('1.555')).toThrow()
    expect(() => fromAud('-20')).toThrow()
    expect(
      salaryLabel({ min_cents: 3201, max_cents: 3500, period: 'hour', super_included: false }),
    ).toBe('$32.01–$35 / 小時 + super')
    expect(salaryLabel(null)).toBe('薪資未公開')
  })
  it('搜尋摘要保留條件版本及個別路線偏好', () => {
    const p = emptyProfile()
    p.whv.enabled = false
    p.it.payCents = 4350
    p.it.payMode = 'must'
    p.regions = ['Sydney']
    const text = searchBrief(p, 3)
    expect(text).toContain('v3')
    expect(text).toContain('Sydney')
    expect(text).toContain('必要')
    expect(text).toContain('43.5')
    expect(text).not.toContain('warehouse')
    expect(text).not.toContain('AUD null')
  })
  it('支援帶 Markdown 圍欄的 JSON 與手動線索', () => {
    const batch = manualBatch({
      title: 'QA',
      track: 'it',
      url: 'https://example.org/a',
      description: 'Test systems',
      employer: 'A',
    })
    expect(batch.jobs[0].listing_status).toBe('unknown')
    expect(batch.source_runs[0].status).toBe('partial')
    expect(parseBatch('```json\n' + JSON.stringify(batch) + '\n```')).toEqual(batch)
    expect(() => parseBatch('{')).toThrow()
  })
  it('高分未核實職缺不能超過優先職缺，同級優先目標路線', () => {
    const row = (track, priority, score) => ({ job: { track }, fit: { priority, score } })
    const items = [row('it', 'verify', 99), row('whv', 'top', 93), row('it', 'top', 86)]
    expect(sortedJobs(items, 'it')).toEqual([items[2], items[1], items[0]])
  })
})
