import { component, cx, each } from '../lib/component.js'
import { computed } from '../lib/state.js'
import { Icon, Popup, Switch, showConfirmDialog } from '../ui/index.js'
import {
  DASHBOARD_MODES,
  DASHBOARD_MODULES,
  getDefaultLayout,
  isModuleAvailable,
  isSameLayout,
  moveModule,
  setModuleVisible,
} from '../domain/dashboardLayout.js'
import { t } from '../i18n/index.js'
import './DashboardCustomizeSheet.scoped.css'

export const DashboardCustomizeSheet = component(
  (props, { emit }) => {
    // 自訂首頁：切換薪資優先／生活優先、開關模組、上移下移、恢復預設。
    // 每次變更立即套用並交給父元件儲存；隱藏只影響首頁畫面，不會刪除任何資料。

    const labels = computed(() =>
      Object.fromEntries(
        DASHBOARD_MODULES.map((module) => [module.id, t(`customize.modules.${module.id}`)]),
      ),
    )
    const modeName = (/** @type {string} */ id) => t(`customize.modes.${id}`)
    const rows = computed(() =>
      props.layout.modules.filter((module) => isModuleAvailable(module.id, props.context)),
    )
    const modeLabel = computed(() => (props.layout.mode ? modeName(props.layout.mode) : ''))

    function apply(/** @type {import('../domain/dashboardLayout.js').DashboardLayout} */ next) {
      if (!isSameLayout(next, props.layout)) emit('change', next)
    }

    async function switchMode(/** @type {'PAY' | 'LIFE'} */ mode) {
      if (mode === props.layout.mode) return
      const label = modeName(mode)
      try {
        await showConfirmDialog({
          title: t('customize.switchTitle', { mode: label }),
          message: t('customize.switchMessage', { mode: label }),
          confirmButtonText: t('customize.switch'),
        })
      } catch {
        return
      }
      apply(getDefaultLayout(mode))
    }

    async function resetLayout() {
      try {
        await showConfirmDialog({
          title: t('customize.resetTitle'),
          message: t('customize.resetMessage', { mode: modeLabel.value }),
          confirmButtonText: t('customize.reset'),
        })
      } catch {
        return
      }
      apply(getDefaultLayout(props.layout.mode))
    }

    return () => (
      <Popup
        show={props.show}
        position="bottom"
        round
        safeAreaInsetBottom
        teleport="body"
        onUpdateShow={(event) => emit('update:show', event)}
        className="customize-sheet"
      >
        <div className="customize">
          <header className="customize__head">
            <h2>{t('dashboard.customize')}</h2>
            <button type="button" onClick={resetLayout} className="customize__reset">
              {t('customize.reset')}
            </button>
            <button
              type="button"
              aria-label={t('common.close')}
              onClick={() => emit('update:show', false)}
              className="customize__close"
            >
              <Icon name="cross" />
            </button>
          </header>
          <div role="radiogroup" aria-label={t('customize.modeAria')} className="customize__modes">
            {each(DASHBOARD_MODES, (mode) => (
              <button
                key={mode.id}
                type="button"
                role="radio"
                aria-checked={props.layout.mode === mode.id}
                onClick={() => switchMode(mode.id)}
                className={cx({ 'is-active': props.layout.mode === mode.id })}
              >
                {modeName(mode.id)}
              </button>
            ))}
          </div>
          <ol className="customize__list">
            {each(rows.value, (module, index) => (
              <li
                key={module.id}
                className={cx('customize__row', { 'is-hidden': !module.visible })}
              >
                <span className="customize__label">{labels.value[module.id]}</span>
                <div className="customize__actions">
                  <button
                    type="button"
                    aria-label={t('customize.moveUp', { name: labels.value[module.id] })}
                    disabled={index === 0}
                    onClick={() => apply(moveModule(props.layout, module.id, -1, props.context))}
                    className="customize__move"
                  >
                    <Icon name="arrow-up" />
                  </button>
                  <button
                    type="button"
                    aria-label={t('customize.moveDown', { name: labels.value[module.id] })}
                    disabled={index === rows.value.length - 1}
                    onClick={() => apply(moveModule(props.layout, module.id, 1, props.context))}
                    className="customize__move"
                  >
                    <Icon name="arrow-down" />
                  </button>
                  <Switch
                    modelValue={module.visible}
                    size="22px"
                    aria-label={t(module.visible ? 'customize.hide' : 'customize.show', {
                      name: labels.value[module.id],
                    })}
                    onUpdateModelValue={(event) =>
                      apply(setModuleVisible(props.layout, module.id, event))
                    }
                  />
                </div>
              </li>
            ))}
          </ol>
          <p className="customize__note">{t('customize.note')}</p>
        </div>
      </Popup>
    )
  },
  { name: 'DashboardCustomizeSheet', props: { show: false, layout: undefined, context: {} } },
)
