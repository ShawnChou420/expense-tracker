export const priorities = {
  top: '優先投遞',
  consider: '值得考慮',
  backup: '備選',
  verify: '待核實',
  low: '不優先',
  excluded: '已排除',
}
export const modes = { must: '必要', prefer: '偏好', any: '不限' }
export const periods = { hour: '小時', week: '週', year: '年' }
export const routes = { whv: '打工與物流', it: 'IT 與技術支援' }
export const goals = { both: '兩者兼顧', whv: '穩定存錢', it: '回到 IT' }

export function emptyProfile() {
  const track = (roles) => ({
    enabled: true,
    roles,
    skills: '',
    payCents: null,
    period: 'hour',
    payMode: 'prefer',
    hours: null,
    hoursMode: 'prefer',
    shifts: '',
    contract: '',
  })
  return {
    goal: 'both',
    regions: ['Brisbane', 'Griffith', 'Tasmania', 'Melbourne', 'Perth', 'Sydney'],
    currentCity: '',
    regionMode: 'prefer',
    available: null,
    relocate: null,
    visa: '',
    transport: '',
    english: '',
    rentCents: null,
    rentMode: 'prefer',
    exclude: '',
    notes: '',
    whv: track('Food production, meat processing, warehouse, packing, machine operator, farm hand'),
    it: track(
      'Backend, full stack, QA, IT support, application support, SQL, reporting, systems analyst',
    ),
  }
}

export function fromAud(raw) {
  if (raw == null || raw === '') return null
  if (!/^\d+(\.\d{1,2})?$/.test(String(raw))) throw new Error('請輸入正數，最多兩位小數')
  const cents = Math.round(Number(raw) * 100)
  if (cents < 1 || cents > 2147483647) throw new Error('請確認金額範圍')
  return cents
}

export function salaryLabel(s) {
  if (s?.min_cents == null && s?.max_cents == null) return '薪資未公開'
  const money = (n) => '$' + (n / 100).toLocaleString('en-AU', { maximumFractionDigits: 2 })
  const value =
    s.min_cents == null
      ? '最高 ' + money(s.max_cents)
      : money(s.min_cents) +
        (s.max_cents == null ? ' 起' : s.max_cents === s.min_cents ? '' : '–' + money(s.max_cents))
  return (
    value +
    ' / ' +
    periods[s.period] +
    (s.super_included === true
      ? ' 含 super'
      : s.super_included === false
        ? ' + super'
        : ' · super 待確認')
  )
}

export function sortedJobs(rows, goal) {
  const order = Object.keys(priorities)
  return [...rows].sort(
    (a, b) =>
      order.indexOf(a.fit?.priority) - order.indexOf(b.fit?.priority) ||
      Number(b.job.track === goal) - Number(a.job.track === goal) ||
      (b.fit?.preference || 0) - (a.fit?.preference || 0) ||
      (b.fit?.score || 0) - (a.fit?.score || 0) ||
      Date.parse(b.searched) - Date.parse(a.searched),
  )
}

export function searchBrief(p, version) {
  const lines = [
    'WHV Job Hunter 搜尋條件 v' + version,
    '只搜尋英文職缺，保留 JSON v1 與獨立職缺連結。未知填 null，未確認工作權列待核實。',
    '每筆 job 請保留穩定 job_id、sources、工作權依據、fit.components 與職缺摘要 description。未完成的來源在 source_runs 標註 partial，勿將列表網址當獨立職缺。請回傳可匯入的完整批次。',
    '目標 ' + goals[p.goal],
  ]
  const add = (name, value) => {
    if (value) lines.push(name + '　' + value)
  }
  const rule = (name, value, mode) => {
    if (value && mode !== 'any') add(name + '（' + modes[mode] + '）', value)
  }
  rule('地區', p.regions.join('、'), p.regionMode)
  add('所在地', p.currentCity)
  add('到職日', p.available)
  add('可搬遷日', p.relocate)
  add('簽證類別', p.visa)
  add('交通', p.transport)
  add('英文', p.english)
  rule('每週房租上限', p.rentCents && 'AUD ' + p.rentCents / 100, p.rentMode)
  add('排除職稱或雇主關鍵字', p.exclude)
  for (const key of Object.keys(routes)) {
    const t = p[key]
    if (!t.enabled) {
      lines.push('暫停搜尋 ' + routes[key])
      continue
    }
    lines.push('【' + routes[key] + '】')
    add('職稱', t.roles)
    add('經驗', t.skills)
    rule(
      '最低薪資',
      t.payCents && 'AUD ' + t.payCents / 100 + ' / ' + periods[t.period] + '，不含 super',
      t.payMode,
    )
    rule('最低週工時', t.hours, t.hoursMode)
    add('班別', t.shifts)
    add('合約', t.contract)
  }
  add('補充', p.notes)
  return lines.join('\n')
}

export function parseBatch(text) {
  try {
    return JSON.parse(
      text
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, ''),
    )
  } catch {
    throw new Error('無法解析 JSON，請只貼上完整的每日批次。')
  }
}

export function manualBatch({ track, title, employer, url, description }) {
  if (!title.trim() || !description.trim() || !/^https?:\/\//i.test(url.trim()))
    throw new Error('請填寫職稱、原文和完整網址')
  const time = new Date().toISOString()
  return {
    schema_version: '1.0.0',
    run_id: 'manual-' + crypto.randomUUID(),
    searched_at: time,
    timezone: 'Australia/Melbourne',
    source_runs: [{ platform: '手動補登', status: 'partial', checked_at: time }],
    jobs: [
      {
        job_id: crypto.randomUUID(),
        track,
        title,
        employer,
        description,
        listing_status: 'unknown',
        sources: [{ platform: '手動補登', url: url.trim(), checked_at: time }],
      },
    ],
    applications: [],
    events: [],
  }
}
