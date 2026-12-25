import { useEffect, useRef, useState, type FormEvent } from 'react'
import { MOODS, getDayLifeMode } from '../../domain/today.js'
import { todayRepository } from '../../repositories/todayRepository.js'
import { useI18n } from '../i18n'
import { useMoney } from '../money'
import { Disclosure } from './Disclosure'
import { Glyph } from './Glyph'

type Task = { id: number; title: string; completed: boolean }
type Props = {
  date: string
  today: string
  mood?: string | null
  expanded: boolean
  onToggle: () => void
  onMood: () => void
}

// 和 MOODS 的順序相同
const FACES = [
  'M9 14q2-4 4 0m6 0q2-4 4 0M10 19q6 8 12 0',
  'M11 13v1m10-1v1M11 20h10',
  'M8 13q3 3 6 0m4 0q3 3 6 0M13 21h6',
  'M9 13l4-2m6 0 4 2M11 22q5-6 10 0',
  'M9 11l4 3-4 2m14-5-4 3 4 2M11 22l3-2 2 2 2-2 3 2',
]

/** 待辦與心情。使用時以日期當 key，換日期會重新載入。 */
export function Tasks({ date, today, mood, expanded, onToggle, onMood }: Props) {
  const { t, w } = useI18n()
  const { hidden } = useMoney()
  // 過去的日子只能查看，和日記同一規則
  const readonly = getDayLifeMode(date, today) === 'past'
  const [tasks, setTasks] = useState<Task[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState('')
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let active = true
    todayRepository.tasksFor(date).then(
      (rows: Task[]) => active && setTasks(rows),
      () => active && setFailed(true),
    )
    return () => {
      active = false
    }
  }, [date, attempt])
  useEffect(() => {
    if (adding && !busy) input.current?.focus()
  }, [adding, busy])

  async function run(work: () => Promise<void>) {
    if (busy || readonly) return
    setBusy(true)
    setFailed(false)
    try {
      await work()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  const toggle = (task: Task) =>
    run(async () => {
      const completed = !task.completed
      await todayRepository.updateTask(task.id, { completed, occurrenceDate: date })
      setTasks((rows) => rows!.map((row) => (row.id === task.id ? { ...row, completed } : row)))
    })
  const select = (value: string) =>
    run(async () => {
      await todayRepository.saveJournal(date, { mood: mood === value ? null : value })
      onMood()
    })
  function add(event: FormEvent) {
    event.preventDefault()
    const title = draft.trim()
    if (!title || !tasks) return
    void run(async () => {
      const row = await todayRepository.createTask({ title, taskDate: date, repeatType: 'NONE' })
      setTasks((rows) => [...rows!, row])
      setDraft('')
    })
  }

  const done = tasks?.filter((task) => task.completed).length ?? 0
  const left = (tasks?.length ?? 0) - done
  return (
    <Disclosure
      name="tasks"
      icon="tasks"
      title={t('home.tasks')}
      expanded={expanded}
      onToggle={onToggle}
      summary={
        failed ? w('loadFailed') : tasks ? t('home.unfinished', { count: left }) : w('loading')
      }
      action={
        !readonly && (
          <button
            type="button"
            className="et-link"
            aria-label={t('today.addTask')}
            onClick={() => {
              if (!expanded) onToggle()
              setAdding(true)
            }}
          >
            <Glyph name="add" size={17} />
            {w('add')}
          </button>
        )
      }
    >
      {readonly && <p className="et-note">{t('dayLife.pastOnly')}</p>}
      {tasks && tasks.length > 0 && (
        <small>{t('today.doneOfTotal', { done, total: tasks.length })}</small>
      )}
      {adding && !readonly && (
        <form className="next-task-form" onSubmit={add}>
          <input
            ref={input}
            value={draft}
            maxLength={80}
            enterKeyHint="done"
            disabled={busy}
            placeholder={t('dayLife.addTaskPlaceholder')}
            aria-label={t('dayLife.addTaskPlaceholder')}
            onChange={(event) => setDraft(event.target.value)}
          />
          <button type="submit" className="et-primary" disabled={busy || !tasks || !draft.trim()}>
            {w('add')}
          </button>
        </form>
      )}
      {failed && (
        <p role="alert" className="et-error">
          {w('loadFailed')}{' '}
          <button
            type="button"
            className="et-link"
            onClick={() => {
              setFailed(false)
              setAttempt(attempt + 1)
            }}
          >
            {w('retry')}
          </button>
        </p>
      )}
      {!failed && tasks?.length === 0 && <p className="et-note">{t('dayLife.noTasks')}</p>}
      {tasks?.map((task) => (
        <button
          key={task.id}
          type="button"
          role="checkbox"
          aria-checked={task.completed}
          className="et-row next-task"
          disabled={busy || readonly}
          onClick={() => void toggle(task)}
        >
          <span>
            <i className="next-check">{task.completed && <Glyph name="check" size={14} />}</i>
            {hidden ? w('private') : task.title}
          </span>
        </button>
      ))}
      <h3>{t('today.mood')}</h3>
      <div className="next-moods">
        {MOODS.map((item, index) => (
          <button
            key={item.value}
            type="button"
            aria-pressed={mood === item.value}
            aria-label={t('today.moods.' + item.value)}
            disabled={busy || readonly}
            onClick={() => void select(item.value)}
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
              <path d={FACES[index]} />
            </svg>
          </button>
        ))}
      </div>
      {mood && <small>{t('today.moods.' + mood)}</small>}
    </Disclosure>
  )
}
