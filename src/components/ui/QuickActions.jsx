import { component, each } from '../../lib/component.js'
import { Icon } from '../../ui/index.js'
import { t } from '../../i18n/index.js'
import './QuickActions.scoped.css'

export const QuickActions = component(
  (props, { emit }) => {
    // 首頁快捷操作：等寬按鈕（依數量分欄），每個都直接連到既有頁面或表單。

    return () => (
      <nav
        aria-label={t('dashboard.quickActionsAria')}
        className="quick-actions"
        style={{ '--quick-action-count': props.actions.length }}
      >
        {each(props.actions, (action) => (
          <button
            key={action.key}
            type="button"
            onClick={() => emit('select', action.key)}
            className="quick-actions__item"
          >
            <span aria-hidden="true" className="quick-actions__icon">
              <Icon name={action.icon} />
            </span>
            <span className="quick-actions__label">{action.label}</span>
          </button>
        ))}
      </nav>
    )
  },
  { name: 'QuickActions', props: ['actions'] },
)
