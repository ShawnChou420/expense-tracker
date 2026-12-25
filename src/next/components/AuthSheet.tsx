import { useEffect, useRef, useState, type FormEvent } from 'react'
import { passwordChecks, passwordPolicyError } from '../../domain/password.js'
import { localizeMessage } from '../../i18n/messages.js'
import {
  getAuthConfig,
  isApiAvailable,
  requestEmailCode,
  signIn,
  signInWithGoogle,
  webGoogleClientId,
} from '../../services/authSession.js'
import { useI18n } from '../i18n'
import { closeSheet, openSheet } from '../router'
import { boot } from '../session'
import { showToast } from '../toast'
import { Glyph } from './Glyph'
import { GoogleButton } from './GoogleButton'
import { Sheet } from './Sheet'

type Mode = 'login' | 'register' | 'forgot'
type Config = { emailVerification: boolean; passwordReset: boolean; googleClientId: string }
type Failure = { message: string; action?: { label: string; run: () => void } }
type ApiError = { message?: string; code?: string }

const TITLES = {
  login: 'auth.titleLogin',
  register: 'auth.titleRegister',
  forgot: 'auth.titleForgot',
}
const MIN_PASSWORD = 8

async function fetchConfig(): Promise<Config | null> {
  const config = await getAuthConfig()
  if (!config) return null
  const emailVerification = Boolean(config.emailVerification)
  return {
    emailVerification,
    passwordReset: config.passwordResetAvailable ?? emailVerification,
    googleClientId: webGoogleClientId(config),
  }
}

