import { component, cx } from '../../lib/component.js'
import { Button, Icon } from '../../ui/index.js'
import './EmptyState.scoped.css'

export const EmptyState = component(
  (props, { emit }) => {
    // 空狀態：圖示＋一句說明＋行動按鈕。

    return () => (
      <div className={cx('empty-state-box', { 'empty-state-box--stacked': props.stacked })}>
        <span aria-hidden="true" className="empty-state-box__icon">
          <Icon name={props.icon} />
        </span>
        <div className="empty-state-box__text">
          <strong>{props.title}</strong>
          {Boolean(props.description) && <p>{props.description}</p>}
        </div>
        {Boolean(props.actionLabel) && (
          <Button size="small" type="primary" plain onClick={() => emit('action')}>
            {props.actionLabel}
          </Button>
        )}
      </div>
    )
  },
  {
    name: 'EmptyState',
    props: { icon: 'info-o', title: undefined, description: '', actionLabel: '', stacked: false },
  },
)
