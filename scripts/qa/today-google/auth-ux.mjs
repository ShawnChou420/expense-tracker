import { isolated } from './isolated-app.mjs'
import { livePage } from './web-gis.mjs'
import { openBrowser, themes } from './fixtures.mjs'
import { readFileSync } from 'node:fs'
import { randomBytes, randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'

await isolated(
  async (server) => {
    const browser = await openBrowser()
    const user = {
      email: 'existing@example.test',
      password: 'Aa1!' + randomBytes(12).toString('hex'),
    }
    const claims = { sub: 'subject-' + randomUUID(), email: user.email }
    let ui
    try {
      const disabled = await server.launch('disabled')
      await server.call('auth/register', user)
      ui = await livePage(browser, server)
      await ui.openAuth()
      const { panel } = ui
      const switchPanel = async (panel) => panel.locator('.auth-sheet__switch').click()
      const missing = async (ui) =>
        assert.equal(await ui.panel.locator('.google-button,.auth-sheet__divider').count(), 0)
      await missing(ui)
      await switchPanel(panel)
      await missing(ui)
      await switchPanel(panel)
      await panel.locator('input[type=email]').fill(user.email)
      await panel.locator('input[type=password]').fill(user.password)
      await panel.locator('button[type=submit]').click()
      await ui.page.locator('[data-open=account]').waitFor()
      await ui.openAccount()
      assert.equal(await ui.account.locator('.account-google').count(), 0)
      await ui.account.locator('#account-password-title').waitFor()
      assert.equal(ui.requests.length, 0)
      await ui.check()
      await ui.signout()
      await ui.context.close()
      console.log('PASS disabled login, register, password account and zero GIS requests')

      const enabled = await server.launch('enabled', true)
      ui = await livePage(browser, server, { failGis: true })
      await ui.openAuth()
      const problem = ui.panel.locator('.google-button__problem')
      await problem.waitFor()
      await ui.panel.locator('input[type=email]').fill(user.email)
      await ui.shot('auth-sdk-error')
      await ui.panel.locator('input[type=password]').fill(user.password)
      await ui.panel.locator('button[type=submit]').click()
      await ui.page.locator('[data-open=account]').waitFor()
      await ui.signout()
      await ui.openAuth()
      await problem.waitFor()
      ui.state.failGis = false
      await problem.locator('button').click()
      await ui.google.waitFor()
      const sdkRequests = ui.requests.length
      await ui.panel.locator('.auth-sheet__links .auth-sheet__link').click()
      await missing(ui)
      await ui.panel.locator('.auth-sheet__back').click()
      await ui.google.waitFor()
      await ui.google.click()
      await switchPanel(ui.panel)
      await ui.google.waitFor()
      ui.state.claims = claims
      await ui.page.evaluate(() => window.respondLater())
      assert.equal(ui.api.filter((p) => p === '/api/auth/google').length, 0)
      assert.equal(ui.requests.length, sdkRequests)
      await ui.context.setOffline(true)
      await ui.google.click()
      await ui.panel.locator('[role=alert]').waitFor()
      assert.ok(await ui.page.evaluate(() => !localStorage.getItem('expense-tracker.session')))
      await ui.context.setOffline(false)
      await ui.google.click()
      await ui.panel.getByText('改用密碼登入').waitFor()
      await ui.check()
      await ui.context.close()
      console.log(
        'PASS SDK failure, password fallback, retry, forgot, mode changes, offline recovery and stale response',
      )

      ui = await livePage(browser, server, { config: { ...enabled, emailVerification: true } })
      await ui.page.route('**/api/auth/email-code', (route) =>
        route.fulfill({ status: 202, json: { resendAfterSeconds: 60, expiresInMinutes: 10 } }),
      )
      await ui.openAuth(true)
      await ui.google.waitFor()
      await ui.panel.locator('input[type=email]').fill('another@example.test')
      await ui.panel.locator('input[type=password]').fill(user.password)
      await ui.panel.locator('button[type=submit]').click()
      await ui.panel.locator('input[autocomplete=one-time-code]').waitFor()
      await missing(ui)
      await ui.check()
      await ui.context.close()

      ui = await livePage(browser, server)
      await ui.openAuth()
      ui.state.claims = { sub: 'subject-' + randomUUID(), email: 'google-only@example.test' }
      await ui.google.click()
      await ui.page.locator('[data-open=account]').waitFor()
      ui.state.config = disabled
      await ui.openAccount()
      await ui.account
        .locator('.account-card-block--danger')
        .getByText(/請聯絡服務管理員/)
        .waitFor()
      assert.equal(await ui.account.locator('[type=password],.google-button').count(), 0)
      ui.state.config = null
      await ui.account.locator('.account-card-block--danger button').click()
      await ui.account.locator('.account-card-block--danger button.van-button--danger').click()
      await ui.google.waitFor()
      ui.state.claims = { sub: 'subject-' + randomUUID(), email: 'wrong@example.test' }
      await ui.google.click()
      await ui.page.locator('.van-dialog__confirm').click()
      await ui.page
        .locator('.van-toast:visible')
        .filter({ hasText: '請重新使用 Google 確認身分' })
        .waitFor()
      assert.equal(await ui.account.isVisible(), true)
      await ui.check()
      await ui.context.close()
      console.log(
        'PASS code step, recovery instructions on disabled account confirmation and wrong-account guard',
      )

      let cases = 0
      for (const theme of themes) {
        for (const [lang, locale] of Object.entries({
          'zh-TW': 'zh_TW',
          'en-AU': 'en',
          ja: 'ja',
          ko: 'ko',
        })) {
          const messages = JSON.parse(readFileSync('src/locales/' + lang + '.json', 'utf8'))
          ui = await livePage(browser, server, { width: 320, height: 720, lang, theme })
          await ui.openAuth()
          assert.equal(await ui.page.locator('html').getAttribute('data-theme'), theme)
          assert.equal(await ui.google.getAttribute('data-locale'), locale)
          assert.equal(
            (await ui.panel.locator('.auth-sheet__divider').innerText()).trim(),
            messages.auth.or,
          )
          await switchPanel(ui.panel)
          ui.state.claims = claims
          await ui.google.click()
          const conflict = ui.panel.locator('[role=alert]')
          await conflict.getByText(messages.auth.usePassword).waitFor()
          assert.ok((await conflict.innerText()).includes(messages.errors.googleLoginRequired))
          assert.equal(ui.requests.length, 1)
          assert.equal(
            await ui.panel.locator('.auth-sheet__header h2').innerText(),
            messages.auth.titleLogin,
          )
          await ui.check()
          if (theme === 'rpg' && lang === 'ja') await ui.shot('auth-rpg-ja')
          await ui.context.close()
          cases++
        }
      }
      console.log('PASS', cases, 'theme/language auth checks at 320px')
    } catch (error) {
      if (ui && !ui.page.isClosed()) {
        console.log(
          'Recent responses',
          ui.calls
            .slice(-6)
            .map((c) => c.status + ' ' + c.path)
            .join(' '),
          'errors',
          ui.errors,
        )
        await ui.shot('auth-ux-debug')
      }
      throw error
    } finally {
      await browser.close()
    }
  },
  { web: true },
)
