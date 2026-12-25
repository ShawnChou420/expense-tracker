import { Entry, component, each, prevent, toNumber } from '../../../lib/component.js'
import { computed, ref, unref } from '../../../lib/state.js'
import { showConfirmDialog } from '../../../ui/index.js'
import { w } from './words.js'
import { timeZone, toolState, now } from '../../../services/lifePreferences.js'
import { amountsHidden } from '../../../services/amountPrivacy.js'
import { nextRecordId } from '../../../utils/scheduleRecords.js'
import { normalizeWorkRecord } from '../../../utils/workRecord.js'
import {
  shiftClock,
  flatShift,
  overlaps,
  intervalFor,
  confirmedWork,
  moveDate,
} from '../../../domain/shiftClock.js'
import { weekCopyCandidates } from '../../../domain/lifeDashboard.js'
import { toHundredths } from '../../../domain/landing.js'
import { getWeekRange } from '../../../domain/date.js'
import { formatAud } from '../../../domain/money.js'
import { Glyph } from './Glyph.jsx'

export const ShiftForm = component(
  (props, { emit }) => {
    const jobs = computed(() => toolState.value.jobs)
    const original = props.row
    const savedJob = jobs.value.find((j) => j.id === original?.jobId)
    const plan = props.planned?.shiftType === 'normal' ? props.planned : null
    const firstJob = !original && !plan ? jobs.value[0] : null
    const preset = original || plan || firstJob
    const mode = ref(
      original
        ? original.flatRateCents
          ? savedJob?.id || 'simple'
          : 'advancedJob'
        : firstJob?.id || (props.baseRate ? 'advancedJob' : 'simple'),
    )
    const job = computed(() => jobs.value.find((row) => row.id === mode.value))
    const advanced = computed(() => mode.value === 'advancedJob')
    const id = original?.id ?? nextRecordId(props.rows)
    const date = ref(original?.workDate || props.date)
    const start = ref(preset?.startTime || ''),
      end = ref(preset?.endTime || '')
    const unpaid = ref(original?.smokoDeductMinutes ?? firstJob?.breakMinutes ?? 0)
    const rate = ref(
      original?.flatRateCents
        ? String(original.flatRateCents / 100)
        : firstJob
          ? String(firstJob.rateCents / 100)
          : '',
    )
    const name = ref(original?.jobName || firstJob?.name || '')
    const remark = ref(original?.remark || '')
    const secondStart = ref(!!original?.secondStart),
      secondEnd = ref(!!original?.secondEnd)
    const zone = original?.timeZone || timeZone.value
    const confirmed = ref(original ? confirmedWork(original) : false)
    const auto = ref(!original || !original.flatRateCents)
    const cash = (n) => (amountsHidden.value ? '••••' : formatAud(n))
    function chooseJob() {
      if (job.value) {
        const next = job.value
        rate.value = String(next.rateCents / 100)
        name.value = next.name
        start.value = next.startTime
        end.value = next.endTime
        unpaid.value = next.breakMinutes
      } else name.value = ''
    }
    const clock = computed(() =>
      shiftClock({
        workDate: date.value,
        startTime: start.value,
        endTime: end.value,
        timeZone: zone,
        secondStart: secondStart.value,
        secondEnd: secondEnd.value,
        smokoCount: 0,
      }),
    )
    const sameTime = computed(
      () =>
        original &&
        date.value === original.workDate &&
        start.value === original.startTime &&
        end.value === original.endTime &&
        secondStart.value === !!original.secondStart &&
        secondEnd.value === !!original.secondEnd,
    )
    const unchangedPay = computed(
      () =>
        sameTime.value &&
        (advanced.value
          ? !original.flatRateCents && auto.value
          : toHundredths(rate.value) === original.flatRateCents &&
            unpaid.value === original.smokoDeductMinutes),
    )
    const preview = computed(() => {
      if (!clock.value) return null
      const input = {
        id,
        workDate: date.value,
        startTime: start.value,
        endTime: end.value,
        timeZone: zone,
        secondStart: secondStart.value,
        secondEnd: secondEnd.value,
        remark: remark.value,
        designatedWork: !!original?.designatedWork,
      }
      if (unchangedPay.value)
        return {
          ...original,
          remark: remark.value,
          ...(!advanced.value ? { jobName: name.value.trim(), jobId: job.value?.id } : {}),
        }
      if (advanced.value) {
        if (!props.baseRate) return null
        return props.build({
          ...input,
          prepMinutes: original?.prepMinutes || 0,
          isCleaningDay: original?.isCleaningDay,
          ...(auto.value
            ? {}
            : { smokoCountOverride: unpaid.value ? 1 : 0, smokoMinutes: unpaid.value }),
        })
      }
      if (!Number.isInteger(unpaid.value) || unpaid.value < 0 || unpaid.value > 240) return null
      const flat = flatShift({
        ...input,
        rateCents: toHundredths(rate.value, 100000),
        breakMinutes: unpaid.value,
        jobName: name.value.trim(),
        jobId: job.value?.id,
      })
      return flat ? { ...flat, designatedWork: input.designatedWork } : null
    })
    const conflict = computed(() => preview.value && overlaps(preview.value, props.rows, zone))
    const ended = computed(
      () => preview.value && intervalFor(preview.value, zone)?.end <= now.value,
    )
    function submit() {
      if (!preview.value || props.busy || conflict.value) return
      const record = normalizeWorkRecord({
        ...preview.value,
        confirmed: !!ended.value && confirmed.value,
      })
      emit(
        'save',
        original
          ? props.rows.map((r) => (r.id === record.id ? record : r))
          : [...props.rows, record],
      )
    }
    async function remove() {
      try {
        await showConfirmDialog({
          message: w('confirmDelete'),
          confirmButtonText: w('delete'),
          cancelButtonText: w('cancel'),
        })
      } catch {
        return
      }
      emit(
        'save',
        props.rows.filter((r) => r.id !== id),
      )
    }
    const range = getWeekRange(props.date)
    const copies = computed(() => {
      let next = nextRecordId(props.rows)
      return weekCopyCandidates(
        props.rows,
        props.date,
        (row, workDate) => {
          const input = {
            id: next++,
            workDate,
            startTime: row.startTime,
            endTime: row.endTime,
            timeZone: row.timeZone || zone,
            secondStart: row.secondStart,
            secondEnd: row.secondEnd,
          }
          const r = row.flatRateCents
            ? flatShift({
                ...input,
                jobName: row.jobName,
                jobId: row.jobId,
                rateCents: row.flatRateCents,
                breakMinutes: row.smokoDeductMinutes,
              })
            : props.baseRate &&
              props.build({
                ...input,
                isCleaningDay: row.isCleaningDay,
                prepMinutes: row.prepMinutes || 0,
                smokoCountOverride: row.smokoCount,
                smokoMinutes: row.smokoCount ? row.smokoDeductMinutes / row.smokoCount : 0,
              })
          return r ? normalizeWorkRecord({ ...r, confirmed: false }) : null
        },
        (candidate, all) => overlaps(candidate, all, zone),
      )
    })
    const accepted = computed(() => copies.value.filter((c) => !c.blocked).map((c) => c.next))

    return () =>
      props.copying ? (
        <div className="et-stack">
          <strong>
            {unref(range).start} – {unref(range).end}
          </strong>
          <p className="et-note">{w(copies.value.length ? 'copyNote' : 'noneToCopy')}</p>
          {each(copies.value, (item) => (
            <div key={item.row.id} className="et-row">
              <div>
                <b>{item.workDate}</b> · {item.row.jobName}
                <br />
                <small>
                  {item.row.startTime}–{item.row.endTime}
                </small>
              </div>
              <span>
                {item.blocked
                  ? w(item.next ? 'conflict' : 'copyMiss')
                  : cash(Math.round(item.next.grossPay * 100))}
              </span>
            </div>
          ))}
          <div className="et-actions">
            <button onClick={() => emit('cancel')} className="et-secondary">
              {w('cancel')}
            </button>
            <button
              disabled={!accepted.value.length || props.busy}
              onClick={() => emit('save', [...props.rows, ...accepted.value], accepted.value)}
              className="et-primary"
            >
              {w('weekCopied')} · {accepted.value.length}
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={prevent(submit)} className="et-stack">
          <label>
            {w('jobs')}{' '}
            <select
              value={mode.value ?? ''}
              onChange={(event) => {
                mode.value = event.target.value
                chooseJob(event)
              }}
              name="job"
            >
              {each(jobs.value, (j) => (
                <option key={j.id} value={j.id}>
                  {j.name}
                </option>
              ))}
              <option value="simple">{w('simple')}</option>
              <option value="advancedJob">{w('advancedJob')}</option>
            </select>
          </label>
          {!advanced.value && (
            <div className="et-fields">
              <label>
                {w('jobName')}
                <input
                  value={name.value ?? ''}
                  onChange={(event) => {
                    name.value = event.target.value
                  }}
                  name="jobName"
                  maxLength={60}
                />
              </label>
              <label>
                {w('rate')}
                <input
                  inputMode="decimal"
                  name="rate"
                  value={rate.value ?? ''}
                  onChange={(event) => {
                    rate.value = event.target.value
                  }}
                  required
                  placeholder="0.00"
                />
              </label>
            </div>
          )}
          {Boolean(advanced.value && !props.baseRate) && (
            <button type="button" onClick={() => emit('action', 'rates')} className="et-link">
              {w('rates')} <Glyph name="right" />
            </button>
          )}
          <label>
            {w('pickDate')} · {unref(zone)}
            <input
              name="date"
              value={date.value ?? ''}
              onChange={(event) => {
                date.value = event.target.value
              }}
              type="date"
              min="1900-01-01"
              max="9998-12-31"
              required
            />
          </label>
          <div className="et-fields">
            <label>
              {w('startShift')}
              <input
                name="start"
                type="time"
                value={start.value ?? ''}
                onChange={(event) => {
                  start.value = event.target.value
                }}
                required
              />
            </label>
            <label>
              {w('endShift')}
              <input
                name="end"
                type="time"
                value={end.value ?? ''}
                onChange={(event) => {
                  end.value = event.target.value
                }}
                required
              />
            </label>
          </div>
          {Boolean(clock.value?.crossesMidnight) && (
            <span className="et-note">
              {w('overnight')} · {moveDate(date.value, 1)} · {w('workOn')}
            </span>
          )}
          {Boolean(clock.value?.ambiguousStart) && (
            <label className="et-check">
              <input
                type="checkbox"
                checked={Boolean(secondStart.value)}
                onChange={(event) => {
                  secondStart.value = event.target.checked
                }}
              />
              {w('laterHour')} {start.value}
            </label>
          )}
          {Boolean(clock.value?.ambiguousEnd) && (
            <label className="et-check">
              <input
                type="checkbox"
                checked={Boolean(secondEnd.value)}
                onChange={(event) => {
                  secondEnd.value = event.target.checked
                }}
              />
              {w('laterHour')} {end.value}
            </label>
          )}
          {Boolean(advanced.value) && (
            <label className="et-check">
              <input
                type="checkbox"
                checked={Boolean(auto.value)}
                onChange={(event) => {
                  auto.value = event.target.checked
                }}
              />
              {w('rulesAuto')}
            </label>
          )}
          {Boolean(!advanced.value || !auto.value) && (
            <label>
              {w('break')}
              <Entry
                type="number"
                inputMode="numeric"
                min="0"
                max="240"
                step="1"
                name="break"
                required
                value={unpaid.value}
                read={toNumber}
                onValue={(value) => {
                  unpaid.value = value
                }}
              />
            </label>
          )}
          <label>
            {w('memo')}
            <input
              type="text"
              maxLength={300}
              value={remark.value ?? ''}
              onChange={(event) => {
                remark.value = event.target.value
              }}
            />
          </label>
          {!advanced.value && <p className="et-note">{w('rateHint')}</p>}
          {Boolean(preview.value) && (
            <div className="et-summary-strip">
              <span>
                {w('hours')}
                <b>
                  {Math.floor(preview.value.paidMinutes / 60)}h {preview.value.paidMinutes % 60}m
                </b>
              </span>
              <span>
                {w('gross')}
                <b>{cash(Math.round(preview.value.grossPay * 100))}</b>
              </span>
            </div>
          )}
          {conflict.value ? (
            <p role="alert" className="et-error">
              {w('overlap')}
            </p>
          ) : start.value && end.value && !preview.value ? (
            <p role="alert" className="et-error">
              {w(!clock.value ? 'invalidShift' : 'fieldError')}
            </p>
          ) : null}
          {ended.value ? (
            <label className="et-check">
              <input
                type="checkbox"
                checked={Boolean(confirmed.value)}
                onChange={(event) => {
                  confirmed.value = event.target.checked
                }}
              />
              {w('confirmHours')}
            </label>
          ) : preview.value ? (
            <p className="et-note">{w('awaitHours')}</p>
          ) : null}
          {Boolean(
            unref(original) &&
            !unref(original).flatRateCents &&
            props.rows.filter((r) => r.workDate === date.value).length === 1,
          ) && (
            <button type="button" onClick={() => emit('action', 'advanced-day')} className="et-row">
              {w('advancedEdit')}
              <Glyph name="right" />
            </button>
          )}
          {!unref(original) ? (
            <button type="button" onClick={() => emit('action', 'jobs')} className="et-row">
              {w('jobs')}
              <Glyph name="right" />
            </button>
          ) : (
            <button
              type="button"
              disabled={props.busy}
              onClick={remove}
              className="et-link et-error"
            >
              {w('delete')}
            </button>
          )}
          <div className="et-actions">
            <button
              type="button"
              disabled={props.busy}
              onClick={() => emit('cancel')}
              className="et-secondary"
            >
              {w('cancel')}
            </button>
            <button
              type="submit"
              disabled={!preview.value || conflict.value || props.busy}
              className="et-primary"
            >
              {w(props.busy ? 'loading' : 'save')}
            </button>
          </div>
        </form>
      )
  },
  {
    name: 'ShiftForm',
    props: {
      date: undefined,
      row: undefined,
      rows: undefined,
      copying: false,
      busy: false,
      baseRate: undefined,
      planned: undefined,
      build: undefined,
    },
  },
)
