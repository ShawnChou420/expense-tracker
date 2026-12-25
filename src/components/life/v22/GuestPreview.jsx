import { component, each } from '../../../lib/component.js'
import { computed, ref, unref } from '../../../lib/state.js'
import { authToken, apiRequest, authEmail, emailVerified } from '../../../services/authSession.js'
import { guestItems, importDraft } from '../../../services/guestTransfer.js'
import { track } from '../../../services/analytics.js'
import { w } from './words.js'
import './GuestPreview.scoped.css'

export const GuestPreview = component(
  (props, { emit }) => {
    const local = guestItems()
    const owner = authToken.value
    const snapshot = ref(null)
    const busy = ref(false)
    const problem = ref('')
    let draft
    const label = (key) =>
      w(
        {
          savingGoal: 'goal',
          weeklyBudget: 'budget',
          payRates: 'rates',
          payProfile: 'work-setup',
          trip: 'trips',
        }[key] || key,
      )
    const counts = computed(() => {
      const map = new Map()
      for (const { type } of local) map.set(type, (map.get(type) || 0) + 1)
      return [...map]
    })
    async function submit() {
      if (!owner || owner !== authToken.value || !emailVerified.value || busy.value) return
      busy.value = true
      emit('busy', true)
      problem.value = ''
      try {
        if (!snapshot.value) {
          draft = await importDraft()
          if (owner !== authToken.value) return
          if (
            draft.items.length > 400 ||
            new TextEncoder().encode(JSON.stringify(draft)).length > 256 * 1024
          ) {
            problem.value = 'tooMany'
            return
          }
          const result = await apiRequest('/life/import/preview', { method: 'POST', body: draft })
          if (owner === authToken.value) snapshot.value = result
        } else {
          const current = await importDraft()
          if (owner !== authToken.value) return
          if (
            current.requestId !== draft.requestId ||
            JSON.stringify(current.items) !== JSON.stringify(draft.items)
          ) {
            snapshot.value = null
            problem.value = 'changed'
            return
          }
          track('guest_import_started')
          const result = await apiRequest('/life/import', {
            method: 'POST',
            body: { ...draft, preview: snapshot.value.preview, consent: true },
          })
          if (owner === authToken.value) {
            track('guest_import_completed')
            emit('done', result)
          }
        }
      } catch (error) {
        if (error.status === 409) snapshot.value = null
        problem.value =
          error.status === 409
            ? 'changed'
            : error.status === 413
              ? 'tooMany'
              : error.status === 403
                ? 'verifyFirst'
                : 'fail'
        track('guest_import_failed')
      } finally {
        busy.value = false
        emit('busy', false)
      }
    }

    return () => (
      <div className="et-stack">
        <b className="email">{authEmail.value}</b>
        {!unref(local).length ? (
          <p>{w('noImport')}</p>
        ) : (
          <>
            <p>{w('transferAsk')}</p>
            {each(counts.value, ([key, n]) => (
              <div key={key} className="et-row">
                <span>{label(key)}</span>
                {snapshot.value ? (
                  <span>
                    {w('willAdd')} {snapshot.value.byType[key] || 0} · {w('skipped')}{' '}
                    {snapshot.value.kept[key] || 0}
                  </span>
                ) : (
                  <b>{n}</b>
                )}
              </div>
            ))}
            {Boolean(snapshot.value) && (
              <p role="status">
                {w(snapshot.value.replayed ? 'transferDone' : 'willAdd')} {snapshot.value.imported}{' '}
                · {w('skipped')} {snapshot.value.skipped}
              </p>
            )}
            {!emailVerified.value && <p className="et-note">{w('verifyFirst')}</p>}
            {Boolean(problem.value) && (
              <p role="alert" className="et-error">
                {w(problem.value)}
              </p>
            )}
            <div className="et-actions">
              <button disabled={busy.value} onClick={() => emit('cancel')} className="et-secondary">
                {w('later')}
              </button>
              {!emailVerified.value ? (
                <button onClick={() => emit('verify')} className="et-primary">
                  {w('email')}
                </button>
              ) : (
                <button
                  disabled={busy.value || problem.value === 'tooMany'}
                  onClick={submit}
                  className="et-primary"
                >
                  {w(busy.value ? 'loading' : snapshot.value ? 'import' : 'previewTransfer')}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    )
  },
  { name: 'GuestPreview' },
)
