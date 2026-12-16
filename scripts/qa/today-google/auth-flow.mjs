import { openBrowser } from './fixtures.mjs'
import { livePage } from './web-gis.mjs'
import { isolated } from './isolated-app.mjs'
import { randomBytes, randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'

await isolated(
  async (server) => {
    await server.launch('enabled')
    const { sql, call } = server
    const newAccount = {
      sub: 'subject-' + randomUUID(),
      email: 'traveller@example.test',
      name: '旅人',
    }
    const returning = { sub: 'subject-' + randomUUID(), email: 'member@example.test' }
    const password = 'Aa1!' + randomBytes(12).toString('hex')
    const existing = await call('auth/register', { email: returning.email, password })
    const other = await call('auth/register', { email: 'third@example.test', password })
    const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Australia/Sydney' }).format(
      new Date(),
    )
    const expense = {
      id: 'member-17',
      date,
      amountCents: 3174,
      category: 'COFFEE',
      group: 'FOOD',
      status: 'PAID',
      frequency: 'NONE',
    }
    await call('expenses/' + expense.id, expense, 200, existing.token, 'PUT')
    const browser = await openBrowser()
    let ui
    try {
      ui = await livePage(browser, server)
      const {
        state,
        page,
        context,
        shot,
        google,
        openAuth,
        panel,
        account,
        openAccount,
        closeAccount,
        home,
        signout,
        check,
        card,
        api,
        calls,
        sessions,
      } = ui
      const email = panel.locator('input[type=email]')
      const pw = panel.locator('input[type=password]')
      const submit = panel.locator('[type=submit]')
      const authDone = () => page.locator('.et-settings [data-open=account]').waitFor()
      const popup = page.locator('.van-dialog:visible')
      const googleClick = async (path, status) => {
        const response = page.waitForResponse(
          (res) => new URL(res.url()).pathname === '/api/' + path,
        )
        await google.click()
        const reply = await response
        assert.equal(reply.status(), status, path)
      }
      const settings = (id) => 'et.today.v1.' + id
      const layout = (id) => page.evaluate((key) => localStorage.getItem(key), settings(id))
      const order = () =>
        page
          .locator('.et-board [data-today]')
          .evaluateAll((els) => els.map((el) => el.dataset.today))
      const homeReady = () => card('timeline').waitFor()
      const signedOut = () => page.evaluate(() => !localStorage.getItem('expense-tracker.session'))
      const freshLogin = () => sessions.filter((s) => s.path === '/api/auth/google').at(-1)
      const records = (id) =>
        Number(sql('SELECT count(*) FROM expense_record WHERE user_seq=' + id))
      const linked = (id) =>
        sql('SELECT google_sub IS NOT NULL FROM user_info WHERE seq=' + id) === 't'
      async function credentials(address) {
        await email.fill(address)
        await pw.fill(password)
        await submit.click()
        await authDone()
      }
      async function edit(move) {
        await page.locator('.edit-home').click()
        const sheet = page.locator('[data-sheet=home]')
        await move(sheet)
        await sheet.locator('.et-primary').click()
        await sheet.waitFor({ state: 'hidden' })
      }
      async function addTask(title) {
        await card('tasks').locator('.card-heading .et-link').click()
        const input = card('tasks').locator('input')
        await input.fill(title)
        await card('tasks').locator('form button[type=submit]').click()
        await card('tasks').getByText(title, { exact: true }).waitFor()
      }

      await addTask('整理露營裝備')
      await page.locator('[data-nav=add]').click()
      await page.locator('[data-add=expense]').click()
      const form = page.locator('form.cash-sheet:visible')
      for (const key of '26.85')
        await form.locator('.keypad button[aria-label="' + key + '"]').click()
      await form.locator('.cash-note input').fill('露營晚餐')
      await form.locator('button[type=submit]').click()
      await form.waitFor({ state: 'hidden' })
      await home()
      await homeReady()
      await card('timeline')
        .getByText(/26\.85/)
        .first()
        .waitFor()
      const guestLayout = await layout('guest')
      assert.ok(guestLayout)
      await openAuth(true)
      await google.waitFor()
      await check()
      await shot('auth-register')
      await google.click()
      await panel.locator('.auth-sheet__header button').last().click()
      await panel.waitFor({ state: 'hidden' })
      state.claims = newAccount
      await page.evaluate(() => window.respondLater())
      assert.equal(api.includes('/api/auth/google'), false)
      assert.ok(await signedOut())
      await home()
      await card('tasks').getByText('整理露營裝備').waitFor()
      console.log('PASS guest task and expense, close and stale signup callback')

      await openAuth()
      await google.waitFor()
      await shot('auth-login')
      await googleClick('auth/google', 200)
      await authDone()
      const fresh = freshLogin()
      assert.ok(fresh.newAccount && fresh.emailVerified && fresh.googleLinked && !fresh.hasPassword)
      assert.equal(records(fresh.userSeq), 0)
      assert.equal(api.filter((path) => path.startsWith('/api/life/import')).length, 0)
      await home()
      await homeReady()
      const offer = page.locator('.et-alert .et-link').filter({ hasText: /匯入訪客|Import guest/ })
      await offer.click()
      const transfer = page.locator('[data-sheet=transfer]')
      await transfer.locator('.et-primary').click()
      await transfer.locator('[role=status]').waitFor()
      assert.equal(records(fresh.userSeq), 0)
      await shot('auth-import-preview')
      await transfer.locator('.et-primary').click()
      await transfer.waitFor({ state: 'hidden' })
      await homeReady()
      await card('timeline')
        .getByText(/26\.85/)
        .first()
        .waitFor()
      assert.equal(records(fresh.userSeq), 1)
      assert.equal(api.filter((path) => path === '/api/life/import').length, 1)
      assert.equal(await offer.count(), 0)
      await card('tasks').locator('h2 button').click()
      await card('tasks').getByText('整理露營裝備').waitFor()
      await edit(async (sheet) => {
        await sheet.locator('[data-card=savings] button').nth(1).click()
        await sheet.locator('[data-card=tasks] button').nth(1).click()
      })
      const firstOrder = await order()
      assert.deepEqual(firstOrder, ['timeline', 'savings', 'tasks', 'fuel', 'tools'])
      const firstLayout = await layout(fresh.userSeq)
      assert.notEqual(firstLayout, guestLayout)
      assert.equal(await layout('guest'), guestLayout)
      await page.reload()
      await homeReady()
      assert.deepEqual(await order(), firstOrder)
      await card('tasks').getByText('整理露營裝備').waitFor()
      assert.equal(sessions.filter((s) => s.path === '/api/auth/me').at(-1).userSeq, fresh.userSeq)
      assert.equal(api.filter((path) => path === '/api/life/import').length, 1)
      assert.equal(await offer.count(), 0)
      assert.ok(
        await page.evaluate(() => {
          const stored = JSON.parse(localStorage.getItem('expense-tracker.session'))
          return (
            Object.keys(stored).sort().join(',') === 'email,expiresAt,token' &&
            ![...Object.values(localStorage), ...Object.values(sessionStorage)].some((value) =>
              value.includes('eyJhbGciOi'),
            )
          )
        }),
      )
      await openAccount()
      await check()
      assert.equal(await account.locator('#account-password-title').count(), 0)
      assert.equal(await account.locator('input[type=password]').count(), 0)
      await shot('auth-google-only')
      await closeAccount()
      await home()
      await card('fuel').locator('h2 button').click()
      const fuel = card('fuel')
      const postcode = fuel.locator('input')
      await postcode.fill('2680')
      await postcode.press('Enter')
      await fuel.locator('.fuel-card__price').filter({ hasText: '179.9' }).waitFor()
      assert.doesNotMatch(await fuel.locator('.fuel-card__station').innerText(), /km ·/)
      await fuel.locator('h2 button').click()
      await fuel.locator('.fuel-summary').filter({ hasText: '179.9' }).waitFor()
      const updatedLayout = await layout(fresh.userSeq)
      state.price = 1912
      await signout()
      assert.equal(await layout('guest'), guestLayout)
      assert.doesNotMatch(await page.locator('.et-board').innerText(), /26\.85|整理露營裝備|179\.9/)
      console.log('PASS signup, explicit preview and one import, custom layout, restore, logout')

      state.claims = returning
      await openAuth(true)
      await email.fill(returning.email)
      await googleClick('auth/google', 409)
      const conflict = panel.locator('[role=alert]')
      await conflict.getByText('改用密碼登入').waitFor()
      assert.match(
        await conflict.innerText(),
        /這個信箱已有帳號。請先用密碼登入，再到帳號設定綁定 Google。/,
      )
      assert.equal(await email.inputValue(), returning.email)
      assert.equal(linked(existing.userSeq), false)
      assert.ok(await signedOut())
      await check()
      await shot('auth-conflict')
      await conflict.locator('button').click()
      assert.equal(await pw.evaluate((el) => el === document.activeElement), true)
      await pw.fill(password)
      await submit.click()
      await account.locator('#account-google-title').waitFor()
      await account.locator('[data-mock=gis]').waitFor()
      assert.ok(
        await account.locator('.account-google').evaluate((el) => el === document.activeElement),
      )
      assert.equal(linked(existing.userSeq), false)
      assert.equal(api.filter((p) => p === '/api/auth/google/link').length, 0)
      await check()
      await shot('auth-link')
      state.claims = { sub: 'subject-' + randomUUID(), email: 'different@example.test' }
      await googleClick('auth/google/link', 409)
      await popup.waitFor()
      assert.match(await popup.innerText(), /d•••@example\.test/)
      await shot('auth-different-email')
      await popup.locator('.van-dialog__cancel').click()
      await popup.waitFor({ state: 'hidden' })
      assert.equal(linked(existing.userSeq), false)
      state.claims = returning
      await googleClick('auth/google/link', 204)
      await account.getByText(/已綁定 Google|Google Account linked/).waitFor()
      assert.ok(linked(existing.userSeq))
      assert.equal(await account.locator('#account-password-title').count(), 1)
      await closeAccount()
      await home()
      await card('timeline')
        .getByText(/31\.74/)
        .first()
        .waitFor()
      await fuel.locator('.fuel-summary').filter({ hasText: '191.2' }).waitFor()
      assert.deepEqual(await order(), ['timeline', 'fuel', 'savings', 'tasks', 'tools'])
      assert.doesNotMatch(
        await page.locator('.et-board').textContent(),
        /26\.85|整理露營裝備|179\.9/,
      )
      await addTask('查詢下週班表')
      await edit((sheet) => sheet.locator('[data-card=savings] [role=switch]').click())
      const secondLayout = await layout(existing.userSeq)
      assert.equal(await layout(fresh.userSeq), updatedLayout)
      assert.notEqual(secondLayout, updatedLayout)
      await signout()
      await openAuth()
      await googleClick('auth/google', 200)
      await authDone()
      const same = freshLogin()
      assert.ok(same.userSeq === existing.userSeq && same.hasPassword && !same.newAccount)
      await home()
      await card('tasks').getByText('查詢下週班表').waitFor()
      assert.doesNotMatch(
        await page.locator('.et-board').textContent(),
        /26\.85|整理露營裝備|179\.9/,
      )
      assert.match(await page.locator('.et-board').textContent(), /31\.74/)
      assert.deepEqual(await order(), ['timeline', 'fuel', 'tasks', 'tools'])
      assert.equal(await layout(existing.userSeq), secondLayout)
      assert.equal(records(existing.userSeq), 1)
      await signout()
      console.log(
        'PASS conflict, preserved input, password and focus, cancel different email, link, Google re-login and isolation',
      )

      state.claims = newAccount
      await openAuth()
      await googleClick('auth/google', 200)
      await authDone()
      assert.equal(freshLogin().userSeq, fresh.userSeq)
      await home()
      await card('tasks').getByText('整理露營裝備').waitFor()
      assert.deepEqual(await order(), firstOrder)
      assert.equal(await layout(fresh.userSeq), updatedLayout)
      await openAccount()
      const danger = account.locator('.account-card-block--danger')
      assert.equal(await danger.locator('[data-mock=gis]').count(), 0)
      await danger.locator('button').first().click()
      await google.scrollIntoViewIfNeeded()
      await shot('auth-delete')
      await google.click()
      await popup.waitFor()
      await popup.locator('.van-dialog__cancel').click()
      await popup.waitFor({ state: 'hidden' })
      assert.equal(api.filter((p) => p === '/api/account/delete').length, 0)
      await danger.locator('button').first().click()
      await google.click()
      await popup.waitFor()
      const del = page.waitForResponse((r) => r.url().endsWith('/account/delete'))
      await popup.locator('.van-dialog__confirm').click()
      assert.equal((await del).status(), 204)
      await homeReady()
      assert.equal(records(fresh.userSeq), 0)
      assert.equal(await layout(fresh.userSeq), null)
      assert.equal(await layout(existing.userSeq), secondLayout)
      assert.equal(await layout('guest'), guestLayout)
      assert.equal(sql('SELECT count(*) FROM user_info WHERE seq=' + fresh.userSeq), '0')
      assert.equal(records(existing.userSeq), 1)
      assert.ok(await signedOut())
      await openAuth()
      await credentials(other.email)
      await openAccount()
      state.claims = { sub: 'subject-' + randomUUID(), email: 'second@example.test' }
      await googleClick('auth/google/link', 409)
      await popup.locator('.van-dialog__confirm').click()
      await account.getByText(/已綁定 Google|Google Account linked/).waitFor()
      const preserved = await call('auth/me', undefined, 200, other.token)
      assert.ok(
        preserved.googleLinked && !preserved.emailVerified && preserved.email === other.email,
      )
      await danger.locator('input[type=password]').fill(password)
      await danger.locator('button[type=submit]').click()
      await popup.locator('.van-dialog__confirm').click()
      await homeReady()
      assert.equal(sql('SELECT count(*) FROM user_info WHERE seq=' + other.userSeq), '0')
      assert.ok(await signedOut())
      await check()
      assert.equal(calls.filter((c) => c.status >= 500).length, 0)
      await context.close()
      console.log(
        'PASS new deletion proof, cancel and confirm, alternate email confirmation, password deletion',
      )
    } catch (err) {
      if (ui) {
        console.log(
          'Recent responses',
          ui.calls
            .slice(-9)
            .map((c) => c.status + ' ' + c.path)
            .join(' '),
          'errors',
          ui.errors,
        )
        await ui.shot('auth-debug')
      }
      throw err
    } finally {
      await browser.close()
    }
  },
  { web: true },
)
