import { component } from '../lib/component.js'
import { computed, unref } from '../lib/state.js'
import { Button } from '../ui/index.js'
import { authToken } from '../services/authSession.js'
import { useSignupHandoff } from '../composables/useSignupHandoff.js'
import { t } from '../i18n/index.js'
import './SignupInvite.scoped.css'

export const SignupInvite = component(
  (props, { emit }) => {
    // 訪客儲存第一班或第一筆支出後的註冊邀請。可關閉，本次訪客期間不再出現；帳號頁仍是手動入口。

    const { invite, dismissed, dismiss } = useSignupHandoff()
    const visible = computed(() => !authToken.value && !dismissed.value && Boolean(invite.value))

    return () =>
      Boolean(visible.value && invite.value) && (
        <section aria-labelledby="signup-invite-title" className="signup-invite">
          <h2 id="signup-invite-title">{t('signup.title')}</h2>
          <p>{invite.value.source === 'shift' ? t('signup.bodyShift') : t('signup.bodyExpense')}</p>
          <p className="signup-invite__note">{t('signup.temporaryNote')}</p>
          <div className="signup-invite__actions">
            <Button type="primary" round size="small" onClick={() => emit('create')}>
              {t('signup.create')}
            </Button>
            <button type="button" onClick={unref(dismiss)} className="signup-invite__dismiss">
              {t('signup.continueGuest')}
            </button>
          </div>
        </section>
      )
  },
  { name: 'SignupInvite' },
)
