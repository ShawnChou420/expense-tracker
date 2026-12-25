import { component, cx, each } from '../../lib/component.js'
import { computed } from '../../lib/state.js'
import { formatDateLabel } from '../../i18n/format.js'
import { MOODS } from '../../domain/today.js'
import { t, currentLocale } from '../../i18n/index.js'
import './TimelinePreview.scoped.css'

export const TimelinePreview = component(
  (props, { emit }) => {
    // 最近生活時間軸（最多三天）。demo＝訪客首頁的固定範例，一律標示 Demo，不含任何真實資料。
    // 照片上傳尚未開放（MEDIA_UPLOAD_ENABLED=false），範例的照片拼貼只是色塊示意。

    const moodEmoji = (/** @type {string | null} */ mood) =>
      MOODS.find((item) => item.value === mood)?.emoji ?? ''
    const labels = computed(() => {
      void currentLocale()
      return Object.fromEntries(
        props.days.map((day) => [day.date, props.demo ? '' : formatDateLabel(day.date)]),
      )
    })

    return () => (
      <section aria-labelledby="life-timeline-title" className="life-timeline">
        <div className="life-timeline__head">
          <h2 id="life-timeline-title">
            {props.demo ? t('life.timeline.demoTitle') : t('life.timeline.title')}
          </h2>
          {Boolean(props.demo) && <span className="life-timeline__demo">Demo</span>}
        </div>
        {Boolean(props.demo) && (
          <p className="life-timeline__note">{t('life.timeline.demoNote')}</p>
        )}
        {props.loading && !props.days.length ? (
          <p className="life-timeline__note">{t('common.loading')}</p>
        ) : props.failed && !props.days.length ? (
          <div className="life-timeline__empty">
            <p>{t('life.timeline.loadFailed')}</p>
            <button type="button" onClick={() => emit('retry')} className="life-timeline__link">
              {t('common.retry')}
            </button>
          </div>
        ) : !props.days.length ? (
          <div className="life-timeline__empty">
            <p>{t('life.timeline.empty')}</p>
            <button
              type="button"
              onClick={() => emit('write-first')}
              className="life-timeline__link"
            >
              {t('life.timeline.writeFirst')}
            </button>
          </div>
        ) : (
          <ol className="life-timeline__list">
            {each(props.days, (day) => (
              <li key={day.date} className="life-day">
                <div className="life-day__meta">
                  {Boolean(day.dayNumber) && (
                    <strong>{t('life.dayN', { day: day.dayNumber })}</strong>
                  )}
                  <span>{props.demo ? day.title : labels.value[day.date]}</span>
                  {Boolean(day.mood) && (
                    <span aria-label={t(`today.moods.${day.mood}`)} className="life-day__mood">
                      {moodEmoji(day.mood)}
                    </span>
                  )}
                </div>
                {Boolean(day.tiles) && (
                  <div
                    aria-hidden="true"
                    className={cx(
                      'life-day__collage',
                      `life-day__collage--${Math.min(day.tiles, 4)}`,
                    )}
                  >
                    {each(Math.min(day.tiles, 3), (index) => (
                      <i key={index} />
                    ))}
                    {day.tiles > 3 && <b>+{day.tiles - 3}</b>}
                  </div>
                )}
                {Boolean(day.excerpt) && <p className="life-day__excerpt">{day.excerpt}</p>}
                {Boolean(day.milestone) && <p className="life-day__milestone">{day.milestone}</p>}
                {Boolean(day.hasMoney) && (
                  <p className="life-day__money">
                    <span>
                      {t('life.timeline.income')} {props.money(day.incomeCents)}
                    </span>
                    <span>
                      {t('life.timeline.expense')} {props.money(day.expenseCents)}
                    </span>
                    <span className={cx(day.balanceCents < 0 ? 'is-negative' : 'is-positive')}>
                      {t('life.timeline.balance')} {props.money(day.balanceCents)}
                    </span>
                  </p>
                )}
                {Boolean(day.shiftCount) && (
                  <p className="life-day__shift">
                    {t('life.timeline.shifts', { count: day.shiftCount })}{' '}
                    {day.estimatedGrossCents > 0 && (
                      <>
                        ·{' '}
                        {t('life.timeline.estimatedGross', {
                          amount: props.money(day.estimatedGrossCents),
                        })}
                      </>
                    )}
                  </p>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
    )
  },
  {
    name: 'TimelinePreview',
    props: { days: undefined, money: undefined, demo: false, loading: false, failed: false },
  },
)
