<script setup>
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { showConfirmDialog, showToast } from 'vant'
import { useI18n } from 'vue-i18n'
import { localizeMessage } from '../i18n/messages.js'
import { Capacitor } from '@capacitor/core'
import { authToken, getAuthConfig, linkGoogle, webGoogleClientId } from '../services/authSession.js'
import GoogleSignInButton from './GoogleSignInButton.vue'
import LanguageSwitcher from './LanguageSwitcher.vue'
import QuickEntrySetup from './QuickEntrySetup.vue'
import { accountRepository } from '../repositories/accountRepository.js'
import { passwordChecks } from '../domain/password.js'
import {
  NICKNAME_MAX_LENGTH,
  deleteAccountError,
  formatRegisteredDate,
  nicknameError,
  normalizeNickname,
  passwordChangeError,
} from '../domain/account.js'

const props = defineProps({ show: Boolean, focusGoogle: Boolean })
const { t } = useI18n()
const emit = defineEmits([
  'update:show',
  'sign-out',
  'profile-updated',
  'account-deleted',
  'open-privacy',
])

const account = ref(null)
const loading = ref(false)
const loadError = ref('')
const nickname = ref('')
const savingNickname = ref(false)
const passwordForm = reactive({ currentPassword: '', newPassword: '', confirmPassword: '' })
const changingPassword = ref(false)
const deletePassword = ref('')
const deleting = ref(false)
const native = Capacitor.isNativePlatform()
const hasPassword = computed(() => account.value?.hasPassword !== false)
const googleClientId = ref('')
const googleBlock = ref(null)
const googleError = ref('')
const checkingGoogle = ref(false)
const linking = ref(false)
const confirmingDelete = ref(false)
const busy = computed(
  () => linking.value || deleting.value || changingPassword.value || savingNickname.value,
)

async function loadGoogle() {
  const owner = authToken.value
  checkingGoogle.value = true
  const config = await getAuthConfig()
  if (!props.show || owner !== authToken.value) return
  googleClientId.value = webGoogleClientId(config)
  checkingGoogle.value = false
  if (!config && !native) googleError.value = t('auth.googleUnavailable')
  else googleError.value = ''
}
const checks = computed(() => passwordChecks(passwordForm.newPassword))
const nicknameChanged = computed(
  () => normalizeNickname(nickname.value) !== (account.value?.nickname || ''),
)

function resetPasswordForm() {
  passwordForm.currentPassword = ''
  passwordForm.newPassword = ''
  passwordForm.confirmPassword = ''
  deletePassword.value = ''
}

async function load() {
  const owner = authToken.value
  loading.value = true
  loadError.value = ''
  void loadGoogle()
  try {
    const data = await accountRepository.get()
    if (!props.show || authToken.value !== owner) return
    account.value = data
    nickname.value = data.nickname || ''
    if (props.focusGoogle) {
      await nextTick()
      googleBlock.value?.focus({ preventScroll: true })
      googleBlock.value?.scrollIntoView({ block: 'center' })
    }
  } catch (error) {
    loadError.value = localizeMessage(error.message)
  } finally {
    loading.value = false
  }
}

// 每次開啟重新讀取；關閉時清掉密碼欄位，避免殘留在記憶體畫面上
watch(
  () => props.show,
  (open) => {
    if (open) load()
    else {
      resetPasswordForm()
      account.value = null
      googleClientId.value = ''
      confirmingDelete.value = false
    }
  },
  { immediate: true },
)

async function saveNickname() {
  const error = nicknameError(nickname.value)
  if (error) return showToast(localizeMessage(error))
  savingNickname.value = true
  try {
    account.value = await accountRepository.saveNickname(nickname.value)
    nickname.value = account.value.nickname || ''
    emit('profile-updated', account.value)
    showToast(t('account.nicknameUpdated'))
  } catch (error) {
    showToast(localizeMessage(error.message))
  } finally {
    savingNickname.value = false
  }
}

async function changePassword() {
  const error = passwordChangeError(passwordForm)
  if (error) return showToast(localizeMessage(error))
  changingPassword.value = true
  try {
    await accountRepository.changePassword(passwordForm.currentPassword, passwordForm.newPassword)
    resetPasswordForm()
    showToast(t('account.passwordUpdated'))
  } catch (error) {
    showToast(localizeMessage(error.message))
  } finally {
    changingPassword.value = false
  }
}

