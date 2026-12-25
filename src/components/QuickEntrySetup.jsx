import { component } from '../lib/component.js'
import { unref } from '../lib/state.js'
import { Icon } from '../ui/index.js'
import { useQuickEntryWizard } from '../composables/useQuickEntryWizard.js'
import { t } from '../i18n/index.js'
import './QuickEntrySetup.scoped.css'

export const QuickEntrySetup = component(
  () => {
    const wizard = useQuickEntryWizard()

    return () => (
      <section className="account-card-block quick-entry">
        <h3>{t('quickEntry.title')}</h3>
        <button
          type="button"
          data-testid="quick-entry-open-wizard"
          onClick={() => unref(wizard).open()}
        >
          ET AutoPay · {t('quickEntry.manageSetup')} <Icon name="arrow" />
        </button>
      </section>
    )
  },
  { name: 'QuickEntrySetup' },
)
