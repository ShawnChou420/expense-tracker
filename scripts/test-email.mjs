// Run after bash backend/gradlew bootJar. No network other than this process's own loopback services.
import { createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import {
  openSync,
  closeSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const jar =
  process.argv[2] ??
  join(
    'backend/build/libs',
    readdirSync('backend/build/libs').find((f) => f.endsWith('.jar') && !f.includes('plain')),
  )
const root = mkdtempSync(join(tmpdir(), 'expense-email-'))
const db = join(root, 'db')
const inbox = join(root, 'mail')
const host = '127.0.0.1'
const pgPort = String(randomInt(57000, 57499))
const port = String(randomInt(57500, 57999))
const origin = `http://${host}:${port}`
const user = 'et_mail_test'
const pw = randomBytes(32).toString('hex')
const secret = randomBytes(24)
const controlled = { PATH: process.env.PATH, HOME: root, LANG: 'C', LC_ALL: 'C' }
const pg = (app, args) =>
  execFileSync(app, args, {
    env: { ...controlled, PGPASSWORD: pw },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
const sql = (statement) =>
  pg('psql', [
    '-X',
    '-qtA',
    '-v',
    'ON_ERROR_STOP=1',
    '-h',
    host,
    '-p',
    pgPort,
    '-U',
    user,
    '-d',
    'postgres',
    '-c',
    statement,
  ])
let child
let pgStarted = false
let checks = 0
function check(condition, name) {
  if (!condition) throw new Error('FAILED: ' + name)
  console.log('ok ' + ++checks + ' ' + name)
}
async function start() {
  writeFileSync(join(root, 'pgpw'), pw, { mode: 0o600 })
  pg('initdb', [
    '-D',
    db,
    '-U',
    user,
    '--pwfile=' + join(root, 'pgpw'),
    '--auth=scram-sha-256',
    '--encoding=UTF8',
    '--locale=C',
  ])
  pg('pg_ctl', [
    '-D',
    db,
    '-l',
    join(root, 'postgres.log'),
    '-o',
    `-p ${pgPort} -h ${host} -k "${root}"`,
    '-w',
    'start',
  ])
  pgStarted = true
  const log = openSync(join(root, 'api.log'), 'w', 0o600)
  child = spawn('java', ['-Xmx300m', '-jar', resolve(jar)], {
    cwd: root,
    env: {
      ...controlled,
      SERVER_ADDRESS: host,
      API_PORT: port,
      DB_URL: `jdbc:postgresql://${host}:${pgPort}/postgres`,
      DB_USER: user,
      DB_PASSWORD: pw,
      APP_BASE_URL: origin,
      MAIL_MODE: 'local',
      MAIL_LOCAL_DIR: inbox,
      RESEND_WEBHOOK_SECRET: 'whsec_' + secret.toString('base64'),
    },
    stdio: ['ignore', log, log],
  })
  closeSync(log)
  for (let i = 0; i < 200; ++i) {
    if (child.exitCode !== null) break
    try {
      const response = await fetch(origin + '/api/auth/config', {
        signal: AbortSignal.timeout(600),
      })
      if (response.ok && (await response.json()).emailVerificationAvailable) return
    } catch {
      /* starting */
    }
    await delay(250)
  }
  // Only framework exception types may leave the test directory.
  const errors = readFileSync(join(root, 'api.log'), 'utf8').match(/Caused by: [\w.]+/g) ?? []
  throw new Error('Local API did not start. ' + errors.join(', '))
}
async function stop() {
  if (child && child.exitCode === null) {
    const stopped = once(child, 'exit')
    child.kill('SIGTERM')
    await stopped
  }
  if (pgStarted) pg('pg_ctl', ['-D', db, '-m', 'fast', '-w', 'stop'])
  rmSync(root, { recursive: true, force: true })
}
async function api(path, body, auth, headers = {}) {
  const response = await fetch(origin + '/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(auth ? { Authorization: 'Bearer ' + auth } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  const data = await response.json().catch(() => ({}))
  if (response.status >= 500) {
    const errors = readFileSync(join(root, 'api.log'), 'utf8').match(/Caused by: [\w.]+/g) ?? []
    throw new Error(path + ' server error ' + response.status + ' ' + errors.join(', '))
  }
  return { status: response.status, data, cache: response.headers.get('cache-control') }
}
const allMail = () =>
  readdirSync(inbox)
    .filter((file) => file.endsWith('.json'))
    .map((file) => JSON.parse(readFileSync(join(inbox, file), 'utf8')))
const link = (message) => message.text.match(/#token=([a-zA-Z0-9_-]{43})/)?.[1]
const seen = new Set()
async function nextMail(to, predicate = () => true) {
  for (let i = 0; i < 80; ++i) {
    const found = allMail().find((m) => !seen.has(m.id) && m.to === to && predicate(m))
    if (found) {
      seen.add(found.id)
      return found
    }
    await delay(50)
  }
  throw new Error('Local test email did not arrive.')
}
async function webhook(mail, type, valid = true) {
  const payload = { type, data: { email_id: mail.id, tags: { dispatch: mail.id } } }
  const id = 'msg_' + randomUUID()
  const time = String(Math.floor(Date.now() / 1000))
  const sig = createHmac('sha256', secret)
    .update(id + '.' + time + '.' + JSON.stringify(payload))
    .digest('base64')
  return api('email-verifications/webhook', payload, null, {
    'svix-id': id,
    'svix-timestamp': time,
    'svix-signature': 'v1,' + (valid ? sig : 'bad'),
  })
}

async function verifyFlow() {
  const email = 'journey@example.com'
  const changed = 'new@example.com'
  const password = 'Aa1!' + randomBytes(12).toString('hex')
  const register = (email, locale) => api('auth/register', { email, password, locale })
  const login = (email) => api('auth/login', { email, password })
  const status = (auth) => api('email-verifications/status', undefined, auth)
  const send = (auth, body = {}) => api('email-verifications/request', body, auth)
  const confirm = (mail) => api('email-verifications/confirm', { token: link(mail) })
  const advance = (id) =>
    sql(
      `UPDATE email_verification_link SET created_at = now() - interval '61 seconds' WHERE user_seq = ${id}`,
    )
  check((await status()).status === 401, 'status is private')
  check((await send()).status === 401, 'anonymous request rejected')
  const a = await register(email, 'zh-TW')
  const auth = a.data.token
  const id = a.data.userSeq
  check(
    a.status === 200 &&
      !!auth &&
      Number.isInteger(id) &&
      a.data.emailVerified === false &&
      a.data.emailVerificationAvailable,
    'registration issues unverified member session',
  )
  const first = await nextMail(email)
  check(
    first.subject === '確認你的 Expense Tracker 信箱' &&
      first.text.includes(origin + '/verify-email#token=') &&
      first.html.includes(link(first)),
    'Chinese HTML and text contain the same first-party fragment link',
  )
  check(
    !readFileSync(join(root, 'api.log'), 'utf8').includes(link(first)) &&
      sql(`SELECT length(token_hash) FROM email_verification_link WHERE user_seq=${id}`) === '64',
    'only a digest is persisted and logs omit the link',
  )
  const details = await status(auth)
  check(
    details.data.maskedEmail === 'j•••@example.com' &&
      details.data.resendAfterSeconds > 0 &&
      details.cache?.includes('no-store'),
    'masked address, active cooldown and no-store',
  )
  check((await send(auth)).status === 429, '60-second resend cooldown')
  check(
    (await api('email-verifications/confirm')).status >= 400 && !(await status(auth)).data.verified,
    'GET never consumes a token',
  )
  check(
    (await api('email-verifications/confirm', { token: randomBytes(32).toString('base64url') }))
      .status === 400,
    'invalid proof rejected',
  )
  advance(id)
  const resend = await Promise.all([send(auth, { locale: 'ja' }), send(auth, { locale: 'ja' })])
  check(
    resend
      .map((r) => r.status)
      .sort()
      .join(',') === '202,429',
    'concurrent resends produce one active link',
  )
  const second = await nextMail(email)
  check(
    second.subject.includes('メール') && (await confirm(first)).data.detail === 'REPLACED',
    'Japanese resend supersedes earlier token',
  )
  const verified = await Promise.all([confirm(second), confirm(second)])
  check(
    verified
      .map((r) => r.status)
      .sort()
      .join(',') === '200,410' && verified.every((r) => !r.data.token),
    'one concurrent confirmation, no cross-device login',
  )
  check(
    (await api('auth/me', undefined, auth)).data.emailVerified,
    'original session sees verified flag',
  )
  check((await confirm(second)).data.detail === 'USED', 'single-use enforced')
  const b = await register('friend@example.com', 'en-AU')
  const bmail = await nextMail('friend@example.com')
  check(
    bmail.subject.includes('Confirm your') && !(await status(b.data.token)).data.verified,
    'English and account isolation',
  )
  check(
    (await webhook(bmail, 'email.bounced', false)).status === 401,
    'bad webhook signature rejected',
  )
  await webhook(bmail, 'email.bounced')
  await webhook(bmail, 'email.delivered')
  check(
    (await status(b.data.token)).data.delivery === 'BOUNCED' &&
      (await confirm(bmail)).status === 410,
    'signed bounce invalidates link and wins over delayed delivery',
  )
  const c = await register('expiry@example.com', 'ko')
  const cmail = await nextMail('expiry@example.com')
  sql(
    `UPDATE email_verification_link SET created_at=now()-interval '31 minutes', expires_at=now()-interval '1 minute' WHERE user_seq=${c.data.userSeq}`,
  )
  check(
    cmail.subject.includes('인증') && (await confirm(cmail)).data.detail === 'EXPIRED',
    'Korean message and expired link rejected',
  )
  advance(id)
  const change = { newEmail: changed, currentPassword: password, locale: 'en-AU' }
  check(
    (await send(auth, { ...change, currentPassword: 'wrong' })).status === 400,
    'address change requires password',
  )
  check(
    (await send(auth, change)).status === 202 &&
      (await api('auth/me', undefined, auth)).data.email === email,
    'old login remains until new address confirmed',
  )
  const replacement = await nextMail(changed)
  check(
    (await api('email-verifications/cancel', {}, auth)).status === 204 &&
      (await confirm(replacement)).status === 410,
    'cancelling address change invalidates outstanding proof',
  )
  advance(id)
  check((await send(auth, change)).status === 202, 'new change request after cancellation')
  const accepted = await nextMail(changed)
  check(
    (await confirm(accepted)).data.changed && (await status(auth)).status === 401,
    'verification of changed address revokes former sessions',
  )
  const warning = await nextMail(email)
  check(
    !link(warning) && !warning.text.includes(changed),
    'security notice to former mailbox discloses no new email',
  )
  const latest = await login(changed)
  check(
    (await login(email)).status === 401 && latest.status === 200 && latest.data.userSeq === id,
    'only new address signs in to the same account',
  )
  advance(id)
  advance(b.data.userSeq)
  check(
    (await send(latest.data.token, { ...change, newEmail: 'friend@example.com' })).status === 202,
    'change request does not disclose another account',
  )
  const conflict = await nextMail('friend@example.com')
  check(
    (await confirm(conflict)).status === 409 &&
      (await api('auth/me', undefined, latest.data.token)).data.email === changed,
    'duplicate address requires manual review, no account merge',
  )
  advance(id)
  check(
    (await send(latest.data.token, { ...change, newEmail: 'other@example.com' })).status === 429,
    'five link requests per hour including cancelled changes',
  )
  const reset = (email) =>
    api('auth/email-code', { email, purpose: 'RESET_PASSWORD', locale: 'en-AU' })
  const unknown = await reset('unknown@example.com')
  const known = await reset(changed)
  check(
    known.status === 202 &&
      unknown.status === known.status &&
      JSON.stringify(unknown.data) === JSON.stringify(known.data),
    'recovery request has identical public responses',
  )
  const recovery = await nextMail(changed, (m) => m.subject.includes('reset code'))
  const code = recovery.text.match(/\b\d{6}\b/)?.[0]
  check(
    !!code &&
      !recovery.subject.includes(code) &&
      !allMail().some((m) => m.to === 'unknown@example.com'),
    'recovery code is in the message only, no mail to unknown accounts',
  )
  const request = { email: changed, password: password + 'New', code, locale: 'en-AU' }
  const wrong = code === '000000' ? '000001' : '000000'
  await api('auth/reset-password', { ...request, code: wrong })
  check(
    sql("SELECT attempts FROM email_verification_code WHERE email_normalized='new@example.com'") ===
      '1',
    'failed recovery attempts survive transaction boundary',
  )
  const resetOk = await api('auth/reset-password', request)
  check(
    resetOk.status === 200 &&
      (await status(latest.data.token)).status === 401 &&
      (await api('auth/reset-password', request)).status === 400,
    'one reset, all previous sessions revoked',
  )
  check((await confirm(conflict)).status === 410, 'recovery retires pending email changes')
  check(
    (await api('account/delete', { password: request.password }, resetOk.data.token)).status ===
      204 && sql(`SELECT count(*) FROM email_verification_link WHERE user_seq=${id}`) === '0',
    'deletion removes all member verification links',
  )
  const log = readFileSync(join(root, 'api.log'), 'utf8')
  check(
    !log.includes(password) &&
      !log.includes(auth) &&
      !log.includes(changed) &&
      !allMail().some((m) => link(m) && log.includes(link(m))),
    'no passwords, tokens or email addresses in application logs',
  )
}
try {
  await start()
  await verifyFlow()
  console.log('Email API checks passed:', checks)
} catch (error) {
  // Shell errors may contain private temp paths. Keep diagnostics focused on failed assertions.
  console.error(
    error.status === undefined
      ? error.message
      : 'Local PostgreSQL command failed, verify PostgreSQL tools on PATH.',
  )
  process.exitCode = 1
} finally {
  await stop()
}