async function bindGoogle(credential) {
  if (busy.value || !props.show || !hasPassword.value || account.value?.googleLinked) return
  const owner = authToken.value
  linking.value = true
  googleError.value = ''
  try {
    let linked
    try {
      linked = await linkGoogle(credential)
    } catch (failure) {
      if (failure.code !== 'GOOGLE_EMAIL_CONFIRMATION_REQUIRED') throw failure
      if (!props.show || authToken.value !== owner) return
      const confirmed = await showConfirmDialog({
        title: t('account.differentEmail'),
        message: t('account.confirmDifferentEmail', {
          google: failure.googleEmail,
          email: account.value.email,
        }),
        confirmButtonText: t('account.confirmLink'),
        cancelButtonText: t('common.cancel'),
      }).then(
        () => true,
        () => false,
      )
      if (!confirmed || !props.show || authToken.value !== owner) return
      linked = await linkGoogle(credential, true)
    }
    if (linked && props.show && authToken.value === owner) {
      account.value.googleLinked = true
      showToast(t('account.googleLinked'))
    }
  } catch (error) {
    if (authToken.value === owner) googleError.value = localizeMessage(error.message)
  } finally {
    linking.value = false
  }
}

async function deleteAccount(googleIdToken = '') {
  if (busy.value || !props.show || (!hasPassword.value && !confirmingDelete.value)) return
  const owner = authToken.value
  const error = deleteAccountError(deletePassword.value, {
    hasPassword: hasPassword.value,
    googleIdToken,
  })
  if (error) return showToast(localizeMessage(error))
  deleting.value = true
  try {
    const confirmed = await showConfirmDialog({
      title: t('account.deleteConfirmTitle'),
      message: t('account.deleteConfirmMessage'),
      confirmButtonText: t('account.deleteForever'),
      cancelButtonText: t('common.cancel'),
      confirmButtonColor: 'var(--et-danger)',
    }).then(
      () => true,
      () => false,
    )
    if (!confirmed || !props.show || owner !== authToken.value) return
    await accountRepository.deleteAccount(
      hasPassword.value ? deletePassword.value : '',
      googleIdToken,
    )
    deletePassword.value = ''
    if (owner === authToken.value) emit('account-deleted')
  } catch (error) {
    if (owner === authToken.value) showToast(localizeMessage(error.message))
  } finally {
    confirmingDelete.value = false
    deleting.value = false
  }
}
</script>

