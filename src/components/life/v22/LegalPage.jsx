import { component, cx, each } from '../../../lib/component.js'
import { computed } from '../../../lib/state.js'
import { CONTACT_EMAIL, PRIVACY_UPDATED } from '../../../config/beta.js'
import { LanguageSwitcher } from '../../LanguageSwitcher.jsx'
import { Glyph } from './Glyph.jsx'
import { w } from './words.js'
import { t } from '../../../i18n/index.js'
import './LegalPage.scoped.css'

export const LegalPage = component(
  (props, { emit }) => {
    const sections = computed(() =>
      props.page === 'terms'
        ? [
            ['legalEstimate', 'purpose'],
            ['legalRecords', 'respect'],
            ['legalUpload', 'optional'],
          ]
        : [
            ['legalDevice', 'localDisclosure'],
            ['legalRecords', 'memberDisclosure'],
            ['legalUpload', 'vendorDisclosure'],
            ['legalUsage', 'usageDisclosure'],
            ['legalAccess', 'deleteDisclosure'],
          ],
    )

    return () => (
      <article className={cx('et-sheet et-stack', { 'public-page': !props.modal })}>
        <header className="et-sheet-title">
          <h2>{w(props.page)}</h2>
          <LanguageSwitcher />
          {props.modal ? (
            <button aria-label={w('close')} onClick={() => emit('close')} className="et-square">
              <Glyph name="close" />
            </button>
          ) : (
            <a href="/" aria-label={w('back')} className="et-square">
              <Glyph name="left" />
            </a>
          )}
        </header>
        <small>Expense Tracker · {PRIVACY_UPDATED}</small>
        {each(sections.value, ([heading, body]) => (
          <section key={heading}>
            <h3>{w(heading)}</h3>
            <p>{w(body)}</p>
            {body === 'memberDisclosure' && (
              <>
                <p>{t('privacy.saved.google')}</p>
                <p>{t('privacy.saved.fuel')}</p>
              </>
            )}
            {body === 'deleteDisclosure' && <p>{t('privacy.delete.account')}</p>}
          </section>
        ))}
        {Boolean(CONTACT_EMAIL) && <a href={'mailto:' + CONTACT_EMAIL}>{CONTACT_EMAIL}</a>}
      </article>
    )
  },
  { name: 'LegalPage', props: { page: undefined, modal: false } },
)
