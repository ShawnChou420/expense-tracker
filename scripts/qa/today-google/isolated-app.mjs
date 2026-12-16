// Run against a private, short-lived cluster only. No inherited API, DB, mail or Google credentials.
import { execFileSync, spawn } from 'node:child_process'
import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto'
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  openSync,
  closeSync,
  rmSync,
  existsSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

const host = '127.0.0.1'
const cp = (name) =>
  readFileSync(
    resolve(process.argv[2] || join(import.meta.dirname, '..'), name + '.cp'),
    'utf8',
  ).trim()
const privateEnv = (root) => ({ PATH: process.env.PATH, HOME: root, LANG: 'C', LC_ALL: 'C' })
async function freePort(port = 0) {
  const listener = createServer().listen(port, host)
  await once(listener, 'listening')
  const chosen = listener.address().port
  listener.close()
  await once(listener, 'close')
  return String(chosen)
}

export async function isolated(test, { web = false } = {}) {
  const apiPort = await freePort(web ? 8080 : 0)
  const pgPort = await freePort()
  const base = 'http://' + host + ':' + apiPort
  const root = mkdtempSync(join(tmpdir(), 'et-qa-'))
  const dir = join(root, 'pg')
  const inbox = join(root, 'mail')
  const logs = []
  const user = 'et_qa'
  const pw = randomBytes(32).toString('hex')
  const env = privateEnv(root)
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const sensitive = new Set([pw])
  let proc,
    dbStarted = false,
    count = 0
  function run(program, args, supplied = env) {
    try {
      return execFileSync(program, args, {
        cwd: root,
        env: supplied,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim()
    } catch (err) {
      throw new Error(program + ' failed, exit ' + err.status)
    }
  }
  function sql(statement) {
    return run('psql', [
      '-X',
      '-qAt',
      '-h',
      root,
      '-p',
      pgPort,
      '-U',
      user,
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      statement,
    ])
  }
  function token(claims = {}, key = privateKey) {
    const now = Math.floor(Date.now() / 1000)
    const info = {
      sub: 'subject-' + randomUUID(),
      iss: 'https://accounts.google.com',
      aud: 'local-qa',
      email: randomUUID() + '@example.test',
      email_verified: true,
      name: 'QA',
      iat: now,
      exp: now + 3600,
      ...claims,
    }
    const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
    const data = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode(info)
    const credential = data + '.' + sign('RSA-SHA256', Buffer.from(data), key).toString('base64url')
    for (const value of [info.sub, info.email, credential]) if (value) sensitive.add(value)
    return credential
  }
  async function call(path, body, status = 200, session, method = body ? 'POST' : 'GET') {
    assert.match(path, /^[a-z0-9]/i)
    const res = await fetch(base + '/api/' + path, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: {
        'Content-Type': 'application/json',
        ...(session ? { Authorization: 'Bearer ' + session } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    const result = await res.json().catch(() => ({}))
    assert.ok(
      [status].flat().includes(res.status),
      path.split('?')[0] + ' expected ' + status + ' got ' + res.status + ' ' + (result.code || ''),
    )
    for (const value of [body?.email, body?.password, result.token]) if (value) sensitive.add(value)
    count++
    return result
  }
  async function stop() {
    if (proc && proc.exitCode === null && !proc.signalCode) {
      const done = once(proc, 'exit')
      proc.kill('SIGTERM')
      await done
    }
    proc = null
  }
  async function launch(mode, mail = false) {
    await stop()
    const mock = mode === 'enabled'
    const classpath = cp(mode === 'previous' ? 'previous' : 'current')
    const file = join(root, 'api-' + logs.length + '.log')
    logs.push(file)
    const fd = openSync(file, 'w', 0o600)
    proc = spawn(
      'java',
      [
        '-Xmx300m',
        '-Djava.io.tmpdir=' + root,
        '-cp',
        (mock ? root + ':' : '') + classpath,
        'com.expensetracker.ExpenseTrackerApplication',
      ],
      {
        cwd: root,
        stdio: ['ignore', fd, fd],
        env: {
          ...env,
          SERVER_ADDRESS: host,
          API_PORT: apiPort,
          DB_USER: user,
          DB_PASSWORD: pw,
          DB_URL: 'jdbc:postgresql://' + host + ':' + pgPort + '/postgres',
          GOOGLE_CLIENT_ID: mock ? 'local-qa' : '',
          MAIL_MODE: mail ? 'local' : 'disabled',
          MAIL_LOCAL_DIR: inbox,
          APP_BASE_URL: 'http://localhost:5173',
        },
      },
    )
    closeSync(fd)
    for (let i = 0; i < 180 && proc.exitCode === null; i++) {
      try {
        const r = await fetch(base + '/api/auth/config', { signal: AbortSignal.timeout(800) })
        if (r.ok) {
          const config = await r.json()
          assert.equal(config.googleClientId || '', mock ? 'local-qa' : '')
          assert.equal(config.emailVerificationAvailable, mail)
          return config
        }
      } catch (err) {
        if (err.code === 'ERR_ASSERTION') throw err
      }
      await delay(200)
    }
    throw Error('Failed to start ' + mode)
  }
  function verifyLogs() {
    const log = logs.map((p) => readFileSync(p, 'utf8')).join('\n')
    const events = sql("SELECT COALESCE(error_code,'') || details::text FROM user_activity_event")
    assert.ok(
      !log.includes('eyJhbGciOi') && !log.includes('@example.test'),
      'logs contain a credential or email',
    )
    for (const value of sensitive)
      assert.ok(!log.includes(value) && !events.includes(value), 'privacy check')
  }
  try {
    const secret = join(root, 'bootstrap')
    writeFileSync(secret, pw, { mode: 0o600 })
    run('initdb', [
      '-D',
      dir,
      '-U',
      user,
      '--locale=C',
      '-E',
      'UTF8',
      '--auth-local=trust',
      '--auth-host=scram-sha-256',
      '--pwfile',
      secret,
    ])
    rmSync(secret)
    run('pg_ctl', [
      '-D',
      dir,
      '-l',
      join(root, 'pg.log'),
      '-o',
      '-p ' + pgPort + ' -h ' + host + ' -k "' + root + '"',
      '-w',
      'start',
    ])
    dbStarted = true
    writeFileSync(join(root, 'public.der'), publicKey.export({ type: 'spki', format: 'der' }))
    run('javac', [
      '-proc:none',
      '-cp',
      cp('current'),
      '-d',
      root,
      join(import.meta.dirname, 'LocalGoogleFixture.java'),
    ])
    await test({ launch, call, token, sql, apiPort, inbox, verifyLogs, sensitive })
    await stop()
    verifyLogs()
    console.log('PASS', count, 'direct API calls and server/activity log privacy')
  } catch (err) {
    for (const file of logs) {
      if (!existsSync(file)) continue
      const lines = readFileSync(file, 'utf8').split('\n')
      // Display exception class names only. Do not dump potentially sensitive SQL, tokens or bodies.
      console.error(
        [
          ...new Set(lines.flatMap((s) => s.match(/[a-zA-Z0-9_.]+(?:Exception|Error)\b/g) || [])),
        ].slice(-8),
      )
    }
    throw err
  } finally {
    await stop()
    if (dbStarted) run('pg_ctl', ['-D', dir, '-m', 'fast', '-w', 'stop'])
    rmSync(root, { recursive: true, force: true })
  }
}