<template>
  <van-popup
    :show="show"
    position="bottom"
    round
    safe-area-inset-bottom
    class="account-popup"
    :close-on-click-overlay="!busy"
    :close-on-popstate="!busy"
    @update:show="emit('update:show', $event)"
  >
    <div class="account-page">
      <div class="account-page__header">
        <h2>{{ t('account.profileTitle') }}</h2>
        <button
          type="button"
          :disabled="busy"
          :aria-label="t('common.close')"
          @click="emit('update:show', false)"
        >
          <van-icon name="cross" />
        </button>
      </div>

      <van-loading v-if="loading && !account" class="account-page__loading" size="24px">{{
        t('account.loadingProfile')
      }}</van-loading>
      <div v-else-if="loadError && !account" class="account-card-block">
        <p class="account-page__error">{{ loadError }}</p>
        <van-button block plain type="primary" @click="load">{{ t('common.retry') }}</van-button>
      </div>

      <template v-if="account">
        <section class="account-card-block" aria-labelledby="account-profile-title">
          <h3 id="account-profile-title">{{ t('account.basicInfo') }}</h3>
          <dl class="account-page__facts">
            <div>
              <dt>Email</dt>
              <dd :title="account.email">{{ account.email }}</dd>
            </div>
            <div>
              <dt>{{ t('account.registeredOn') }}</dt>
              <dd>{{ formatRegisteredDate(account.createdAt) }}</dd>
            </div>
          </dl>
          <form class="account-page__form" @submit.prevent="saveNickname">
            <van-field
              v-model="nickname"
              :label="t('account.displayName')"
              :placeholder="t('common.optional')"
              :maxlength="NICKNAME_MAX_LENGTH"
              autocomplete="nickname"
            />
            <van-button
              block
              plain
              type="primary"
              native-type="submit"
              :disabled="!nicknameChanged || busy"
              :loading="savingNickname"
              >{{ t('account.saveDisplayName') }}</van-button
            >
          </form>
        </section>

        <section
          v-if="account.googleLinked || googleClientId || focusGoogle || googleError"
          ref="googleBlock"
          class="account-card-block account-google"
          tabindex="-1"
          aria-labelledby="account-google-title"
        >
          <h3 id="account-google-title">
            {{ account.googleLinked ? t('account.googleLinked') : t('account.linkGoogle') }}
          </h3>
          <small v-if="!hasPassword">{{ t('account.googleOnly') }}</small>
          <template v-else-if="!account.googleLinked">
            <small>{{ t('account.googleLinkHint') }}</small>
            <van-loading v-if="checkingGoogle || linking" size="20px">{{
              t('common.loading')
            }}</van-loading>
            <GoogleSignInButton
              v-if="show && googleClientId"
              :client-id="googleClientId"
              :disabled="busy"
              @credential="bindGoogle"
            />
            <template v-else-if="!checkingGoogle">
              <small v-if="!googleError">{{ t('errors.googleDisabled') }}</small>
              <van-button plain block type="primary" @click="loadGoogle">{{
                t('common.retry')
              }}</van-button>
            </template>
            <p v-if="googleError" class="account-page__error" role="alert">{{ googleError }}</p>
          </template>
        </section>

        <section
          v-if="hasPassword"
          class="account-card-block"
          aria-labelledby="account-password-title"
        >
          <h3 id="account-password-title">{{ t('account.changePassword') }}</h3>
          <form class="account-page__form" @submit.prevent="changePassword">
            <!-- 讓瀏覽器密碼管理員對應到正確帳號 -->
            <input
              class="account-page__username"
              type="email"
              autocomplete="username"
              :value="account.email"
              readonly
              tabindex="-1"
              aria-hidden="true"
            />
            <van-field
              v-model="passwordForm.currentPassword"
              :label="t('account.currentPassword')"
              type="password"
              autocomplete="current-password"
              required
            />
            <van-field
              v-model="passwordForm.newPassword"
              :label="t('account.newPassword')"
              type="password"
              autocomplete="new-password"
              required
            />
            <van-field
              v-model="passwordForm.confirmPassword"
              :label="t('account.confirmNewPassword')"
              type="password"
              autocomplete="new-password"
              required
            />
            <ul class="account-page__rules" :aria-label="t('account.newPasswordRules')">
              <li v-for="check in checks" :key="check.key" :class="{ 'is-ok': check.ok }">
                <van-icon :name="check.ok ? 'success' : 'circle'" />{{
                  t(`passwordRules.${check.key}`)
                }}
              </li>
            </ul>
            <small>{{ t('account.passwordChangeNote') }}</small>
            <van-button
              block
              type="primary"
              native-type="submit"
              :disabled="busy"
              :loading="changingPassword"
              >{{ t('account.updatePassword') }}</van-button
            >
          </form>
        </section>

        <QuickEntrySetup />
      </template>

      <section class="account-card-block" aria-labelledby="account-language-title">
        <h3 id="account-language-title">{{ t('language.label') }}</h3>
        <van-cell-group class="account-page__language">
          <LanguageSwitcher variant="cell" />
        </van-cell-group>
        <small>{{ t('language.hint') }}</small>
      </section>

      <van-button
        block
        plain
        type="danger"
        class="account-page__signout"
        :disabled="busy"
        @click="emit('sign-out')"
        >{{ t('account.logout') }}</van-button
      >

      <section
        v-if="account"
        class="account-card-block account-card-block--danger"
        aria-labelledby="account-delete-title"
      >
        <h3 id="account-delete-title">{{ t('account.deleteAccount') }}</h3>
        <small>{{ t('account.deleteWarning') }}</small>
        <form v-if="hasPassword" class="account-page__form" @submit.prevent="deleteAccount()">
          <van-field
            v-model="deletePassword"
            :label="t('account.password')"
            type="password"
            autocomplete="current-password"
            :placeholder="t('account.passwordToConfirm')"
          />
          <van-button
            block
            type="danger"
            native-type="submit"
            :disabled="busy"
            :loading="deleting"
            >{{ t('account.deleteAccountForever') }}</van-button
          >
        </form>
        <van-loading v-else-if="checkingGoogle" size="20px">{{ t('common.loading') }}</van-loading>
        <template v-else-if="googleClientId">
          <van-button
            v-if="!confirmingDelete"
            block
            type="danger"
            :disabled="busy"
            @click="confirmingDelete = true"
          >
            {{ t('account.deleteAccountForever') }}
          </van-button>
          <template v-else>
            <small>{{ t('account.googleDelete') }}</small>
            <GoogleSignInButton
              v-if="show"
              :client-id="googleClientId"
              :disabled="busy"
              @credential="deleteAccount"
            />
            <van-button
              block
              plain
              :disabled="busy"
              :loading="deleting"
              @click="confirmingDelete = false"
            >
              {{ t('common.cancel') }}
            </van-button>
          </template>
        </template>
        <template v-else>
          <small>{{ t('account.googleRecovery') }}</small>
          <a
            v-if="native"
            class="account-page__web"
            href="https://expense-tracker-web-pb1l.onrender.com/app"
            target="_blank"
            rel="noopener noreferrer"
            >{{ t('account.openWeb') }}</a
          >
          <van-button v-else plain block type="primary" @click="loadGoogle">{{
            t('common.retry')
          }}</van-button>
        </template>
      </section>
      <button type="button" class="account-page__privacy" @click="emit('open-privacy')">
        {{ t('more.privacy') }}
      </button>
    </div>
  </van-popup>
