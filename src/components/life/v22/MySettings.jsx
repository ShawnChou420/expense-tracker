import { component, each } from '../../../lib/component.js'
import { computed } from '../../../lib/state.js'
import { Icon } from '../../../ui/index.js'
import { authToken, isSuperAdmin, authEmail, emailVerified } from '../../../services/authSession.js'
import { themeId, journey } from '../../../services/lifePreferences.js'
import { amountsHidden } from '../../../services/amountPrivacy.js'
import { w } from './words.js'
import { LanguageSwitcher } from '../../LanguageSwitcher.jsx'
import { Glyph } from './Glyph.jsx'
import './MySettings.scoped.css'

export const MySettings = component(
  (props, { emit }) => {
    const sections = computed(() => [
      [
        ['appearance', 'brush-o', w(themeId.value)],
        ['profile', 'location-o', journey.value?.currentCity],
        ['change-currency', 'exchange', props.currency.requested || props.currency.code],
      ],
      [
        ['payroll', 'calendar-o'],
        ['jobs', 'bag-o'],
        ['rates', 'gold-coin-o'],
        ['work-setup', 'clock-o'],
        ['payslip', 'description-o'],
        ['visa', 'flag-o'],
      ],
      [
        ['autopay', 'credit-pay'],
        ['budget', 'after-sale'],
        ['goals', 'aim'],
        ['categories', 'label-o'],
        ['shopping', 'cart-o'],
        ['stats', 'chart-trending-o'],
      ],
      [
        authToken.value && ['account', 'user-circle-o'],
        authToken.value && ['email', 'envelop-o', emailVerified.value ? w('completed') : ''],
        authToken.value && props.guestCount && ['transfer', 'down', props.guestCount],
        isSuperAdmin.value && ['admin', 'manager-o'],
        ['privacy', 'shield-o'],
        ['terms', 'orders-o'],
        !authToken.value && ['welcome', 'home-o'],
        !authToken.value && ['clear', 'delete-o'],
      ].filter(Boolean),
    ])

    return () => (
      <div className="et-settings">
        <h1>{w('more')}</h1>
        <section className="et-section">
          <div className="et-identity">
            <img src="/waypoint.svg" width="44" height="44" alt="" />
            <div>
              <b>{authToken.value ? props.nickname || w('account') : w('guest')}</b>
              <small>
                {authToken.value
                  ? amountsHidden.value
                    ? w('private')
                    : authEmail.value
                  : w('guestHint')}
              </small>
            </div>
            {Boolean(authToken.value) && (
              <button
                aria-label={w('account')}
                onClick={() => emit('action', 'account')}
                className="et-square"
              >
                <Glyph name="right" size={20} />
              </button>
            )}
          </div>
          {!authToken.value && (
            <div className="et-actions">
              <button onClick={() => emit('action', 'login')} className="et-secondary">
                {w('login')}
              </button>
              <button onClick={() => emit('action', 'register')} className="et-primary">
                {w('register')}
              </button>
            </div>
          )}
        </section>
        {each(sections.value, (section, i) => (
          <section key={i} className="et-section">
            {each(section, ([key, icon, info]) => (
              <button
                key={key}
                data-open={key}
                onClick={() => emit('action', key)}
                className="et-row"
              >
                <span>
                  <Icon name={icon} />
                  {w(key)}
                </span>
                <span>
                  {info} <Glyph name="right" size={15} />
                </span>
              </button>
            ))}
            {i === 0 && <LanguageSwitcher variant="cell" />}
          </section>
        ))}
        <small className="version">Expense Tracker · v2.2</small>
      </div>
    )
  },
  { name: 'MySettings', props: ['nickname', 'guestCount', 'currency'] },
)
