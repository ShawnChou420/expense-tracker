<script setup>
// 登入／註冊／忘記密碼。後端有設定寄信服務時，註冊與重設密碼都需要 Email 驗證碼。
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { showToast } from 'vant'
import { useI18n } from 'vue-i18n'
import { localizeMessage } from '../i18n/messages.js'
import {
  getAuthConfig, isApiAvailable, requestEmailCode, signIn, signInWithGoogle, webGoogleClientId,
} from '../services/authSession.js'
import GoogleSignInButton from './GoogleSignInButton.vue'
import { passwordChecks, passwordPolicyError } from '../domain/password.js'

const props = defineProps({
  show: Boolean,
  // 從「建立帳號並保留資料」打開時是 register；使用者仍可切回登入
  initialMode: { type: String, default: 'login' },
  // 說明本機訪客資料與帳號匯入的關係
  guestNote: { type: Boolean, default: false },
})
const emit = defineEmits(['update:show', 'signed-in', 'open-privacy'])

const { t } = useI18n()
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
    if (['login', 'register'].includes(props.initialMode) && step.value === 'form') switchMode(props.initialMode)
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

const titles = { login: 'auth.titleLogin', register: 'auth.titleRegister', forgot: 'auth.titleForgot' }
const title = computed(() => t(titles[mode.value]))
const needsCode = computed(() => mode.value === 'forgot' || (mode.value === 'register' && emailVerification.value))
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
  if (!props.show || busy.value || !googleClientId.value || step.value !== 'form' || mode.value === 'forgot') return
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
    const result = await requestEmailCode(trimmedEmail.value, mode.value === 'register' ? 'REGISTER' : 'RESET_PASSWORD')
    step.value = 'code'
    code.value = ''
    startCountdown(result?.resendAfterSeconds ?? 60)
    showToast(t('auth.codeSent'))
  } catch (err) {
    const message = err.message || t('errors.sendFailed')
    fail(message, message.includes('已經註冊過') ? { label: t('auth.switchToLogin'), run: () => switchMode('login') } : null)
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
  if (needsCode.value && !/^\d{6}$/.test(code.value.trim())) return fail('請輸入信中的 6 位數驗證碼')
  busy.value = true
  try {
    const apiMode = mode.value === 'forgot' ? 'reset-password' : mode.value
    // 父層據此判斷是新註冊或登入既有帳號（匯入同意與提示不同）
    const kind = mode.value === 'register' ? 'register' : 'login'
    await signIn(apiMode, trimmedEmail.value, password.value, needsCode.value ? code.value.trim() : undefined)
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
        passwordReset.value ? { label: t('auth.resetViaEmail'), run: () => switchMode('forgot') } : null,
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
</script>

<template>
  <van-popup
    :show="show"
    position="bottom"
    round
    safe-area-inset-bottom
    :close-on-click-overlay="!busy"
    :close-on-popstate="!busy"
    @update:show="emit('update:show', $event)"
  >
    <form class="auth-sheet" novalidate @submit.prevent="submit">
      <div class="auth-sheet__header">
        <button
          v-if="mode !== 'login'"
          type="button"
          class="auth-sheet__back"
          :disabled="busy"
          :aria-label="t('auth.backToLogin')"
          @click="step === 'code' ? (step = 'form') : switchMode('login')"
        >
          <van-icon name="arrow-left" />
        </button>
        <h2>{{ title }}</h2>
        <button type="button" :disabled="busy" :aria-label="t('common.close')" @click="emit('update:show', false)">
          <van-icon name="cross" />
        </button>
      </div>

      <p v-if="guestNote" class="auth-sheet__guest-note">{{ t('signup.temporaryNote') }}</p>
      <p v-if="mode === 'login' && googleClientId" class="auth-sheet__consent">
        {{ t('auth.googleNotice') }}
        <button type="button" class="auth-sheet__link" :disabled="busy" @click="emit('open-privacy')">{{ t('more.privacy') }}</button>
      </p>
      <p v-else-if="mode === 'login'">{{ t('auth.loginIntro') }}</p>
      <p v-else-if="mode === 'register' && step === 'form'">
        {{ emailVerification ? t('auth.registerIntroCode') : t('auth.registerIntro') }}
      </p>
      <p v-else-if="mode === 'forgot' && step === 'form'">{{ t('auth.forgotIntro') }}</p>
      <p v-if="!isApiAvailable" class="auth-sheet__warning">{{ t('auth.apiMissing') }}</p>

      <template v-if="step === 'form'">
        <template v-if="show && googleClientId && mode !== 'forgot'">
          <GoogleSignInButton
            :key="mode"
            :client-id="googleClientId"
            :disabled="busy"
            @credential="googleLogin"
          />
          <div class="auth-sheet__divider">{{ t('auth.or') }}</div>
        </template>
        <van-field
          ref="emailField"
          v-model="email"
          label="Email"
          type="email"
          inputmode="email"
          autocomplete="email"
          placeholder="you@example.com"
          :disabled="busy"
        />
        <van-field
          v-if="mode !== 'forgot'"
          ref="passwordField"
          v-model="password"
          :label="t('account.password')"
          :type="showPassword ? 'text' : 'password'"
          :autocomplete="mode === 'login' ? 'current-password' : 'new-password'"
          :placeholder="mode === 'login' ? '' : t('auth.passwordPlaceholder', { min: MIN_PASSWORD })"
          :right-icon="showPassword ? 'eye-o' : 'closed-eye'"
          :disabled="busy"
          @click-right-icon="showPassword = !showPassword"
        />
        <ul v-if="showChecks" class="auth-sheet__rules" :aria-label="t('auth.passwordRules')">
          <li v-for="check in checks" :key="check.key" :class="{ 'is-ok': check.ok }">
            <van-icon :name="check.ok ? 'success' : 'circle'" />{{ t(`passwordRules.${check.key}`) }}
          </li>
        </ul>
      </template>

      <template v-else>
        <div class="auth-sheet__sent">
          <van-icon name="envelop-o" aria-hidden="true" />
          <span>
            {{ t('auth.codeSentTo') }} <strong>{{ trimmedEmail }}</strong>
            <small>{{ t('auth.codeValidity') }}</small>
          </span>
        </div>
        <label class="auth-sheet__code">
          <span>{{ t('auth.sixDigitCode') }}</span>
          <input
            v-model="code"
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="6"
            placeholder="••••••"
            :aria-label="t('auth.sixDigitCode')"
            @input="code = code.replace(/\D/g, '').slice(0, 6)"
          />
        </label>
        <van-field
          v-if="mode === 'forgot'"
          v-model="password"
          :label="t('account.newPassword')"
          :type="showPassword ? 'text' : 'password'"
          autocomplete="new-password"
          :placeholder="t('auth.passwordPlaceholder', { min: MIN_PASSWORD })"
          :right-icon="showPassword ? 'eye-o' : 'closed-eye'"
          @click-right-icon="showPassword = !showPassword"
        />
        <ul v-if="mode === 'forgot' && showChecks" class="auth-sheet__rules" :aria-label="t('auth.passwordRules')">
          <li v-for="check in checks" :key="check.key" :class="{ 'is-ok': check.ok }">
            <van-icon :name="check.ok ? 'success' : 'circle'" />{{ t(`passwordRules.${check.key}`) }}
          </li>
        </ul>
        <button type="button" class="auth-sheet__resend" :disabled="resendIn > 0 || busy" @click="sendCode">
          {{ resendIn > 0 ? t('auth.resendIn', { seconds: resendIn }) : t('auth.resendCode') }}
        </button>
      </template>

      <div v-if="error" class="auth-sheet__error" role="alert">
        <van-icon name="warning-o" aria-hidden="true" />
        <span>
          {{ error }}
          <button v-if="errorAction" :disabled="busy" type="button" @click="errorAction.run()">{{ errorAction.label }}</button>
        </span>
      </div>

      <p v-if="mode === 'register'" class="auth-sheet__consent">
        {{ t('auth.agreePrefix') }}
        <button type="button" class="auth-sheet__link" :disabled="busy" @click="emit('open-privacy')">{{ t('more.privacy') }}</button>
      </p>
      <van-button block type="primary" native-type="submit" :disabled="!isApiAvailable || busy" :loading="busy">
        {{ primaryLabel }}
      </van-button>

      <div class="auth-sheet__links">
        <template v-if="mode === 'login'">
          <button type="button" class="auth-sheet__switch" :disabled="busy" @click="switchMode('register')">{{ t('auth.noAccount') }}</button>
          <button v-if="passwordReset" type="button" class="auth-sheet__link" :disabled="busy" @click="switchMode('forgot')">{{ t('account.forgotPassword') }}</button>
        </template>
        <button v-else type="button" class="auth-sheet__switch" :disabled="busy" @click="switchMode('login')">{{ t('auth.haveAccount') }}</button>
      </div>
    </form>
  </van-popup>
</template>

<style scoped>
.auth-sheet {
  display: grid;
  gap: 12px;
  grid-template-columns: minmax(0, 1fr);
  max-height: min(90dvh, 740px);
  overflow-y: auto;
  padding: 20px var(--page-horizontal-padding, 18px) calc(24px + env(safe-area-inset-bottom));
  background: var(--et-surface);
}
.auth-sheet__header {
  display: flex;
  align-items: center;
  gap: 4px;
}
.auth-sheet__header h2 {
  font-family: var(--et-title);
  flex: 1;
  margin: 0;
  color: var(--et-text);
  font-size: 20px;
}
.auth-sheet__header button {
  width: 44px;
  height: 44px;
  border: 0;
  background: transparent;
  color: var(--et-muted);
  font-size: 18px;
}
.auth-sheet__header .auth-sheet__back {
  margin-left: -10px;
  color: var(--et-text);
}
.auth-sheet p,
.auth-sheet small {
  margin: 0;
  color: var(--et-muted);
  font-size: 13px;
  line-height: 1.5;
}
.auth-sheet .auth-sheet__warning {
  color: var(--et-accent);
}
.auth-sheet :deep(.van-button) {
  min-height: 44px;
  border-radius: var(--et-button);
}
.auth-sheet__divider {
  display: flex;
  align-items: center;
  gap: 12px;
  color: var(--et-muted);
  font-size: 13px;
}
.auth-sheet__divider::before,
.auth-sheet__divider::after {
  flex: 1;
  height: 1px;
  background: var(--color-border, #d6dee8);
  content: '';
}
.auth-sheet__sent {
  display: flex;
  gap: 10px;
  padding: 12px 14px;
  border-radius: var(--et-button);
  background: var(--et-soft);
  color: var(--et-text);
  font-size: 14px;
  line-height: 1.5;
}
.auth-sheet__sent .van-icon {
  flex: none;
  margin-top: 2px;
  color: var(--et-primary);
  font-size: 20px;
}
.auth-sheet__sent strong {
  overflow-wrap: anywhere;
}
.auth-sheet__sent small {
  display: block;
}
.auth-sheet__code {
  display: grid;
  gap: 6px;
  color: var(--et-text);
  font-size: 14px;
  font-weight: 700;
}
.auth-sheet__code input {
  width: 100%;
  min-height: 56px;
  box-sizing: border-box;
  border: 1.5px solid var(--et-line);
  background: var(--et-surface);
  border-radius: var(--et-button);
  color: var(--et-text);
  font: inherit;
  font-size: 28px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.4em;
  text-align: center;
}
.auth-sheet__code input:focus {
  border-color: var(--et-primary);
  outline: none;
}
.auth-sheet__resend {
  justify-self: start;
  min-height: 44px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--et-primary);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
}
.auth-sheet__resend:disabled {
  color: var(--et-muted);
}
.auth-sheet__error {
  display: flex;
  gap: 8px;
  padding: 10px 12px;
  border-radius: var(--et-button);
  background: color-mix(in srgb, var(--et-danger) 8%, var(--et-surface));
  color: var(--et-danger);
  font-size: 13px;
  line-height: 1.5;
}
.auth-sheet__error .van-icon {
  flex: none;
  margin-top: 2px;
}
.auth-sheet__error button {
  display: block;
  min-height: 44px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--et-primary);
  font: inherit;
  font-weight: 700;
  text-decoration: underline;
}
.auth-sheet__links {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}
.auth-sheet__consent {
  margin: 0;
  color: var(--et-muted);
  font-size: 13px;
}
.auth-sheet__consent .auth-sheet__link {
  min-height: 44px;
  padding: 0 2px;
  font-size: 13px;
}
.auth-sheet__switch,
.auth-sheet__link {
  min-height: 44px;
  border: 0;
  background: transparent;
  color: var(--et-primary);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
}
.auth-sheet__link {
  color: var(--et-muted);
}
.auth-sheet__rules {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--et-muted);
  font-size: 13px;
}
.auth-sheet__rules li {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.auth-sheet__rules li.is-ok {
  color: var(--et-positive);
}
</style>