</template>

<style scoped>
.account-page__language {
  margin: 4px 0 6px;
  overflow: hidden;
  border-radius: var(--et-button);
}
.account-page {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  max-height: min(90dvh, 820px);
  overflow-y: auto;
  padding: 20px var(--page-horizontal-padding, 18px) calc(24px + env(safe-area-inset-bottom));
  background: var(--et-bg);
}
.account-page__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.account-page__header h2 {
  font-family: var(--et-title);
  margin: 0;
  color: var(--et-text);
  font-size: 20px;
}
.account-page__header button {
  width: 44px;
  height: 44px;
  border: 0;
  background: transparent;
  color: var(--et-muted);
}
.account-page__loading {
  justify-content: center;
  padding: 24px 0;
}
.account-google:focus {
  outline: 2px solid var(--et-primary);
  outline-offset: 2px;
}
.account-page__web {
  display: grid;
  place-items: center;
  min-height: 44px;
  color: var(--et-primary);
}
.account-card-block {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  overflow-wrap: anywhere;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--color-border, #e3ebf5);
  border-radius: var(--et-radius);
  background: var(--et-surface);
  box-shadow: var(--et-shadow);
}
.account-card-block--danger {
  border-color: color-mix(in srgb, var(--et-danger) 35%, var(--et-surface));
}
.account-card-block--danger h3 {
  color: var(--et-danger);
}
.account-card-block h3 {
  margin: 0;
  color: var(--et-text);
  font-size: 16px;
  font-weight: 800;
}
.account-page__facts {
  display: grid;
  gap: 8px;
  margin: 0;
}
.account-page__facts div {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  min-width: 0;
}
.account-page__facts dt {
  flex: none;
  color: var(--et-muted);
  font-size: 13px;
}
.account-page__facts dd {
  overflow: hidden;
  margin: 0;
  color: var(--et-text);
  font-size: 14px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.account-page__form {
  display: grid;
  gap: 10px;
}
.account-page__form :deep(.van-field) {
  border-radius: var(--et-button);
  background: var(--et-bg);
}
.account-page__username {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  opacity: 0;
  pointer-events: none;
}
.account-page__rules {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--et-muted);
  font-size: 13px;
}
.account-page__rules li {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.account-page__rules li.is-ok {
  color: var(--et-positive);
}
.account-page small,
.account-page__error {
  margin: 0;
  color: var(--et-muted);
  font-size: 13px;
  line-height: 1.5;
}
.account-page__error {
  color: var(--et-accent);
}
.account-page :deep(.van-button) {
  min-height: 44px;
  border-radius: var(--et-button);
}
.account-page__privacy {
  justify-self: center;
  min-height: 44px;
  border: 0;
  background: transparent;
  color: var(--et-primary);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
}
.account-page__note {
  text-align: center;
}
</style>
