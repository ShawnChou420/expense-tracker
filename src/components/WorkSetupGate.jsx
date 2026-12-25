import { component } from '../lib/component.js'
import { Button, Icon, Popup } from '../ui/index.js'
import { t } from '../i18n/index.js'
import './WorkSetupGate.scoped.css'

export const WorkSetupGate = component(
  (props, { emit }) => {
    // 設定未完成時的提示：不執行自動排班或試算，也絕不改用任何預設費率。

    return () => (
      <Popup
        show={props.show}
        position="bottom"
        round
        safeAreaInsetBottom
        onUpdateShow={(event) => emit('update:show', event)}
      >
        <div className="gate">
          <span aria-hidden="true" className="gate__icon">
            <Icon name={props.needs === 'pay' ? 'balance-o' : 'clock-o'} />
          </span>
          <h2>{t('gate.title')}</h2>
          {props.needs === 'pay' ? <p>{t('gate.needsPay')}</p> : <p>{t('gate.needsSchedule')}</p>}
          {Boolean(props.pendingLabel) && (
            <p className="gate__pending">
              <Icon name="replay" aria-hidden="true" />
              {t('gate.continueAfter', { action: props.pendingLabel })}
            </p>
          )}
          {props.needs === 'pay' ? (
            <>
              <Button
                type="primary"
                block
                icon="description-o"
                onClick={() => emit('upload-payslip')}
                className="gate__button"
              >
                {t('gate.uploadPayslip')}
              </Button>
              <Button
                plain
                type="primary"
                block
                onClick={() => emit('manual')}
                className="gate__button"
              >
                {t('gate.manualRates')}
              </Button>
            </>
          ) : (
            <Button
              type="primary"
              block
              icon="clock-o"
              onClick={() => emit('schedule')}
              className="gate__button"
            >
              {t('payrollPage.setShifts')}
            </Button>
          )}
          <button type="button" onClick={() => emit('update:show', false)} className="gate__later">
            {t('gate.later')}
          </button>
        </div>
      </Popup>
    )
  },
  { name: 'WorkSetupGate', props: { show: false, needs: 'pay', pendingLabel: '' } },
)
