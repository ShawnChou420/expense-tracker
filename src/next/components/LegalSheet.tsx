import { CONTACT_EMAIL, PRIVACY_UPDATED } from '../../config/beta.js'
import { useI18n } from '../i18n'
import { Sheet } from './Sheet'

const SECTIONS = {
  terms: [
    ['legalEstimate', 'purpose'],
    ['legalRecords', 'respect'],
    ['legalUpload', 'optional'],
  ],
  privacy: [
    ['legalDevice', 'localDisclosure'],
    ['legalRecords', 'memberDisclosure'],
    ['legalUpload', 'vendorDisclosure'],
    ['legalAccess', 'deleteDisclosure'],
  ],
}

export function LegalSheet({ page }: { page: 'privacy' | 'terms' }) {
  const { w } = useI18n()
  return (
    <Sheet name={page} title={w(page)}>
      <div className="et-stack">
        <small>Expense Tracker · {PRIVACY_UPDATED}</small>
        {SECTIONS[page].map(([heading, body]) => (
          <section key={heading}>
            <h3>{w(heading)}</h3>
            <p>{w(body)}</p>
          </section>
        ))}
        {CONTACT_EMAIL && <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>}
      </div>
    </Sheet>
  )
}
