import { bind, component, cx, each, onBeforeUnmount, prevent } from '../lib/component.js'
import { computed, nextTick, ref, watch } from '../lib/state.js'
import { Button, Field, Icon, Popup, showToast } from '../ui/index.js'
import { localizeMessage } from '../i18n/messages.js'
import {
  getAuthConfig,
  isApiAvailable,
  requestEmailCode,
  signIn,
  signInWithGoogle,
  webGoogleClientId,
} from '../services/authSession.js'
import { GoogleSignInButton } from './GoogleSignInButton.jsx'
import { passwordChecks, passwordPolicyError } from '../domain/password.js'
import { t } from '../i18n/index.js'
import './AuthPanel.scoped.css'

export const AuthPanel = component(
  (props, { emit }) => {
    // 登入／註冊／忘記密碼。後端有設定寄信服務時，註冊與重設密碼都需要 Email 驗證碼。

    const MIN_PASSWORD = 8
    const mode = ref('login') // login | register | forgot
    const step = ref('form') // form | code
    const email = ref('')
    const password = ref('')
    const code = ref('')
    const showPassword = ref(false)
    const busy = ref(false)
    const error = ref('')
    const errorAction = ref(null) // { label, run }
    const emailField = ref(null)
    const passwordField = ref(null)
    const googleClientId = ref('')
    const guideToGoogle = ref(false)
    const emailVerification = ref(false)
    const passwordReset = ref(false)
    // 是否已從後端確認過 Email 驗證設定；連不上時為 false，註冊前會再試一次
    const configLoaded = ref(false)
    const resendIn = ref(0)
    let timer = null

    watch(
      () => props.show,
      async (show) => {
        if (!show) {
          email.value = ''
          code.value = ''
          password.value = ''
          showPassword.value = false
          step.value = 'form'
          configLoaded.value = false
          googleClientId.value = ''
          guideToGoogle.value = false
          return
        }
        error.value = ''
        if (['login', 'register'].includes(props.initialMode) && step.value === 'form')
          switchMode(props.initialMode)
        await loadConfig()
      },
      { immediate: true },
    )
    onBeforeUnmount(() => clearInterval(timer))

    async function loadConfig() {
      const config = await getAuthConfig()
      if (config && props.show) {
        googleClientId.value = webGoogleClientId(config)
        emailVerification.value = Boolean(config.emailVerification)
        passwordReset.value = config.passwordResetAvailable ?? emailVerification.value
        configLoaded.value = true
      }
      return configLoaded.value
    }

    const titles = {
      login: 'auth.titleLogin',
      register: 'auth.titleRegister',
      forgot: 'auth.titleForgot',
    }
    const title = computed(() => t(titles[mode.value]))
    const needsCode = computed(
      () => mode.value === 'forgot' || (mode.value === 'register' && emailVerification.value),
    )
    const trimmedEmail = computed(() => email.value.trim())
    const emailValid = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail.value))
    // 註冊與重設密碼時逐項顯示密碼規則；登入不套用，舊帳號才能繼續登入
    const checks = computed(() => passwordChecks(password.value))
    const showChecks = computed(() => mode.value !== 'login' && Boolean(password.value))

    function switchMode(next) {
      guideToGoogle.value = false
      mode.value = next
      step.value = 'form'
      code.value = ''
      error.value = ''
      errorAction.value = null
      if (next === 'forgot') password.value = ''
    }

    function startCountdown(seconds) {
      clearInterval(timer)
      resendIn.value = seconds
      timer = setInterval(() => {
        resendIn.value -= 1
        if (resendIn.value <= 0) clearInterval(timer)
      }, 1000)
    }

    function fail(message, action = null) {
      // domain／後端的繁中訊息轉成目前語系；不認得的原樣顯示
      error.value = localizeMessage(message)
      errorAction.value = action
    }

    async function googleLogin(credential) {
      if (
        !props.show ||
        busy.value ||
        !googleClientId.value ||
        step.value !== 'form' ||
        mode.value === 'forgot'
      )
        return
      busy.value = true
      error.value = ''
      errorAction.value = null
      try {
        const result = await signInWithGoogle(credential)
        showToast(t(result.newAccount ? 'auth.registerDone' : 'auth.googleSignedIn'))
        emit('update:show', false)
        emit('signed-in', { kind: result.newAccount ? 'register' : 'login' })
      } catch (err) {
        if (err.code === 'ACCOUNT_EXISTS_LOGIN_REQUIRED') {
          switchMode('login')
          guideToGoogle.value = true
          fail(err.message, {
            label: t('auth.usePassword'),
            run() {
              errorAction.value = null
              nextTick(() => (emailValid.value ? passwordField : emailField).value?.focus())
            },
          })
        } else {
          fail(err.message || t('errors.operationFailed'))
        }
      } finally {
        busy.value = false
      }
    }

    async function sendCode() {
      if (!emailValid.value) return fail('請輸入有效的 Email')
      if (mode.value === 'register' && passwordPolicyError(password.value)) {
        return fail(passwordPolicyError(password.value))
      }
      busy.value = true
      error.value = ''
      try {
        const result = await requestEmailCode(
          trimmedEmail.value,
          mode.value === 'register' ? 'REGISTER' : 'RESET_PASSWORD',
        )
        step.value = 'code'
        code.value = ''
        startCountdown(result?.resendAfterSeconds ?? 60)
        showToast(t('auth.codeSent'))
      } catch (err) {
        const message = err.message || t('errors.sendFailed')
        fail(
          message,
          message.includes('已經註冊過')
            ? { label: t('auth.switchToLogin'), run: () => switchMode('login') }
            : null,
        )
      } finally {
        busy.value = false
      }
    }

    async function submit() {
      if (busy.value) return
      error.value = ''
      errorAction.value = null
      // 開啟面板時伺服器可能還在啟動：註冊前一定要確認是否需要驗證碼，不憑猜測送出
      if (mode.value === 'register' && !configLoaded.value) {
        busy.value = true
        const loaded = await loadConfig().finally(() => (busy.value = false))
        if (!loaded) return fail('伺服器啟動中或暫時無法連線，請稍候再按一次')
      }
      if (needsCode.value && step.value === 'form') return sendCode()
      if (!emailValid.value) return fail('請輸入有效的 Email')
      if (mode.value !== 'login' && passwordPolicyError(password.value)) {
        return fail(passwordPolicyError(password.value))
      }
      if (needsCode.value && !/^\d{6}$/.test(code.value.trim()))
        return fail('請輸入信中的 6 位數驗證碼')
      busy.value = true
      try {
        const apiMode = mode.value === 'forgot' ? 'reset-password' : mode.value
        // 父層據此判斷是新註冊或登入既有帳號（匯入同意與提示不同）
        const kind = mode.value === 'register' ? 'register' : 'login'
        await signIn(
          apiMode,
          trimmedEmail.value,
          password.value,
          needsCode.value ? code.value.trim() : undefined,
        )
        if (mode.value === 'forgot') showToast(t('auth.resetDone'))
        else if (mode.value === 'register') showToast(t('auth.registerDone'))
        password.value = ''
        code.value = ''
        step.value = 'form'
        mode.value = 'login'
        emit('update:show', false)
        emit('signed-in', { kind, linkGoogle: guideToGoogle.value })
      } catch (err) {
        const message = err.message || t('errors.operationFailed')
        if (mode.value === 'login' && message.includes('不正確')) {
          fail(
            'Email 或密碼不正確。',
            passwordReset.value
              ? { label: t('auth.resetViaEmail'), run: () => switchMode('forgot') }
              : null,
          )
        } else if (message.includes('已經註冊過')) {
          fail(message, { label: t('auth.switchToLogin'), run: () => switchMode('login') })
        } else if (err?.code === 'TIMEOUT' && mode.value === 'register') {
          // 逾時不代表失敗：帳號可能已經建立，先用登入確認，避免重複註冊
          fail('伺服器回應逾時，帳號可能已經建立。請先試著登入；登入失敗再重新註冊。', {
            label: t('auth.switchToLogin'),
            run: () => switchMode('login'),
          })
        } else {
          fail(message)
        }
      } finally {
        busy.value = false
      }
    }

    const primaryLabel = computed(() => {
      if (mode.value === 'login') return t('account.login')
      if (needsCode.value && step.value === 'form') return t('auth.sendCode')
      return mode.value === 'register' ? t('auth.completeRegister') : t('auth.resetAndLogin')
    })

    return () => (
      <Popup
        show={props.show}
        position="bottom"
        round
        safeAreaInsetBottom
        closeOnClickOverlay={!busy.value}
        closeOnPopstate={!busy.value}
        onUpdateShow={(event) => emit('update:show', event)}
      >
        <form noValidate onSubmit={prevent(submit)} className="auth-sheet">
          <div className="auth-sheet__header">
            {mode.value !== 'login' && (
              <button
                type="button"
                disabled={busy.value}
                aria-label={t('auth.backToLogin')}
                onClick={() =>
                  step.value === 'code' ? (step.value = 'form') : switchMode('login')
                }
                className="auth-sheet__back"
              >
                <Icon name="arrow-left" />
              </button>
            )}
            <h2>{title.value}</h2>
            <button
              type="button"
              disabled={busy.value}
              aria-label={t('common.close')}
              onClick={() => emit('update:show', false)}
            >
              <Icon name="cross" />
            </button>
          </div>
          {Boolean(props.guestNote) && (
            <p className="auth-sheet__guest-note">{t('signup.temporaryNote')}</p>
          )}
          {mode.value === 'login' && googleClientId.value ? (
            <p className="auth-sheet__consent">
              {t('auth.googleNotice')}{' '}
              <button
                type="button"
                disabled={busy.value}
                onClick={() => emit('open-privacy')}
                className="auth-sheet__link"
              >
                {t('more.privacy')}
              </button>
            </p>
          ) : mode.value === 'login' ? (
            <p>{t('auth.loginIntro')}</p>
          ) : mode.value === 'register' && step.value === 'form' ? (
            <p>{emailVerification.value ? t('auth.registerIntroCode') : t('auth.registerIntro')}</p>
          ) : mode.value === 'forgot' && step.value === 'form' ? (
            <p>{t('auth.forgotIntro')}</p>
          ) : null}
          {!isApiAvailable && <p className="auth-sheet__warning">{t('auth.apiMissing')}</p>}
          {step.value === 'form' ? (
            <>
              {Boolean(props.show && googleClientId.value && mode.value !== 'forgot') && (
                <>
                  <GoogleSignInButton
                    key={mode.value}
                    clientId={googleClientId.value}
                    disabled={busy.value}
                    onCredential={googleLogin}
                  />
                  <div className="auth-sheet__divider">{t('auth.or')}</div>
                </>
              )}
              <Field
                ref={bind(emailField)}
                modelValue={email.value}
                onUpdateModelValue={(value) => {
                  email.value = value
                }}
                label="Email"
                type="email"
                inputmode="email"
                autocomplete="email"
                placeholder="you@example.com"
                disabled={busy.value}
              />
              {mode.value !== 'forgot' && (
                <Field
                  ref={bind(passwordField)}
                  modelValue={password.value}
                  onUpdateModelValue={(value) => {
                    password.value = value
                  }}
                  label={t('account.password')}
                  type={showPassword.value ? 'text' : 'password'}
                  autocomplete={mode.value === 'login' ? 'current-password' : 'new-password'}
                  placeholder={
                    mode.value === 'login'
                      ? ''
                      : t('auth.passwordPlaceholder', { min: MIN_PASSWORD })
                  }
                  rightIcon={showPassword.value ? 'eye-o' : 'closed-eye'}
                  disabled={busy.value}
                  onClickRightIcon={() => {
                    showPassword.value = !showPassword.value
                  }}
                />
              )}
              {Boolean(showChecks.value) && (
                <ul aria-label={t('auth.passwordRules')} className="auth-sheet__rules">
                  {each(checks.value, (check) => (
                    <li key={check.key} className={cx({ 'is-ok': check.ok })}>
                      <Icon name={check.ok ? 'success' : 'circle'} />
                      {t(`passwordRules.${check.key}`)}
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <>
              <div className="auth-sheet__sent">
                <Icon name="envelop-o" aria-hidden="true" />
                <span>
                  {t('auth.codeSentTo')} <strong>{trimmedEmail.value}</strong>
                  <small>{t('auth.codeValidity')}</small>
                </span>
              </div>
              <label className="auth-sheet__code">
                <span>{t('auth.sixDigitCode')}</span>
                <input
                  value={code.value ?? ''}
                  onChange={(event) => {
                    code.value = event.target.value
                    code.value = code.value.replace(/\D/g, '').slice(0, 6)
                  }}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="••••••"
                  aria-label={t('auth.sixDigitCode')}
                />
              </label>
              {mode.value === 'forgot' && (
                <Field
                  modelValue={password.value}
                  onUpdateModelValue={(value) => {
                    password.value = value
                  }}
                  label={t('account.newPassword')}
                  type={showPassword.value ? 'text' : 'password'}
                  autocomplete="new-password"
                  placeholder={t('auth.passwordPlaceholder', { min: MIN_PASSWORD })}
                  rightIcon={showPassword.value ? 'eye-o' : 'closed-eye'}
                  onClickRightIcon={() => {
                    showPassword.value = !showPassword.value
                  }}
                />
              )}
              {Boolean(mode.value === 'forgot' && showChecks.value) && (
                <ul aria-label={t('auth.passwordRules')} className="auth-sheet__rules">
                  {each(checks.value, (check) => (
                    <li key={check.key} className={cx({ 'is-ok': check.ok })}>
                      <Icon name={check.ok ? 'success' : 'circle'} />
                      {t(`passwordRules.${check.key}`)}
                    </li>
                  ))}
                </ul>
              )}
              <button
                type="button"
                disabled={resendIn.value > 0 || busy.value}
                onClick={sendCode}
                className="auth-sheet__resend"
              >
                {resendIn.value > 0
                  ? t('auth.resendIn', { seconds: resendIn.value })
                  : t('auth.resendCode')}
              </button>
            </>
          )}
          {Boolean(error.value) && (
            <div role="alert" className="auth-sheet__error">
              <Icon name="warning-o" aria-hidden="true" />
              <span>
                {error.value}{' '}
                {Boolean(errorAction.value) && (
                  <button
                    disabled={busy.value}
                    type="button"
                    onClick={() => errorAction.value.run()}
                  >
                    {errorAction.value.label}
                  </button>
                )}
              </span>
            </div>
          )}
          {mode.value === 'register' && (
            <p className="auth-sheet__consent">
              {t('auth.agreePrefix')}{' '}
              <button
                type="button"
                disabled={busy.value}
                onClick={() => emit('open-privacy')}
                className="auth-sheet__link"
              >
                {t('more.privacy')}
              </button>
            </p>
          )}
          <Button
            block
            type="primary"
            nativeType="submit"
            disabled={!isApiAvailable || busy.value}
            loading={busy.value}
          >
            {primaryLabel.value}
          </Button>
          <div className="auth-sheet__links">
            {mode.value === 'login' ? (
              <>
                <button
                  type="button"
                  disabled={busy.value}
                  onClick={() => switchMode('register')}
                  className="auth-sheet__switch"
                >
                  {t('auth.noAccount')}
                </button>
                {Boolean(passwordReset.value) && (
                  <button
                    type="button"
                    disabled={busy.value}
                    onClick={() => switchMode('forgot')}
                    className="auth-sheet__link"
                  >
                    {t('account.forgotPassword')}
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                disabled={busy.value}
                onClick={() => switchMode('login')}
                className="auth-sheet__switch"
              >
                {t('auth.haveAccount')}
              </button>
            )}
          </div>
        </form>
      </Popup>
    )
  },
  { name: 'AuthPanel', props: { show: false, initialMode: 'login', guestNote: false } },
)
