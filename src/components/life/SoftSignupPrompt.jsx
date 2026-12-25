import { component, each } from '../../lib/component.js'
import { Button } from '../../ui/index.js'
import { FEATURES } from '../../config/features.js'
import { t } from '../../i18n/index.js'
import './SoftSignupPrompt.scoped.css'

export const SoftSignupPrompt = component(
  (props, { emit }) => {
    // 第一次完成薪資費率後的柔性註冊提示：放在首頁頂端（不是彈窗），只出現一次，可略過。
    // 照片功能尚未上線，不列為會員利益。

    const benefits = [
      'dailyPay',
      'saveSchedule',
      ...(FEATURES.MEDIA_UPLOAD_ENABLED ? ['photos'] : []),
      'sync',
      'noReentry',
    ]

    return () => (
      <section aria-labelledby="soft-signup-title" className="soft-signup">
        <h2 id="soft-signup-title">{t('life.softSignup.title')}</h2>
        <p>{t('life.softSignup.body')}</p>
        <ul>
          {each(benefits, (key) => (
            <li key={key}>{t(`life.softSignup.benefits.${key}`)}</li>
          ))}
        </ul>
        <Button type="primary" round block onClick={() => emit('register')}>
          {t('life.softSignup.register')}
        </Button>
        <div className="soft-signup__secondary">
          <button type="button" onClick={() => emit('login')}>
            {t('life.softSignup.login')}
          </button>
          <button type="button" onClick={() => emit('dismiss')} className="is-muted">
            {t('life.softSignup.later')}
          </button>
        </div>
      </section>
    )
  },
  { name: 'SoftSignupPrompt' },
)
