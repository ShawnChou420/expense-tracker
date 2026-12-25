import { bind, component, each, onMounted, prevent } from '../../../lib/component.js'
import { computed, nextTick, ref } from '../../../lib/state.js'
import { Icon } from '../../../ui/index.js'
import { HomeDisclosure } from './HomeDisclosure.jsx'
import { todayRepository } from '../../../repositories/todayRepository.js'
import { amountsHidden } from '../../../services/amountPrivacy.js'
import { MOODS, getDayLifeMode } from '../../../domain/today.js'
import { w } from './words.js'
import { Glyph } from './Glyph.jsx'
import { t } from '../../../i18n/index.js'
import './TodayTasks.scoped.css'

export const TodayTasks = component(
  (props, { emit }) => {
    // 與日記卡片同一規則：過去的日子只能查看（主題預覽用固定假資料，不套用）
    const readonly = computed(
      () => !props.preview && getDayLifeMode(props.date, props.today) === 'past',
    )
    const tasks = ref(props.preview ? [{ id: 1 }, { id: 2 }] : []),
      ready = ref(props.preview),
      adding = ref(false),
      draft = ref(''),
      input = ref(null),
      busy = ref(false),
      error = ref(false)
    async function run(fn) {
      if (busy.value || props.preview) return
      busy.value = true
      error.value = false
      try {
        await fn()
      } catch {
        error.value = true
      } finally {
        busy.value = false
      }
    }
    function load() {
      return run(async () => {
        tasks.value = await todayRepository.tasksFor(props.date)
        ready.value = true
      })
    }
    function toggle(task) {
      if (readonly.value) return
      return run(async () => {
        const completed = !task.completed
        await todayRepository.updateTask(task.id, { completed, occurrenceDate: props.date })
        task.completed = completed
      })
    }
    function select(mood) {
      if (readonly.value) return
      return run(async () => {
        await todayRepository.saveJournal(props.date, { mood: props.mood === mood ? null : mood })
        emit('changed')
      })
    }
    const summary = computed(() =>
      error.value
        ? w('loadFailed')
        : ready.value
          ? t('home.unfinished', { count: tasks.value.filter((row) => !row.completed).length })
          : w('loading'),
    )
    async function startAdd() {
      if (readonly.value) return
      if (!props.home) return emit('open')
      if (!props.expanded) emit('toggle')
      adding.value = true
      await nextTick()
      input.value?.focus()
    }
    async function add() {
      const title = draft.value.trim()
      if (!title || !ready.value || readonly.value) return
      await run(async () => {
        const row = await todayRepository.createTask({
          title,
          taskDate: props.date,
          repeatType: 'NONE',
        })
        tasks.value.push(row)
        draft.value = ''
      })
      await nextTick()
      input.value?.focus()
    }
    onMounted(() => {
      if (!props.preview) load()
    })

    return () => (
      <HomeDisclosure
        fixed={!props.home}
        expanded={props.expanded}
        title={props.home ? t('home.tasks') : w('task')}
        icon="tasks"
        onToggle={() => emit('toggle')}
        slots={{
          summary: () => <>{summary.value}</>,
          action: () =>
            !readonly.value && (
              <button
                type="button"
                aria-label={t('today.addTask')}
                onClick={startAdd}
                className="et-link"
              >
                <Glyph name="add" size={17} />
                {w('add')}
              </button>
            ),
        }}
      >
        {Boolean(readonly.value) && <p className="et-note">{t('dayLife.pastOnly')}</p>}
        {Boolean(ready.value && tasks.value.length) && (
          <small>
            {t('today.doneOfTotal', {
              done: tasks.value.filter((row) => row.completed).length,
              total: tasks.value.length,
            })}
          </small>
        )}
        {Boolean(adding.value && !readonly.value) && (
          <form onSubmit={prevent(add)}>
            <input
              ref={bind(input)}
              value={draft.value ?? ''}
              onChange={(event) => {
                draft.value = event.target.value
              }}
              maxLength={80}
              disabled={busy.value && ready.value}
              enterKeyHint="done"
              placeholder={t('dayLife.addTaskPlaceholder')}
              aria-label={t('dayLife.addTaskPlaceholder')}
            />
            <button
              type="submit"
              disabled={busy.value || !ready.value || !draft.value.trim()}
              className="et-primary"
            >
              {w('add')}
            </button>
          </form>
        )}
        {error.value ? (
          <p role="alert" className="et-error">
            {w('loadFailed')}{' '}
            <button onClick={load} className="et-link">
              {w('retry')}
            </button>
          </p>
        ) : ready.value && !tasks.value.length ? (
          <p className="et-note">{t('dayLife.noTasks')}</p>
        ) : null}
        {each(props.home ? tasks.value : tasks.value.slice(0, 4), (task) => (
          <button
            key={task.id}
            role="checkbox"
            aria-checked={task.completed}
            disabled={busy.value || readonly.value}
            onClick={() => toggle(task)}
            className="et-row"
          >
            <span>
              <Icon name={task.completed ? 'checked' : 'circle'} />
              {amountsHidden.value ? w('private') : task.title}
            </span>
          </button>
        ))}
        {Boolean(!props.home && tasks.value.length > 4) && (
          <button onClick={() => emit('open')} className="et-link">
            {w('details')}
          </button>
        )}
        <h3>{t('today.mood')}</h3>
        <div className="feelings">
          {each(MOODS, (item, index) => (
            <button
              key={item.value}
              aria-pressed={props.mood === item.value}
              aria-label={t('today.moods.' + item.value)}
              disabled={busy.value || readonly.value}
              onClick={() => select(item.value)}
            >
              <svg
                viewBox="0 0 32 32"
                width="28"
                height="28"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <circle cx="16" cy="16" r="13" />
                <path
                  d={
                    [
                      'M9 14q2-4 4 0m6 0q2-4 4 0M10 19q6 8 12 0',
                      'M11 13v1m10-1v1M11 20h10',
                      'M8 13q3 3 6 0m4 0q3 3 6 0M13 21h6',
                      'M9 13l4-2m6 0 4 2M11 22q5-6 10 0',
                      'M9 11l4 3-4 2m14-5-4 3 4 2M11 22l3-2 2 2 2-2 3 2',
                    ][index]
                  }
                />
              </svg>
            </button>
          ))}
        </div>
        {Boolean(props.mood) && <small>{t('today.moods.' + props.mood)}</small>}
      </HomeDisclosure>
    )
  },
  {
    name: 'TodayTasks',
    props: {
      date: undefined,
      today: undefined,
      mood: undefined,
      preview: false,
      home: false,
      expanded: false,
    },
  },
)
