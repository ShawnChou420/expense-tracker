import { component, each } from '../../lib/component.js'
import { Icon } from '../../ui/index.js'
import { t } from '../../i18n/index.js'
import './NewMemberStart.scoped.css'

export const NewMemberStart = component(
  (props, { emit }) => {
    // 新會員（還沒有班表、收支、日記）：三個起步行動，取代一整頁的 0。

    const steps = /** @type {const} */ ([
      { key: 'first-shift', label: 'firstShift', icon: 'clock-o' },
      { key: 'first-expense', label: 'firstExpense', icon: 'records' },
      { key: 'first-diary', label: 'firstDiary', icon: 'edit' },
    ])

    return () => (
      <section aria-labelledby="member-start-title" className="member-start">
        <h2 id="member-start-title">{t('life.start.title')}</h2>
        <p>{props.importedGuest ? t('life.start.imported') : t('life.start.body')}</p>
        <ol>
          {each(steps, (step) => (
            <li key={step.key}>
              <button type="button" onClick={() => emit(step.key)}>
                <Icon name={step.icon} aria-hidden="true" />
                <span>{t(`life.start.${step.label}`)}</span>
                <Icon name="arrow" aria-hidden="true" className="member-start__arrow" />
              </button>
            </li>
          ))}
        </ol>
      </section>
    )
  },
  { name: 'NewMemberStart', props: { importedGuest: false } },
)
