import { useState } from 'react'
import { LOCALE_OPTIONS } from '../../domain/locale.js'
import { amountsHidden } from '../../services/amountPrivacy.js'
import { authEmail, authToken, isSuperAdmin } from '../../services/authSession.js'
import { Glyph } from '../components/Glyph'
import { openCurrent } from '../currentVersion'
import { useI18n } from '../i18n'
import { openSheet } from '../router'
import { leave, useSession } from '../session'
import { themeId } from '../preferences'
import { useShared } from '../shared'
import { showToast } from '../toast'

function Row({
  name,
  label,
  info,
  onClick,
}: {
  name: string
  label: string
  info?: string
  onClick: () => void
}) {
  return (
    <button type="button" className="et-row" data-open={name} onClick={onClick}>
      <span>{label}</span>
      <span>
        {info} <Glyph name="right" size={15} />
      </span>
    </button>
  )
}

const WORK = ['payroll', 'rates', 'work-setup']
const MONEY = ['autopay', 'budget', 'goals', 'shopping', 'stats']

export function Me() {
  const { t, w, locale } = useI18n()
  const { nickname } = useSession()
  const member = Boolean(useShared(authToken))
  const email = useShared(authEmail)
  const admin = useShared(isSuperAdmin)
  const theme = useShared(themeId)
  const hidden = useShared(amountsHidden)
  const [leaving, setLeaving] = useState<'' | 'busy' | 'ask'>('')

  async function signOut(force = false) {
    if (leaving === 'busy') return
    setLeaving('busy')
    const result = await leave({ force })
    if (result === 'pending') return setLeaving('ask')
    showToast(result === 'done' ? w('signedOut') : t('app.signOutFailed'))
  }
  const linked = (names: string[]) =>
    names.map((name) => (
      <Row key={name} name={name} label={w(name)} onClick={() => openCurrent(name)} />
    ))

  return (
    <div className="et-settings">
      <h1>{w('more')}</h1>
      <section className="et-section">
        <div className="et-identity next-identity">
          <img src="/waypoint.svg" width="44" height="44" alt="" />
          <div>
            <b>{member ? nickname || w('account') : w('guest')}</b>
            <small>{member ? (hidden ? w('private') : email) : w('guestHint')}</small>
          </div>
        </div>
        {!member && (
          <div className="et-actions">
            <button type="button" className="et-secondary" onClick={() => openSheet('login')}>
              {w('login')}
            </button>
            <button type="button" className="et-primary" onClick={() => openSheet('register')}>
              {w('register')}
            </button>
          </div>
        )}
      </section>
      <section className="et-section">
        <Row
          name="appearance"
          label={w('appearance')}
          info={w(theme)}
          onClick={() => openSheet('appearance')}
        />
        <Row
          name="language"
          label={t('language.label')}
          info={LOCALE_OPTIONS.find((option) => option.value === locale)?.label}
          onClick={() => openSheet('language')}
        />
      </section>
      <section className="et-section">{linked(WORK)}</section>
      <section className="et-section">{linked(MONEY)}</section>
      <section className="et-section">
        {member && linked(['account'])}
        {admin && linked(['admin'])}
        <Row name="privacy" label={w('privacy')} onClick={() => openSheet('privacy')} />
        <Row name="terms" label={w('terms')} onClick={() => openSheet('terms')} />
        <Row name="current" label={w('openCurrent')} onClick={() => openCurrent('more')} />
        {leaving === 'ask' && (
          <div className="et-alert" role="alert">
            {w('leavePending')}
            <button type="button" className="et-link" onClick={() => setLeaving('')}>
              {w('cancel')}
            </button>
            <button type="button" className="et-link" onClick={() => void signOut(true)}>
              {w('signOut')}
            </button>
          </div>
        )}
        {member && leaving !== 'ask' && (
          <button
            type="button"
            className="et-row"
            data-open="sign-out"
            disabled={leaving === 'busy'}
            onClick={() => void signOut()}
          >
            <span>{w('signOut')}</span>
          </button>
        )}
      </section>
      <small>Expense Tracker · Next</small>
    </div>
  )
}
