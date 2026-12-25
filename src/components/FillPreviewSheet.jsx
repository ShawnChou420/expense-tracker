import { component, each } from '../lib/component.js'
import { Button, Icon, Popup } from '../ui/index.js'
import { displayAud } from '../services/amountPrivacy.js'
import { formatHoursLabel as formatHours, joinList, weekdayShort } from '../i18n/format.js'
import { rateFlagLabels, shiftNameLabel } from '../i18n/labels.js'
import { t } from '../i18n/index.js'
import './FillPreviewSheet.scoped.css'

export const FillPreviewSheet = component(
  (props, { emit }) => {
    // 填滿本週／本月前的預覽：使用者確認後才寫入；既有班表與休假不會被覆蓋。

    const weekdayOf = (date) => {
      const [y, m, d] = date.split('-').map(Number)
      return weekdayShort(new Date(y, m - 1, d))
    }
    const paidHoursNumber = (minutes) => {
      const hours = Math.round((minutes / 60) * 10) / 10
      return Number.isInteger(hours) ? hours : hours.toFixed(1)
    }

    return () => (
      <Popup
        show={props.show}
        position="bottom"
        round
        safeAreaInsetBottom
        onUpdateShow={(event) => emit('update:show', event)}
        className="fill-sheet"
      >
        {Boolean(props.preview) && (
          <div className="fill">
            <header className="fill__header">
              <span>{props.preview.rangeLabel}</span>
              <h2>{props.preview.title}</h2>
            </header>
            {props.preview.summary.shiftCount + props.preview.summary.leaveCount > 0 ? (
              <div className="fill__body">
                <div className="fill__stats">
                  <div>
                    <small>{t('fillPreview.newShifts')}</small>
                    <strong>
                      {props.preview.summary.shiftCount}
                      <em>{t('fillPreview.countUnit')}</em>
                    </strong>
                  </div>
                  <div>
                    <small>{t('fillPreview.paidHours')}</small>
                    <strong>
                      {paidHoursNumber(props.preview.summary.paidMinutes)}
                      <em>{t('fillPreview.hoursUnit')}</em>
                    </strong>
                  </div>
                  <div className="fill__stats--money">
                    <small>{t('fillPreview.estimatedGross')}</small>
                    <strong>{displayAud(props.preview.summary.grossCents)}</strong>
                  </div>
                </div>
                {Boolean(props.preview.summary.rateFlags.provisional.length) && (
                  <p className="fill__flag">
                    <Icon name="info-o" />
                    {t('payrollPage.provisionalNote', {
                      items: joinList(rateFlagLabels(props.preview.summary.rateFlags.provisional)),
                    })}
                  </p>
                )}
                {Boolean(props.preview.summary.rateFlags.excluded.length) && (
                  <p className="fill__flag fill__flag--warn">
                    <Icon name="warning-o" />
                    {t('fillPreview.excludedNote', {
                      items: joinList(rateFlagLabels(props.preview.summary.rateFlags.excluded)),
                    })}
                  </p>
                )}
                <ul className="fill__list">
                  {each(props.preview.records, (record) => (
                    <li key={record.workDate}>
                      <span className="fill__date">
                        {record.workDate.slice(5).replace('-', '/')}
                        <small>{weekdayOf(record.workDate)}</small>
                      </span>
                      <span className="fill__shift">
                        {record.shiftType === 'leave' ? (
                          <>{t('fillPreview.dayOff')}</>
                        ) : (
                          <>
                            <strong>
                              {shiftNameLabel(record.shiftName) || t('fillPreview.shift')}
                            </strong>
                            <small>
                              <span className="nowrap">
                                {record.startTime}–{record.endTime}
                                {record.endTime <= record.startTime
                                  ? t('payrollPage.nextDayShort')
                                  : ''}
                              </span>{' '}
                              · <span className="nowrap">{formatHours(record.paidMinutes)}</span>
                            </small>
                          </>
                        )}
                      </span>
                      <span className="fill__pay">
                        {record.shiftType === 'leave'
                          ? ''
                          : displayAud(Math.round(record.grossPay * 100))}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="fill__note">
                  <Icon name="shield-o" />{' '}
                  {t('fillPreview.keepExisting', { count: props.preview.skippedExisting })}
                  {props.preview.offDays
                    ? t('fillPreview.offDays', { count: props.preview.offDays })
                    : ''}
                  {t('fillPreview.editLater')}
                </p>
              </div>
            ) : (
              <div className="fill__empty">
                <Icon name="passed" />
                <strong>{t('fillPreview.nothingToAdd')}</strong>
                <p>
                  {joinList(
                    [
                      props.preview.skippedExisting
                        ? t('fillPreview.emptyExisting', { count: props.preview.skippedExisting })
                        : '',
                      props.preview.offDays
                        ? t('fillPreview.emptyOff', { count: props.preview.offDays })
                        : '',
                    ].filter(Boolean),
                  )}
                </p>
              </div>
            )}
            <footer className="fill__footer">
              <button type="button" onClick={() => emit('edit-setup')} className="fill__edit">
                <Icon name="setting-o" />
                {t('fillPreview.adjustShifts')}
              </button>
              {props.preview.records.length ? (
                <Button
                  type="primary"
                  block
                  onClick={() => emit('confirm')}
                  className="fill__confirm"
                >
                  {t('fillPreview.addRecords', { count: props.preview.records.length })}
                </Button>
              ) : (
                <Button
                  plain
                  block
                  onClick={() => emit('update:show', false)}
                  className="fill__confirm"
                >
                  {t('common.close')}
                </Button>
              )}
            </footer>
          </div>
        )}
      </Popup>
    )
  },
  { name: 'FillPreviewSheet', props: { show: false, preview: null } },
)
