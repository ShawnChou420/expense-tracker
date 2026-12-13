import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

const [port, inbox] = process.argv.slice(2)
if (!/^\d{4,5}$/.test(port) || !inbox)
  throw Error('Expected an isolated loopback API port and local test inbox directory')
let token
let passed = 0
async function call(path, body, expected = 200, method = body ? 'POST' : 'GET') {
  const res = await fetch('http://127.0.0.1:' + port + '/api/' + path, {
    method,
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  assert.ok(
    [expected].flat().includes(res.status),
    path + ' status ' + res.status + ' ' + (data.detail || ''),
  )
  passed++
  return data
}
const password = 'Aa1!' + randomBytes(15).toString('hex')
const email = randomUUID() + '@example.test'
const date = '2026-12-09'
const expense = {
  id: 'transfer-expense',
  date,
  title: 'Coffee',
  category: 'COFFEE',
  group: 'FOOD',
  amountCents: 1250,
  frequency: 'NONE',
  status: 'PAID',
}
const work = {
  id: 77,
  workDate: date,
  startTime: '20:45',
  endTime: '06:00',
  confirmed: true,
  grossPay: 277.5,
  paidMinutes: 555,
  totalMinutes: 555,
}
const tools = {
  jobs: [
    {
      id: 'test',
      name: 'Farm',
      rateCents: 3000,
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 30,
    },
  ],
  categories: [{ id: 'custom-cafe', name: 'Coffee', group: 'FOOD', keyword: 'cafe' }],
  savings: [{ date, amountCents: 340000 }],
}
const journey = {
  currentCity: 'Griffith',
  arrivalDate: '2026-03-01',
  departureDate: null,
  goals: ['save'],
}
const items = [
  ['expense', expense],
  ['work', work],
  ['task', { id: 1, taskDate: date, title: 'Visit', repeatType: 'DAILY', completions: [date] }],
  ['journal', { date, content: 'Morning', mood: 'GREAT' }],
  ['weeklyBudget', { weeklyBudgetCents: 30000 }],
  ['tools', tools],
  ['journey', { timeZone: 'Australia/Sydney', journey }],
  ['savingGoal', { name: 'Tasmania', initialCents: 30000, targetCents: 500000, startDate: date }],
  [
    'shopping',
    {
      id: 'avocado',
      name: 'Avocado',
      unit: 'pc',
      quantity: 1,
      purchasedQuantity: 0,
      priority: 'NORMAL',
      bucket: 'NOW',
      store: 'ANY',
    },
  ],
].map(([type, data]) => ({ type, data }))
const preview = 'life/import/preview'
const draft = { requestId: randomUUID(), items }
await call(preview, draft, 401)
token = (await call('auth/register', { email, password, locale: 'en-AU' })).token
await call(preview, draft, 403)
let link
for (let i = 0; i < 60 && !link; i++) {
  const message = readdirSync(inbox)
    .filter((n) => n.endsWith('.json'))
    .map((n) => JSON.parse(readFileSync(join(inbox, n), 'utf8')))
    .find((m) => m.to === email)
  link = message?.text.match(/#token=([a-zA-Z0-9_-]{43})/)?.[1]
  if (!link) await delay(100)
}
assert.ok(link)
await call('email-verifications/confirm', { token: link })
const plan = await call(preview, draft)
assert.equal(plan.imported, items.length)
assert.equal((await call('expenses')).length, 0)
await call('life/import', { ...draft, preview: plan.preview }, 400)
const bad = {
  requestId: randomUUID(),
  items: [items[0], { type: 'expense', data: { ...expense, id: 'bad', amountCents: -100 } }],
}
const badPreview = await call(preview, bad)
await call('life/import', { ...bad, consent: true, preview: badPreview.preview }, 400)
assert.equal((await call('expenses')).length, 0, 'failed transfer rolls back earlier rows')
await call('dashboard-settings/weekly-budget', { weeklyBudgetCents: 50000 }, 200, 'PUT')
await call('life/import', { ...draft, preview: plan.preview, consent: true }, 409)
const revised = await call(preview, draft)
assert.equal(revised.skipped, 1)
const request = { ...draft, preview: revised.preview, consent: true }
const results = await Promise.all([
  call('life/import', request, [200, 409]),
  call('life/import', request, [200, 409]),
])
assert.ok(results.some((result) => result.imported === items.length - 1))
assert.equal((await call('life/import', request)).replayed, true)
assert.equal((await call('expenses')).length, 1)
assert.equal((await call('work-records')).length, 1)
const tasks = await call('daily-tasks?date=' + date)
assert.equal(tasks.length, 1)
assert.equal(tasks[0].completed, true)
assert.equal((await call('daily-journal?date=' + date)).mood, 'GREAT')
const prefs = await call('life/preferences')
assert.equal(prefs.journey.currentCity, 'Griffith')
assert.equal(prefs.tools.savings[0].amountCents, 340000)
assert.equal((await call('dashboard-settings')).weeklyBudgetCents, 50000)
await call('life/tools', { tools, revision: 0 }, 409, 'PUT')
await call(
  'life/tools',
  { tools: { ...tools, savings: [...tools.savings, ...tools.savings] }, revision: 1 },
  400,
  'PUT',
)
await call('life/tools', { tools, revision: 1 }, 200, 'PUT')
await call('life/import', { ...request, items: [items[0]] }, 409)
const { catalog } = await call('life/preferences')
assert.equal(catalog.items.length, 5)
await call('life/theme', { id: 'rpg', revision: catalog.revision }, 204, 'PUT')
await call('life/theme', { id: 'minimal', revision: -1 }, 409, 'PUT')
assert.equal((await call('life/preferences')).theme, 'rpg')
await call('admin/themes', undefined, 403)
await call('life/profile', { timeZone: 'Europe/Paris', journey }, 400, 'PUT')
token = (await call('auth/register', { email: randomUUID() + '@example.test', password })).token
assert.equal((await call('life/preferences')).journey, null)
assert.equal((await call('expenses')).length, 0)
assert.equal((await call('daily-tasks?date=' + date)).length, 0)
console.log(
  passed +
    ' local API checks passed · transfer, rollback, concurrent replay, preferences and account isolation',
)
