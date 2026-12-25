import { Entry, component, each, prevent, toNumber } from '../../../lib/component.js'
import { computed, ref } from '../../../lib/state.js'
import { Icon, showConfirmDialog, showToast } from '../../../ui/index.js'
import {
  toolState,
  toolsRevision,
  saveTools,
  loadPreferences,
} from '../../../services/lifePreferences.js'
import { EXPENSE_GROUPS } from '../../../domain/expenses.js'
import { expenseGroupLabel } from '../../../i18n/labels.js'
import { toHundredths } from '../../../domain/landing.js'
import { formatAud } from '../../../domain/money.js'
import { amountsHidden } from '../../../services/amountPrivacy.js'
import { w } from './words.js'

export const MyTools = component(
  (props, { emit }) => {
    const jobs = props.kind === 'jobs'
    const rows = computed(() => toolState.value[props.kind])
    const busy = ref(false),
      error = ref(''),
      version = ref(toolsRevision.value),
      draft = ref(null)
    function edit(item) {
      draft.value = item
        ? { ...item, rate: item.rateCents ? String(item.rateCents / 100) : '' }
        : {
            name: '',
            group: 'FOOD',
            keyword: '',
            rate: '',
            startTime: '',
            endTime: '',
            breakMinutes: 0,
          }
      version.value = toolsRevision.value
      error.value = ''
    }
    async function persist(list) {
      if (busy.value) return
      busy.value = true
      emit('busy', true)
      error.value = ''
      try {
        await saveTools({ [props.kind]: list }, version.value)
        version.value = toolsRevision.value
        draft.value = null
        showToast(w('saved'))
      } catch (err) {
        error.value = err.status === 409 ? 'changed' : 'fail'
      } finally {
        busy.value = false
        emit('busy', false)
      }
    }
    function save() {
      const x = draft.value
      const id = x.id || (jobs ? 'job-' : 'custom-') + crypto.randomUUID()
      const name = x.name.trim()
      const rateCents = toHundredths(x.rate, 100000)
      if (!name || rows.value.some((r) => r.name === name && r.id !== id)) {
        error.value = 'fieldError'
        return
      }
      if (
        jobs &&
        (!rateCents ||
          !x.startTime ||
          !x.endTime ||
          x.startTime === x.endTime ||
          !Number.isInteger(x.breakMinutes) ||
          x.breakMinutes < 0 ||
          x.breakMinutes > 240)
      ) {
        error.value = 'fieldError'
        return
      }
      const item = jobs
        ? {
            id,
            name,
            rateCents,
            startTime: x.startTime,
            endTime: x.endTime,
            breakMinutes: x.breakMinutes,
          }
        : { id, name, group: x.group, keyword: x.keyword.trim() }
      persist(x.id ? rows.value.map((row) => (row.id === id ? item : row)) : [...rows.value, item])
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
      await persist(rows.value.filter((row) => row.id !== draft.value.id))
    }
    async function reload() {
      if (await loadPreferences()) {
        draft.value = null
        error.value = ''
        version.value = toolsRevision.value
      }
    }
    if (!rows.value.length) edit()

    return () => (
      <div className="et-stack">
        <p className="et-note">{w(jobs ? 'rateHint' : 'ruleHint')}</p>
        {!draft.value ? (
          <>
            {each(rows.value, (item) => (
              <button key={item.id} onClick={() => edit(item)} className="et-row">
                <span>{item.name}</span>
                <span>
                  {jobs
                    ? (amountsHidden.value ? '••••' : formatAud(item.rateCents)) +
                      ' · ' +
                      item.startTime +
                      '–' +
                      item.endTime
                    : expenseGroupLabel(item.group)}{' '}
                  <Icon name="edit" />
                </span>
              </button>
            ))}
            <button
              type="button"
              disabled={rows.value.length >= (jobs ? 24 : 64)}
              onClick={() => edit()}
              className="et-primary"
            >
              {w('add')}
            </button>
          </>
        ) : (
          <form onSubmit={prevent(save)} className="et-stack">
            <label>
              {w(jobs ? 'jobName' : 'categoryName')}
              <input
                name="name"
                value={draft.value.name ?? ''}
                onChange={(event) => {
                  draft.value.name = event.target.value
                }}
                required
                maxLength={60}
              />
            </label>
            {jobs ? (
              <>
                <div className="et-fields">
                  <label>
                    {w('startShift')}
                    <input
                      name="start"
                      type="time"
                      value={draft.value.startTime ?? ''}
                      onChange={(event) => {
                        draft.value.startTime = event.target.value
                      }}
                      required
                    />
                  </label>
                  <label>
                    {w('endShift')}
                    <input
                      name="end"
                      type="time"
                      value={draft.value.endTime ?? ''}
                      onChange={(event) => {
                        draft.value.endTime = event.target.value
                      }}
                      required
                    />
                  </label>
                  <label>
                    {w('rate')}
                    <input
                      name="rate"
                      value={draft.value.rate ?? ''}
                      onChange={(event) => {
                        draft.value.rate = event.target.value
                      }}
                      inputMode="decimal"
                      required
                    />
                  </label>
                  <label>
                    {w('break')}
                    <Entry
                      name="break"
                      value={draft.value.breakMinutes}
                      read={toNumber}
                      onValue={(value) => {
                        draft.value.breakMinutes = value
                      }}
                      inputMode="numeric"
                      type="number"
                      min="0"
                      max="240"
                      step="1"
                      required
                    />
                  </label>
                </div>
              </>
            ) : (
              <>
                <label>
                  {w('group')}
                  <select
                    value={draft.value.group ?? ''}
                    onChange={(event) => {
                      draft.value.group = event.target.value
                    }}
                  >
                    {each(EXPENSE_GROUPS, (group) => (
                      <option key={group.id} value={group.id}>
                        {expenseGroupLabel(group.id)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {w('keyword')}
                  <input
                    name="keyword"
                    value={draft.value.keyword ?? ''}
                    onChange={(event) => {
                      draft.value.keyword = event.target.value
                    }}
                    maxLength={60}
                  />
                </label>
              </>
            )}
            {Boolean(draft.value.id) && (
              <button
                type="button"
                disabled={busy.value}
                onClick={remove}
                className="et-link et-error"
              >
                {w('delete')}
              </button>
            )}
            <div className="et-actions">
              <button
                type="button"
                disabled={busy.value}
                onClick={() => (rows.value.length ? (draft.value = null) : emit('cancel'))}
                className="et-secondary"
              >
                {w('cancel')}
              </button>
              <button type="submit" disabled={busy.value} className="et-primary">
                {w(busy.value ? 'loading' : 'save')}
              </button>
            </div>
          </form>
        )}
        {Boolean(error.value) && (
          <p role="alert" className="et-error">
            {w(error.value)}{' '}
            {error.value === 'changed' && (
              <button type="button" onClick={reload} className="et-link">
                {w('reset')}
              </button>
            )}
          </p>
        )}
      </div>
    )
  },
  { name: 'MyTools', props: ['kind'] },
)
