import { bind, component, cx, each, prevent } from '../lib/component.js'
import { computed, nextTick, reactive, ref, unref, watch } from '../lib/state.js'
import {
  Button,
  CellGroup,
  Field,
  Icon,
  Loading,
  Popup,
  showConfirmDialog,
  showToast,
} from '../ui/index.js'
import { localizeMessage } from '../i18n/messages.js'
import { Capacitor } from '@capacitor/core'
import { authToken, getAuthConfig, linkGoogle, webGoogleClientId } from '../services/authSession.js'
import { GoogleSignInButton } from './GoogleSignInButton.jsx'
import { LanguageSwitcher } from './LanguageSwitcher.jsx'
import { QuickEntrySetup } from './QuickEntrySetup.jsx'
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
import { t } from '../i18n/index.js'
import './AccountPage.scoped.css'

export const AccountPage = component(
  (props, { emit }) => {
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
        await accountRepository.changePassword(
          passwordForm.currentPassword,
          passwordForm.newPassword,
        )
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

    return () => (
      <Popup
        show={props.show}
        position="bottom"
        round
        safeAreaInsetBottom
        closeOnClickOverlay={!busy.value}
        closeOnPopstate={!busy.value}
        onUpdateShow={(event) => emit('update:show', event)}
        className="account-popup"
      >
        <div className="account-page">
          <div className="account-page__header">
            <h2>{t('account.profileTitle')}</h2>
            <button
              type="button"
              disabled={busy.value}
              aria-label={t('common.close')}
              onClick={() => emit('update:show', false)}
            >
              <Icon name="cross" />
            </button>
          </div>
          {loading.value && !account.value ? (
            <Loading size="24px" className="account-page__loading">
              {t('account.loadingProfile')}
            </Loading>
          ) : loadError.value && !account.value ? (
            <div className="account-card-block">
              <p className="account-page__error">{loadError.value}</p>
              <Button block plain type="primary" onClick={load}>
                {t('common.retry')}
              </Button>
            </div>
          ) : null}
          {Boolean(account.value) && (
            <>
              <section aria-labelledby="account-profile-title" className="account-card-block">
                <h3 id="account-profile-title">{t('account.basicInfo')}</h3>
                <dl className="account-page__facts">
                  <div>
                    <dt>Email</dt>
                    <dd title={account.value.email}>{account.value.email}</dd>
                  </div>
                  <div>
                    <dt>{t('account.registeredOn')}</dt>
                    <dd>{formatRegisteredDate(account.value.createdAt)}</dd>
                  </div>
                </dl>
                <form onSubmit={prevent(saveNickname)} className="account-page__form">
                  <Field
                    modelValue={nickname.value}
                    onUpdateModelValue={(value) => {
                      nickname.value = value
                    }}
                    label={t('account.displayName')}
                    placeholder={t('common.optional')}
                    maxlength={NICKNAME_MAX_LENGTH}
                    autocomplete="nickname"
                  />
                  <Button
                    block
                    plain
                    type="primary"
                    nativeType="submit"
                    disabled={!nicknameChanged.value || busy.value}
                    loading={savingNickname.value}
                  >
                    {t('account.saveDisplayName')}
                  </Button>
                </form>
              </section>
              {Boolean(
                account.value.googleLinked ||
                googleClientId.value ||
                props.focusGoogle ||
                googleError.value,
              ) && (
                <section
                  ref={bind(googleBlock)}
                  tabIndex={-1}
                  aria-labelledby="account-google-title"
                  className="account-card-block account-google"
                >
                  <h3 id="account-google-title">
                    {account.value.googleLinked
                      ? t('account.googleLinked')
                      : t('account.linkGoogle')}
                  </h3>
                  {!hasPassword.value ? (
                    <small>{t('account.googleOnly')}</small>
                  ) : !account.value.googleLinked ? (
                    <>
                      <small>{t('account.googleLinkHint')}</small>
                      {Boolean(checkingGoogle.value || linking.value) && (
                        <Loading size="20px">{t('common.loading')}</Loading>
                      )}
                      {props.show && googleClientId.value ? (
                        <GoogleSignInButton
                          clientId={googleClientId.value}
                          disabled={busy.value}
                          onCredential={bindGoogle}
                        />
                      ) : !checkingGoogle.value ? (
                        <>
                          {!googleError.value && <small>{t('errors.googleDisabled')}</small>}
                          <Button plain block type="primary" onClick={loadGoogle}>
                            {t('common.retry')}
                          </Button>
                        </>
                      ) : null}
                      {Boolean(googleError.value) && (
                        <p role="alert" className="account-page__error">
                          {googleError.value}
                        </p>
                      )}
                    </>
                  ) : null}
                </section>
              )}
              {Boolean(hasPassword.value) && (
                <section aria-labelledby="account-password-title" className="account-card-block">
                  <h3 id="account-password-title">{t('account.changePassword')}</h3>
                  <form onSubmit={prevent(changePassword)} className="account-page__form">
                    {/* 讓瀏覽器密碼管理員對應到正確帳號 */}
                    <input
                      type="email"
                      autoComplete="username"
                      value={account.value.email}
                      readOnly
                      tabIndex={-1}
                      aria-hidden="true"
                      className="account-page__username"
                    />
                    <Field
                      modelValue={passwordForm.currentPassword}
                      onUpdateModelValue={(value) => {
                        passwordForm.currentPassword = value
                      }}
                      label={t('account.currentPassword')}
                      type="password"
                      autocomplete="current-password"
                      required
                    />
                    <Field
                      modelValue={passwordForm.newPassword}
                      onUpdateModelValue={(value) => {
                        passwordForm.newPassword = value
                      }}
                      label={t('account.newPassword')}
                      type="password"
                      autocomplete="new-password"
                      required
                    />
                    <Field
                      modelValue={passwordForm.confirmPassword}
                      onUpdateModelValue={(value) => {
                        passwordForm.confirmPassword = value
                      }}
                      label={t('account.confirmNewPassword')}
                      type="password"
                      autocomplete="new-password"
                      required
                    />
                    <ul aria-label={t('account.newPasswordRules')} className="account-page__rules">
                      {each(checks.value, (check) => (
                        <li key={check.key} className={cx({ 'is-ok': check.ok })}>
                          <Icon name={check.ok ? 'success' : 'circle'} />
                          {t(`passwordRules.${check.key}`)}
                        </li>
                      ))}
                    </ul>
                    <small>{t('account.passwordChangeNote')}</small>
                    <Button
                      block
                      type="primary"
                      nativeType="submit"
                      disabled={busy.value}
                      loading={changingPassword.value}
                    >
                      {t('account.updatePassword')}
                    </Button>
                  </form>
                </section>
              )}
              <QuickEntrySetup />
            </>
          )}
          <section aria-labelledby="account-language-title" className="account-card-block">
            <h3 id="account-language-title">{t('language.label')}</h3>
            <CellGroup className="account-page__language">
              <LanguageSwitcher variant="cell" />
            </CellGroup>
            <small>{t('language.hint')}</small>
          </section>
          <Button
            block
            plain
            type="danger"
            disabled={busy.value}
            onClick={() => emit('sign-out')}
            className="account-page__signout"
          >
            {t('account.logout')}
          </Button>
          {Boolean(account.value) && (
            <section
              aria-labelledby="account-delete-title"
              className="account-card-block account-card-block--danger"
            >
              <h3 id="account-delete-title">{t('account.deleteAccount')}</h3>
              <small>{t('account.deleteWarning')}</small>
              {hasPassword.value ? (
                <form onSubmit={prevent(() => deleteAccount())} className="account-page__form">
                  <Field
                    modelValue={deletePassword.value}
                    onUpdateModelValue={(value) => {
                      deletePassword.value = value
                    }}
                    label={t('account.password')}
                    type="password"
                    autocomplete="current-password"
                    placeholder={t('account.passwordToConfirm')}
                  />
                  <Button
                    block
                    type="danger"
                    nativeType="submit"
                    disabled={busy.value}
                    loading={deleting.value}
                  >
                    {t('account.deleteAccountForever')}
                  </Button>
                </form>
              ) : checkingGoogle.value ? (
                <Loading size="20px">{t('common.loading')}</Loading>
              ) : googleClientId.value ? (
                <>
                  {!confirmingDelete.value ? (
                    <Button
                      block
                      type="danger"
                      disabled={busy.value}
                      onClick={() => {
                        confirmingDelete.value = true
                      }}
                    >
                      {t('account.deleteAccountForever')}
                    </Button>
                  ) : (
                    <>
                      <small>{t('account.googleDelete')}</small>
                      {Boolean(props.show) && (
                        <GoogleSignInButton
                          clientId={googleClientId.value}
                          disabled={busy.value}
                          onCredential={deleteAccount}
                        />
                      )}
                      <Button
                        block
                        plain
                        disabled={busy.value}
                        loading={deleting.value}
                        onClick={() => {
                          confirmingDelete.value = false
                        }}
                      >
                        {t('common.cancel')}
                      </Button>
                    </>
                  )}
                </>
              ) : (
                <>
                  <small>{t('account.googleRecovery')}</small>
                  {unref(native) ? (
                    <a
                      href="https://expense-tracker-web-pb1l.onrender.com/app"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="account-page__web"
                    >
                      {t('account.openWeb')}
                    </a>
                  ) : (
                    <Button plain block type="primary" onClick={loadGoogle}>
                      {t('common.retry')}
                    </Button>
                  )}
                </>
              )}
            </section>
          )}
          <button
            type="button"
            onClick={() => emit('open-privacy')}
            className="account-page__privacy"
          >
            {t('more.privacy')}
          </button>
        </div>
      </Popup>
    )
  },
  { name: 'AccountPage', props: { show: false, focusGoogle: false } },
)
