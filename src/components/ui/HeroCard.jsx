import { component, cx, each } from '../../lib/component.js'
import { unref } from '../../lib/state.js'
import { Icon } from '../../ui/index.js'
import './HeroCard.scoped.css'

export const HeroCard = component(
  (props, { emit, slots }) => {
    // 首頁主卡：藍底白字，最大的數字放在最上層；沒有資料時顯示空狀態與行動按鈕。
    // 右上角可放額外按鈕（slot「corner」，例如幣別），不會觸發整張卡的點擊。
    // 卡片底部可放次要按鈕（slot「foot」，例如計算說明），同樣不觸發整張卡的點擊。

    return () => (
      <section
        className={cx('hero-card', {
          'hero-card--empty': props.empty,
          'hero-card--has-corner': unref(slots).corner,
        })}
      >
        {Boolean(unref(slots).corner) && (
          <div className="hero-card__corner">{slots.corner?.()}</div>
        )}
        {!props.empty ? (
          <>
            <button type="button" onClick={() => emit('open')} className="hero-card__tap">
              <span className="hero-card__label">{props.label}</span>
              <span className="hero-card__amount">
                <strong>{props.amount}</strong>
                {Boolean(props.unit) && <small>{props.unit}</small>}
              </span>
              {Boolean(props.meta) && <span className="hero-card__meta">{props.meta}</span>}
              {Boolean(props.items.length) && (
                <span className="hero-card__items">
                  {each(props.items, (item) => (
                    <span key={item.label} className="hero-card__item">
                      <small>{item.label}</small>
                      <strong>{item.value}</strong>
                    </span>
                  ))}
                </span>
              )}
              <Icon name="arrow" aria-hidden="true" className="hero-card__arrow" />
            </button>
            {Boolean(unref(slots).foot) && <div className="hero-card__foot">{slots.foot?.()}</div>}
          </>
        ) : (
          <div className="hero-card__empty">
            <span className="hero-card__label">{props.label}</span>
            <strong>{props.emptyTitle}</strong>
            {Boolean(props.emptyDescription) && <p>{props.emptyDescription}</p>}
            <button type="button" onClick={() => emit('action')} className="hero-card__cta">
              <Icon name={props.emptyActionIcon} aria-hidden="true" />
              {props.emptyActionLabel}
            </button>
          </div>
        )}
      </section>
    )
  },
  {
    name: 'HeroCard',
    props: {
      label: undefined,
      amount: '',
      unit: '',
      meta: '',
      items: [],
      empty: false,
      emptyTitle: '',
      emptyDescription: '',
      emptyActionLabel: '',
      emptyActionIcon: 'plus',
    },
  },
)