/** 登入／註冊／忘記密碼。規則與 Vue 版 AuthPanel.vue 相同。 */
export function AuthSheet({ initialMode }: { initialMode: 'login' | 'register' }) {
  const { t, w } = useI18n()
  const [mode, setMode] = useState<Mode>(initialMode)
  const [step, setStep] = useState<'form' | 'code'>('form')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  // null：還沒從後端確認；註冊前會再試一次，不猜「不需要驗證碼」
  const [config, setConfig] = useState<Config | null>(null)
  const [resendIn, setResendIn] = useState(0)
  const emailField = useRef<HTMLInputElement>(null)
  const passwordField = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let active = true
    void fetchConfig().then((loaded) => {
      if (active && loaded) setConfig(loaded)
    })
    return () => {
      active = false
    }
  }, [])
  useEffect(() => {
    if (resendIn <= 0) return
    const timer = setTimeout(() => setResendIn(resendIn - 1), 1000)
    return () => clearTimeout(timer)
  }, [resendIn])

  const address = email.trim()
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)
  const codeNeeded = (loaded: Config | null) =>
    mode === 'forgot' || (mode === 'register' && Boolean(loaded?.emailVerification))
  const needsCode = codeNeeded(config)

  function fail(message: string, action?: Failure['action']) {
    // domain／後端的繁中訊息轉成目前語系；不認得的原樣顯示
    setFailure({ message: localizeMessage(message) as string, action })
  }
  function switchMode(next: Mode) {
    setMode(next)
    setStep('form')
    setCode('')
    setFailure(null)
    if (next === 'forgot') setPassword('')
  }
  const toLogin = { label: t('auth.switchToLogin'), run: () => switchMode('login') }

  async function finish(message?: string) {
    await closeSheet({ force: true })
    if (message) showToast(message)
    void boot()
  }

  async function googleLogin(credential: string) {
    if (busy) return
    setBusy(true)
    setFailure(null)
    try {
      const result = await signInWithGoogle(credential)
      await finish(t(result.newAccount ? 'auth.registerDone' : 'auth.googleSignedIn'))
    } catch (error) {
      const { code: reason, message } = error as ApiError
      if (reason === 'ACCOUNT_EXISTS_LOGIN_REQUIRED') {
        switchMode('login')
        fail(message || t('errors.operationFailed'), {
          label: t('auth.usePassword'),
          run: () => {
            setFailure(null)
            ;(emailValid ? passwordField : emailField).current?.focus()
          },
        })
      } else fail(message || t('errors.operationFailed'))
    } finally {
      setBusy(false)
    }
  }

  async function sendCode() {
    if (!emailValid) return fail('請輸入有效的 Email')
    const policy = mode === 'register' ? passwordPolicyError(password) : ''
    if (policy) return fail(policy)
    setBusy(true)
    setFailure(null)
    try {
      const result = await requestEmailCode(
        address,
        mode === 'register' ? 'REGISTER' : 'RESET_PASSWORD',
      )
      setStep('code')
      setCode('')
      setResendIn(result?.resendAfterSeconds ?? 60)
    } catch (error) {
      const message = (error as ApiError).message || t('errors.sendFailed')
      fail(message, message.includes('已經註冊過') ? toLogin : undefined)
    } finally {
      setBusy(false)
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setFailure(null)
    let loaded = config
    if (mode === 'register' && !loaded) {
      setBusy(true)
      loaded = await fetchConfig()
      setBusy(false)
      if (!loaded) return fail('伺服器啟動中或暫時無法連線，請稍候再按一次')
      setConfig(loaded)
    }
    const withCode = codeNeeded(loaded)
    if (withCode && step === 'form') return sendCode()
    if (!emailValid) return fail('請輸入有效的 Email')
    // 登入不套用密碼規則，規則變更前的舊帳號才能登入
    const policy = mode === 'login' ? '' : passwordPolicyError(password)
    if (policy) return fail(policy)
    if (withCode && !/^\d{6}$/.test(code)) return fail('請輸入信中的 6 位數驗證碼')
    setBusy(true)
    try {
      await signIn(
        mode === 'forgot' ? 'reset-password' : mode,
        address,
        password,
        withCode ? code : undefined,
      )
      await finish(
        mode === 'forgot'
          ? t('auth.resetDone')
          : mode === 'register'
            ? t('auth.registerDone')
            : undefined,
      )
    } catch (error) {
      const { code: reason, message = t('errors.operationFailed') } = error as ApiError
      if (mode === 'login' && message.includes('不正確')) {
        fail(
          'Email 或密碼不正確。',
          config?.passwordReset
            ? { label: t('auth.resetViaEmail'), run: () => switchMode('forgot') }
            : undefined,
        )
      } else if (message.includes('已經註冊過')) fail(message, toLogin)
      else if (reason === 'TIMEOUT' && mode === 'register') {
        // 逾時不代表失敗：帳號可能已經建立，先請使用者登入，避免重複註冊
        fail('伺服器回應逾時，帳號可能已經建立。請先試著登入；登入失敗再重新註冊。', toLogin)
      } else fail(message)
    } finally {
      setBusy(false)
    }
  }

  const passwordInput = (label: string) => (
    <>
      <label>
        {label}
        <span className="next-password">
          <input
            ref={passwordField}
            type={visible ? 'text' : 'password'}
            name="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            placeholder={
              mode === 'login' ? '' : t('auth.passwordPlaceholder', { min: MIN_PASSWORD })
            }
            value={password}
            disabled={busy}
            onChange={(event) => setPassword(event.target.value)}
          />
          <button
            type="button"
            className="et-square"
            aria-label={w(visible ? 'hidePassword' : 'showPassword')}
            aria-pressed={visible}
            onClick={() => setVisible(!visible)}
          >
            <Glyph name={visible ? 'eye' : 'hidden'} size={20} />
          </button>
        </span>
      </label>
      {mode !== 'login' && password && (
        <ul className="next-rules" aria-label={t('auth.passwordRules')}>
          {passwordChecks(password).map((check) => (
            <li key={check.key} data-ok={check.ok}>
              {check.ok ? <Glyph name="check" size={14} /> : <i />}
              {t(`passwordRules.${check.key}`)}
            </li>
          ))}
        </ul>
      )}
    </>
  )
  const legalLink = (
    <button
      type="button"
      className="et-link next-inline-link"
      disabled={busy}
      onClick={() => openSheet('privacy')}
    >
      {t('more.privacy')}
    </button>
  )
  const intro =
    mode === 'login'
      ? config?.googleClientId
        ? null
        : t('auth.loginIntro')
      : mode === 'forgot'
        ? t('auth.forgotIntro')
        : t(config?.emailVerification ? 'auth.registerIntroCode' : 'auth.registerIntro')
  const submitLabel =
    mode === 'login'
      ? t('account.login')
      : needsCode && step === 'form'
        ? t('auth.sendCode')
        : t(mode === 'register' ? 'auth.completeRegister' : 'auth.resetAndLogin')

  return (
    <Sheet
      name="auth"
      title={t(TITLES[mode])}
      busy={busy}
      backLabel={t('auth.backToLogin')}
      onBack={
        mode === 'login'
          ? undefined
          : () => {
              if (step === 'code') {
                setStep('form')
                setFailure(null)
              } else switchMode('login')
            }
      }
    >
      <form className="et-stack next-auth" noValidate onSubmit={(event) => void submit(event)}>
        {step === 'form' && intro && <p className="et-note">{intro}</p>}
        {!isApiAvailable && <p className="et-error">{t('auth.apiMissing')}</p>}

        {step === 'form' ? (
          <>
            {config?.googleClientId && mode !== 'forgot' && (
              <>
                <p className="et-note">
                  {t('auth.googleNotice')} {legalLink}
                </p>
                <GoogleButton
                  key={mode}
                  clientId={config.googleClientId}
                  disabled={busy}
                  onCredential={(credential) => void googleLogin(credential)}
                />
                <div className="next-divider">{t('auth.or')}</div>
              </>
            )}
            <label>
              Email
              <input
                ref={emailField}
                type="email"
                name="email"
                inputMode="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                disabled={busy}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            {mode !== 'forgot' && passwordInput(t('account.password'))}
          </>
        ) : (
          <>
            <p className="next-sent" role="status">
              {t('auth.codeSentTo')} <strong>{address}</strong>
              <small>{t('auth.codeValidity')}</small>
            </p>
            <label>
              {t('auth.sixDigitCode')}
              <input
                className="next-code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="••••••"
                value={code}
                disabled={busy}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              />
            </label>
            {mode === 'forgot' && passwordInput(t('account.newPassword'))}
            <button
              type="button"
              className="et-link"
              disabled={resendIn > 0 || busy}
              onClick={() => void sendCode()}
            >
              {resendIn > 0 ? t('auth.resendIn', { seconds: resendIn }) : t('auth.resendCode')}
            </button>
          </>
        )}

        {failure && (
          <div className="next-failure" role="alert">
            {failure.message}
            {failure.action && (
              <button
                type="button"
                className="et-link"
                disabled={busy}
                onClick={failure.action.run}
              >
                {failure.action.label}
              </button>
            )}
          </div>
        )}

        {mode === 'register' && (
          <p className="et-note">
            {t('auth.agreePrefix')} {legalLink}
          </p>
        )}
        <button type="submit" className="et-primary" disabled={!isApiAvailable || busy}>
          {busy ? w('loading') : submitLabel}
        </button>
        <div className="next-links">
          {mode === 'login' ? (
            <>
              <button
                type="button"
                className="et-link"
                disabled={busy}
                onClick={() => switchMode('register')}
              >
                {t('auth.noAccount')}
              </button>
              {config?.passwordReset && (
                <button
                  type="button"
                  className="et-link"
                  disabled={busy}
                  onClick={() => switchMode('forgot')}
                >
                  {t('account.forgotPassword')}
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              className="et-link"
              disabled={busy}
              onClick={() => switchMode('login')}
            >
              {t('auth.haveAccount')}
            </button>
          )}
        </div>
      </form>
    </Sheet>
  )
}
