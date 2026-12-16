import { isolated } from './isolated-app.mjs'
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

await isolated(async ({ launch, token, sql, call, apiPort, inbox }) => {
  const password = 'Aa1!' + randomBytes(15).toString('hex')
  const payment = {
    id: 'old-expense',
    date: '2026-12-16',
    amountCents: 1975,
    category: 'COFFEE',
    group: 'FOOD',
    status: 'PAID',
    frequency: 'NONE',
  }
  const old = { email: 'legacy@example.test', password }
  const google = 'auth/google',
    link = google + '/link',
    me = 'auth/me'
  const reg = (email = randomUUID() + '@example.test') => call('auth/register', { email, password })
  const get = (path, session) => call(path, undefined, 200, session)
  const profile = (session) => get(me, session)
  const ledger = (session) => get('expenses', session)
  const confirm = (session, idToken, expected = 204, more = {}) =>
    call(link, { idToken, ...more }, expected, session)
  const login = (claims, status = 200) =>
    call(google, { idToken: token(claims), locale: 'zh-TW' }, status)
  const version = () =>
    sql(
      'SELECT version FROM flyway_schema_history WHERE success ORDER BY installed_rank DESC LIMIT 1',
    )

  await launch('previous')
  assert.equal(version(), '29')
  const existing = await reg(old.email)
  await call('expenses/' + payment.id, payment, 200, existing.token, 'PUT')
  const before = await ledger(existing.token)
  const digest = () => sql('SELECT md5(password_hash) FROM user_info WHERE seq=' + existing.userSeq)
  const original = digest()
  const disabled = await launch('disabled')
  assert.equal(version(), '30')
  assert.equal(disabled.googleClientId, '')
  assert.equal(disabled.themes.items.length, 5)
  assert.equal(disabled.passwordResetAvailable, false)
  assert.equal(disabled.emailVerification, false)
  assert.ok(digest() === original)
  assert.equal((await profile(existing.token)).hasPassword, true)
  assert.deepEqual(await ledger(existing.token), before)
  await call(google, { idToken: 'disabled' }, 404)
  await confirm(existing.token, 'disabled', 404)
  await confirm(undefined, 'disabled', 401)
  const previousLogin = await call('auth/login', old)
  assert.equal(previousLogin.userSeq, existing.userSeq)
  assert.equal(previousLogin.googleLinked, false)
  assert.equal(previousLogin.newAccount, false)
  assert.equal(sql('SELECT auth_provider FROM user_info WHERE seq=' + existing.userSeq), 'PASSWORD')
  console.log(
    'PASS V29 to V30, existing hash, session, password and ledger intact with Google disabled',
  )

  await launch('enabled', true)
  const life = execFileSync(process.execPath, ['scripts/test-life-local.mjs', apiPort, inbox], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  console.log(life.trim())
  const sample = { sub: 'subject-' + randomUUID(), email: old.email }
  const proof = token(sample)
  assert.equal((await call(google, { idToken: proof }, 409)).code, 'ACCOUNT_EXISTS_LOGIN_REQUIRED')
  await confirm(undefined, proof, 401)
  assert.equal((await profile(existing.token)).googleLinked, false)
  assert.equal(sql('SELECT count(*) FROM user_info WHERE google_sub IS NOT NULL'), '0')
  await confirm(existing.token, proof, 204, { userSeq: 999999 })
  const member = await profile(existing.token)
  assert.equal(member.googleLinked && member.hasPassword && member.emailVerified, true)
  assert.equal((await get('account', existing.token)).googleLinked, true)
  assert.equal((await confirm(existing.token, proof, 409)).code, 'GOOGLE_ACCOUNT_MISMATCH')
  const back = await login({ ...sample, email: 'changed@example.test' })
  assert.equal(back.userSeq, existing.userSeq)
  assert.equal(back.email, old.email)
  assert.equal(back.newAccount, false)
  assert.deepEqual(await ledger(back.token), before)
  assert.deepEqual(await ledger(previousLogin.token), before)
  assert.equal((await login({ email: old.email }, 409)).code, 'GOOGLE_ACCOUNT_MISMATCH')
  const passwordRequired = await call('account/delete', { googleIdToken: proof }, 400, back.token)
  assert.equal(passwordRequired.detail, '請輸入密碼')
  await call('auth/logout', {}, 204, back.token)
  await call(me, undefined, 401, back.token)
  assert.equal((await call('auth/login', old)).userSeq, existing.userSeq)
  console.log(
    'PASS unverified conflict, ownership, matching email, sub first, all sessions and records',
  )

  const different = await reg()
  assert.equal((await confirm(different.token, proof, 409)).code, 'GOOGLE_ALREADY_LINKED')
  const otherGoogle = token()
  const prompt = await confirm(different.token, otherGoogle, 409)
  assert.equal(prompt.code, 'GOOGLE_EMAIL_CONFIRMATION_REQUIRED')
  assert.match(prompt.googleEmail, /^[0-9a-f]•••@example\.test$/)
  assert.equal((await profile(different.token)).googleLinked, false)
  await confirm(different.token, otherGoogle, 204, { confirmDifferentEmail: true })
  const after = await profile(different.token)
  assert.ok(after.googleLinked && !after.emailVerified && after.email === different.email)
  await call('account/delete', { password, googleIdToken: 'ignored' }, 204, different.token)
  await call(me, undefined, 401, different.token)
  console.log(
    'PASS different email requires confirmation, address and verification preserved, password deletion',
  )

  const current = Math.floor(Date.now() / 1000)
  const wrongKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
  const bad = [
    token({ aud: 'wrong' }),
    token({ iss: 'wrong' }),
    token({ iat: current - 3700, exp: current - 100 }),
    token({ exp: undefined }),
    token({ iat: undefined }),
    token({ iat: current + 120 }),
    token({}, wrongKey),
  ]
  const invalid = await call(google, { idToken: bad[0] }, 401)
  assert.equal(invalid.code, 'GOOGLE_INVALID_TOKEN')
  for (const idToken of bad.slice(1))
    assert.deepEqual(await call(google, { idToken }, 401), invalid)
  await call(google, { idToken: 'x'.repeat(4097) }, 400)
  assert.equal((await login({ email_verified: false }, 400)).code, 'EMAIL_UNVERIFIED')
  console.log('PASS signature, audience, issuer, exp, iat, size and unverified email')

  const fresh = {
    sub: 'subject-' + randomUUID(),
    email: 'fresh@example.test',
    email_verified: 'true',
  }
  const idToken = token(fresh)
  const simultaneous = await Promise.all(Array.from({ length: 6 }, () => call(google, { idToken })))
  const a = simultaneous[0]
  assert.equal(new Set(simultaneous.map((r) => r.userSeq)).size, 1)
  assert.equal(simultaneous.filter((r) => r.newAccount).length, 1)
  assert.equal(new Set(simultaneous.map((r) => r.token)).size, 6)
  assert.equal(
    sql(
      'SELECT count(*) FROM user_info WHERE seq=' +
        a.userSeq +
        " AND password_hash IS NULL AND email_verified_at IS NOT NULL AND auth_provider='GOOGLE' AND google_sub IS NOT NULL",
    ),
    '1',
  )
  assert.ok(a.googleLinked && a.emailVerified && !a.hasPassword)
  assert.equal((await get('account', a.token)).hasPassword, false)
  await call('auth/login', { email: fresh.email, password }, 401)
  const noPassword = await call(
    'account/password',
    { currentPassword: password, newPassword: 'X' + password },
    400,
    a.token,
  )
  assert.match(noPassword.detail, /Google/)
  const noEmail = await call(
    'email-verifications/request',
    { currentPassword: password, newEmail: 'another@example.test' },
    400,
    a.token,
  )
  assert.match(noEmail.detail, /Google/)
  assert.deepEqual(await ledger(a.token), [])
  await call('expenses/' + payment.id, payment, 200, a.token, 'PUT')
  console.log('PASS six simultaneous signups, one account, six sessions, Google-only restrictions')

  const del = (value, status) => call('account/delete', { googleIdToken: value }, status, a.token)
  const missingAccount = await login()
  const missingProof = await call('account/delete', {}, 400, missingAccount.token)
  assert.match(missingProof.detail, /Google/)
  for (let i = 0; i < 4; i++)
    await call('account/delete', { googleIdToken: bad[0] }, 401, missingAccount.token)
  await call('account/delete', { googleIdToken: token() }, 429, missingAccount.token)
  assert.equal((await profile(missingAccount.token)).userSeq, missingAccount.userSeq)
  await del(idToken, 400)
  await del(token({ ...fresh, iat: current - 301 }), 400)
  await del(token({ ...fresh, iat: current + 40 }), 400)
  await del(token(), 400)
  assert.equal((await ledger(a.token)).length, 1)
  await delay(1100)
  const events = sql(
    "SELECT string_agg(DISTINCT event_type,',') FROM user_activity_event WHERE category='USER' AND event_type LIKE 'GOOGLE_%'",
  )
  for (const t of ['GOOGLE_REGISTER', 'GOOGLE_LOGIN', 'GOOGLE_LINK', 'GOOGLE_LOGIN_FAILED'])
    assert.ok(events.includes(t), t)
  assert.equal(
    sql(
      'SELECT count(*) FROM user_activity_event WHERE user_seq=' +
        a.userSeq +
        " AND event_type='GOOGLE_REGISTER'",
    ),
    '1',
  )
  await del(token(fresh), 204)
  for (const table of [
    'auth_session',
    'expense_record',
    'expense_payment',
    'user_activity_event',
  ]) {
    assert.equal(sql('SELECT count(*) FROM ' + table + ' WHERE user_seq=' + a.userSeq), '0')
  }
  assert.equal(sql('SELECT count(*) FROM user_info WHERE seq=' + a.userSeq), '0')
  await call(me, undefined, 401, simultaneous[1].token)
  assert.deepEqual(await ledger(existing.token), before)
  console.log(
    'PASS separate deletion proof, replay and age rejection, cleanup, other account intact',
  )

  const pending = await reg()
  for (let i = 0; i < 5; i++)
    await call('account/delete', { password: 'invalid' }, 400, pending.token)
  await call('account/delete', { password }, 429, pending.token)
  assert.equal((await profile(pending.token)).userSeq, pending.userSeq)
  const workspace = await reg()
  sql('UPDATE user_info SET email_verified_at=now() WHERE seq=' + workspace.userSeq)
  assert.equal((await login({ email: workspace.email }, 409)).code, 'ACCOUNT_EXISTS_LOGIN_REQUIRED')
  assert.equal(
    (await login({ email: workspace.email, hd: 'example.test' })).userSeq,
    workspace.userSeq,
  )
  const gmail = randomUUID() + '@gmail.com'
  const gmailUser = await reg()
  sql(
    "UPDATE user_info SET email_normalized='" +
      gmail +
      "',email_verified_at=now() WHERE seq=" +
      gmailUser.userSeq,
  )
  assert.equal((await login({ email: gmail })).userSeq, gmailUser.userSeq)

  const race = await reg()
  const raceProofs = [token({ email: race.email }), token({ email: race.email })]
  const claims = await Promise.all(raceProofs.map((p) => confirm(race.token, p, [204, 409])))
  assert.equal(claims.filter((r) => r.code === 'GOOGLE_ACCOUNT_MISMATCH').length, 1)
  const winner = await call(google, { idToken: raceProofs[claims.findIndex((r) => !r.code)] })
  assert.equal(winner.userSeq, race.userSeq)
  assert.equal(
    (await call(google, { idToken: raceProofs[claims.findIndex((r) => r.code)] }, 409)).code,
    'GOOGLE_ACCOUNT_MISMATCH',
  )
  sql(
    "UPDATE user_info SET account_status='DISABLED' WHERE seq IN (" +
      existing.userSeq +
      ',' +
      pending.userSeq +
      ')',
  )
  await login(sample, 403)
  await login({ email: pending.email }, 403)
  await confirm(existing.token, proof, 401)
  await call(me, undefined, 401, existing.token)
  console.log('PASS throttling, Gmail/Workspace authority, concurrent claims and disabled accounts')
  await delay(200)

  await launch('enabled')
  const noMailGoogle = await login()
  const blocked = await call(
    'email-verifications/request',
    { newEmail: 'changed@example.test' },
    400,
    noMailGoogle.token,
  )
  assert.match(blocked.detail, /Google/)
  await launch('enabled')
  const limited = await reg()
  for (let i = 0; i < 60; i++) {
    if (i % 2) await confirm(limited.token, bad[0], 401)
    else await call(google, { idToken: bad[0] }, 401)
  }
  assert.equal((await confirm(limited.token, bad[0], 429)).code, 'RATE_LIMITED')
  assert.equal((await call(google, { idToken: bad[0] }, 429)).code, 'RATE_LIMITED')
  await call('auth/login', { email: limited.email, password })
  console.log('PASS 60 requests per IP across both endpoints, no effect on password login')
})
