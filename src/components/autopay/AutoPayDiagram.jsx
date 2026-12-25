import { component } from '../../lib/component.js'
import { computed } from '../../lib/state.js'
import { t } from './text.js'
import './AutoPayDiagram.scoped.css'

export const AutoPayDiagram = component(
  (props) => {
    const first = computed(
      () =>
        ['ET AutoPay', t('link'), t('automation'), t('demoCard'), t('run'), t('testAction')][
          props.step - 1
        ],
    )
    const second = computed(
      () =>
        [t('add'), 'apc_•••••', t('transaction'), t('runNow'), 'ET AutoPay', t('check')][
          props.step - 1
        ],
    )

    return () => (
      <span
        role="img"
        aria-label={t('s' + props.step) + ' · ' + first.value + ' · ' + second.value}
        className="ap-art"
      >
        <span aria-hidden="true" className="ap-art-panel">
          <span className="ap-art-toolbar">
            <svg viewBox="0 0 48 44" width="40" height="38" fill="none">
              <path d="M24 11 44 22Q48 25 44 28L25 39Q24 40 22 39L4 28Q0 25 4 22Z" fill="#006a86" />
              <path d="M24 3 44 14Q48 17 44 20L25 31Q24 32 22 31L4 20Q0 17 4 14Z" fill="#e26b43" />
              <path
                d="m14 17 8 5 12-9"
                stroke="#fff"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <strong>{first.value}</strong>
            {props.step === 3 && <span className="ap-art-plus">＋</span>}
          </span>
          {props.step === 4 && (
            <svg width="100%" height="48" viewBox="0 0 220 48" aria-hidden="true">
              <rect x="40" y="1" width="140" height="64" rx="9" fill="#163f55" />
              <rect x="50" y="11" width="20" height="15" rx="3" fill="#f2d188" />
              <path d="M94 46Q130 40 139 1H180V46Z" fill="#427c84" opacity=".85" />
              <path d="M130 46Q160 35 164 1" stroke="#c4dfce" strokeWidth="2" fill="none" />
            </svg>
          )}
          {props.step === 5 && <span className="ap-art-input">{t('input')} ↓</span>}
          <span className="ap-art-focus">
            <span>{second.value}</span>
            <svg width="31" height="31" viewBox="0 0 32 32" fill="none">
              <path
                d="M3 3 28 14 18 17 25 26 20 30 13 21 9 29Z"
                fill="#fff"
                stroke="#1a3442"
                strokeWidth="2"
                strokeLinejoin="round"
              />
            </svg>
          </span>
        </span>
        <span aria-hidden="true" className="ap-art-badge">
          {String(props.step).padStart(2, '0')}
        </span>
      </span>
    )
  },
  { name: 'AutoPayDiagram', props: ['step'] },
)
