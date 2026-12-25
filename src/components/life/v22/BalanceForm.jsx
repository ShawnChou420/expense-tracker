import { Entry, component, each, prevent } from '../../../lib/component.js'
import { computed, ref, watch } from '../../../lib/state.js'
import { dashboardSettingsRepository as repo } from '../../../repositories/inMemoryDashboardSettingsRepository.js'
import {
  toolState,
  toolsRevision,
  today,
  saveTools,
  loadPreferences,
} from '../../../services/lifePreferences.js'
import { amountsHidden } from '../../../services/amountPrivacy.js'
import { toHundredths } from '../../../domain/landing.js'
import { formatAud } from '../../../domain/money.js'
import { w } from './words.js'

export const BalanceForm = component(
  (props, { emit }) => {
    const initial = props.settings.savingGoal || {}
    const input = (cents) => (cents == null ? '' : String(cents / 100))
    const mode = ref(
      props.kind === 'goals' ? (initial.targetCents ? 'report' : 'goal') : props.kind,
    )
    const budget = ref(input(props.settings.weeklyBudgetCents))
    const date = ref(today.value),
      name = ref(initial.name || ''),
      target = ref(input(initial.targetCents)),
      balance = ref(''),
      start = ref(initial.startDate || today.value),
      end = ref(initial.endDate || ''),
      opening = ref(input(initial.initialCents ?? props.goal.balance ?? 0))
    const busy = ref(false),
      error = ref(''),
      version = ref(toolsRevision.value)
    const rows = computed(() =>
      [...toolState.value.savings].sort((a, b) => b.date.localeCompare(a.date)),
    )
    const existing = computed(() => rows.value.find((row) => row.date === date.value))
    watch(existing, (row) => (balance.value = input(row?.amountCents)), { immediate: true })
    watch(mode, () => (error.value = ''))
    async function save() {
      if (busy.value) return
      busy.value = true
      emit('busy', true)
      error.value = ''
      try {
        if (mode.value === 'budget') {
          const cents = toHundredths(budget.value, 100000)
          if (budget.value.trim() && !cents) {
            error.value = 'budgetHint'
            return
          }
          const next = await repo.saveWeeklyBudget(cents)
          emit('saved', { weeklyBudgetCents: next })
        } else if (mode.value === 'goal') {
          const targetCents = toHundredths(target.value, 100000000)
          const initialCents = toHundredths(opening.value, 100000000)
          if (
            !name.value.trim() ||
            !targetCents ||
            initialCents == null ||
            !start.value ||
            (end.value && end.value < start.value)
          ) {
            error.value = 'fieldError'
            return
          }
          const saved = await repo.saveSavingGoal({
            name: name.value.trim(),
            targetCents,
            initialCents,
            startDate: start.value,
            endDate: end.value || null,
          })
          emit('saved', { savingGoal: saved })
        } else {
          const raw = balance.value.trim()
          const value = toHundredths(raw.replace(/^-/, ''), 999999999)
          if (!date.value || date.value > today.value || value == null) {
            error.value = 'fieldError'
            return
          }
          const next = { date: date.value, amountCents: raw.startsWith('-') ? -value : value }
          await saveTools(
            { savings: [...rows.value.filter((row) => row.date !== date.value), next] },
            version.value,
          )
          emit('saved', {})
        }
      } catch (err) {
        error.value = err.status === 409 ? 'changed' : 'fail'
      } finally {
        busy.value = false
        emit('busy', false)
      }
    }
    async function reload() {
      if (await loadPreferences()) {
        version.value = toolsRevision.value
        error.value = ''
      } else error.value = 'fail'
    }

    return () => (
      <form onSubmit={prevent(save)} className="et-stack">
        {props.kind === 'goals' && (
          <div className="et-toggle">
            {each(['goal', 'report'], (id) => (
              <button
                key={id}
                type="button"
                aria-pressed={mode.value === id}
                onClick={() => {
                  mode.value = id
                }}
              >
                {w(id)}
              </button>
            ))}
          </div>
        )}
        {mode.value === 'budget' ? (
          <>
            <label>
              {w('budget')} · AUD
              <Entry
                name="budget"
                inputMode="decimal"
                value={budget.value}
                read={(text) => text.trim()}
                onValue={(value) => {
                  budget.value = value
                }}
                placeholder="0.00"
              />
            </label>
            <p className="et-note">{w('budgetHint')}</p>
          </>
        ) : mode.value === 'goal' ? (
          <>
            <label>
              {w('goalName')}
              <Entry
                name="name"
                value={name.value}
                read={(text) => text.trim()}
                onValue={(value) => {
                  name.value = value
                }}
                maxLength={60}
                required
              />
            </label>
            <div className="et-fields">
              <label>
                {w('goalTarget')} · AUD
                <Entry
                  name="target"
                  inputMode="decimal"
                  value={target.value}
                  read={(text) => text.trim()}
                  onValue={(value) => {
                    target.value = value
                  }}
                  required
                />
              </label>
              <label>
                {w('initial')}
                <Entry
                  name="initial"
                  inputMode="decimal"
                  value={opening.value}
                  read={(text) => text.trim()}
                  onValue={(value) => {
                    opening.value = value
                  }}
                  required
                />
              </label>
              <label>
                {w('start')}
                <input
                  type="date"
                  name="start"
                  required
                  min="1900-01-01"
                  value={start.value ?? ''}
                  onChange={(event) => {
                    start.value = event.target.value
                  }}
                />
              </label>
              <label>
                {w('end')}
                <input
                  type="date"
                  name="end"
                  min={start.value}
                  value={end.value ?? ''}
                  onChange={(event) => {
                    end.value = event.target.value
                  }}
                />
              </label>
            </div>
            <p className="et-note">{w('saveNote')}</p>
          </>
        ) : (
          <>
            <p className="et-note">{w('saveNote')}</p>
            <label>
              {w('pickDate')}
              <input
                name="date"
                value={date.value ?? ''}
                onChange={(event) => {
                  date.value = event.target.value
                }}
                type="date"
                max={today.value}
                min="1900-01-01"
                required
              />
            </label>
            <label>
              {w('savings')} · AUD
              <Entry
                name="balance"
                inputMode="decimal"
                value={balance.value}
                read={(text) => text.trim()}
                onValue={(value) => {
                  balance.value = value
                }}
                required
                placeholder="0.00"
              />
            </label>
            <p className="et-note">{w('sameDay')}</p>
            {each(rows.value.slice(0, 5), (item) => (
              <button
                key={item.date}
                type="button"
                onClick={() => {
                  date.value = item.date
                }}
                className="et-row"
              >
                <span>{item.date}</span>
                <b>{amountsHidden.value ? '••••' : formatAud(item.amountCents)}</b>
              </button>
            ))}
          </>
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
        <div className="et-actions">
          <button
            type="button"
            disabled={busy.value}
            onClick={() => emit('cancel')}
            className="et-secondary"
          >
            {w('cancel')}
          </button>
          <button disabled={busy.value} type="submit" className="et-primary">
            {w(busy.value ? 'loading' : 'save')}
          </button>
        </div>
      </form>
    )
  },
  { name: 'BalanceForm', props: ['kind', 'settings', 'goal'] },
)
