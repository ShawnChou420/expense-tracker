import { component, cx, each, prevent } from '../lib/component.js'
import { computed, ref, watch } from '../lib/state.js'
import { Button, Icon, Skeleton, showToast } from '../ui/index.js'
import { todayRepository } from '../repositories/todayRepository.js'
import { MOODS, getDayLifeMode, hasDayLifeRecords } from '../domain/today.js'
import { formatLocalDate } from '../domain/date.js'
import { t } from '../i18n/index.js'
import './DayLifeCard.scoped.css'

export const DayLifeCard = component(
  (props, { emit, expose }) => {
    // 班表日曆的日期明細：當天心情、日記（備註）、待辦與每日小語。
    // 與首頁「今天」用同一個 todayRepository，所以在這裡修改，首頁同一天也會看到。
    // 日記內容要按「儲存」；父元件用 dirty／save／reset 接上當天面板的未儲存提醒。
    // 只能記當天與之後的日期；過去的日子只能查看，沒有紀錄就顯示「這天沒有紀錄」。

    const loading = ref(true)
    const loadError = ref('')
    const tasks = ref([])
    const quote = ref(null)
    const mood = ref(null)
    const journalText = ref('')
    const savedText = ref('')
    const savingJournal = ref(false)
    const dirty = computed(() => journalText.value !== savedText.value)
    const doneCount = computed(() => tasks.value.filter((task) => task.completed).length)
    const quickTitle = ref('')
    // 每次載入時重算，跨過午夜後重新打開也會是對的
    const currentMode = () => getDayLifeMode(props.date, props.today || formatLocalDate(new Date()))
    const mode = ref(currentMode())
    const readonly = computed(() => mode.value === 'past')
    const selectedMood = computed(() => MOODS.find((option) => option.value === mood.value) || null)
    const hasRecords = computed(() =>
      hasDayLifeRecords({ tasks: tasks.value, mood: mood.value, content: savedText.value }),
    )
    const adding = ref(false)

    let loadSeq = 0
    async function load() {
      const seq = ++loadSeq
      loading.value = true
      loadError.value = ''
      try {
        mode.value = currentMode()
        const [rows, journal] = await Promise.all([
          todayRepository.tasksFor(props.date),
          todayRepository.journalFor(props.date),
        ])
        const data = { tasks: rows, journal, quote: null }
        if (seq !== loadSeq) return
        tasks.value = data.tasks || []
        quote.value = data.quote || null
        mood.value = data.journal?.mood ?? null
        journalText.value = data.journal?.content ?? ''
        savedText.value = journalText.value
      } catch (error) {
        if (seq !== loadSeq) return
        loadError.value = error.message || t('today.loadFailedShort')
      } finally {
        if (seq === loadSeq) loading.value = false
      }
    }
    watch(() => props.date, load, { immediate: true })

    async function chooseMood(value) {
      if (readonly.value) return
      const previous = mood.value
      const next = previous === value ? null : value
      mood.value = next // 先更新畫面，失敗再還原
      try {
        await todayRepository.saveJournal(props.date, { mood: next })
        emit('changed')
      } catch (error) {
        mood.value = previous
        showToast(error.message)
      }
    }

    /** @returns {Promise<boolean>} 是否儲存成功 */
    async function save() {
      if (!dirty.value || readonly.value) return true
      savingJournal.value = true
      const content = journalText.value
      try {
        await todayRepository.saveJournal(props.date, { content })
        savedText.value = content
        emit('changed')
        return true
      } catch (error) {
        showToast(error.message)
        return false
      } finally {
        savingJournal.value = false
      }
    }

    function reset() {
      journalText.value = savedText.value
    }

    async function toggle(task) {
      if (readonly.value) return
      const completed = !task.completed
      task.completed = completed
      try {
        await todayRepository.updateTask(task.id, {
          completed,
          occurrenceDate: task.occurrenceDate || props.date,
        })
      } catch (error) {
        task.completed = !completed
        showToast(error.message)
      }
    }

    async function quickAdd() {
      const title = quickTitle.value.trim()
      if (!title || adding.value || readonly.value) return
      adding.value = true
      try {
        const task = await todayRepository.createTask({
          title,
          taskDate: props.date,
          repeatType: 'NONE',
        })
        tasks.value = [...tasks.value, task]
        quickTitle.value = ''
      } catch (error) {
        showToast(error.message)
      } finally {
        adding.value = false
      }
    }

    expose({ dirty, save, reset })

    return () => (
      <section aria-labelledby="day-life-title" className="day-life">
        <h2 id="day-life-title">{t('calendar.dailyLife')}</h2>
        {loading.value ? (
          <Skeleton row={3} />
        ) : loadError.value ? (
          <p role="alert" className="day-life__error">
            {t('dayLife.loadFailed', { error: loadError.value })}{' '}
            <Button size="mini" plain type="primary" onClick={load}>
              {t('common.retry')}
            </Button>
          </p>
        ) : readonly.value ? (
          <>
            <p className="day-life__past-note">{t('dayLife.pastOnly')}</p>
            {!hasRecords.value ? (
              <p data-testid="day-life-empty" className="day-life__empty">
                {t('dayLife.noRecords')}
              </p>
            ) : (
              <>
                {Boolean(selectedMood.value) && (
                  <p className="day-life__past-mood">
                    <span aria-hidden="true">{selectedMood.value.emoji}</span> {t('today.mood')}：
                    {t(`today.moods.${selectedMood.value.value}`)}
                  </p>
                )}
                {Boolean(savedText.value.trim()) && (
                  <div className="day-life__journal">
                    <span>{t('today.journal')}</span>
                    <p className="day-life__past-text">{savedText.value}</p>
                  </div>
                )}
                {Boolean(tasks.value.length) && (
                  <div className="day-life__tasks">
                    <h3>
                      {t('dayLife.tasks')}{' '}
                      <small>
                        {doneCount.value}/{tasks.value.length}
                      </small>
                    </h3>
                    <ul>
                      {each(tasks.value, (task) => (
                        <li key={`${task.id}-${task.occurrenceDate}`}>
                          <span
                            aria-hidden="true"
                            className={cx('day-life__check', { 'is-done': task.completed })}
                          >
                            {Boolean(task.completed) && <Icon name="success" />}
                          </span>
                          <span className={cx({ 'is-done': task.completed })}>
                            {task.title}{' '}
                            <small className="visually-hidden">
                              {t(task.completed ? 'dayLife.taskDone' : 'dayLife.taskNotDone')}
                            </small>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <div role="group" aria-label={t('today.mood')} className="day-life__moods">
              {each(MOODS, (option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={mood.value === option.value}
                  onClick={() => chooseMood(option.value)}
                  className={cx('day-life__mood', { 'is-active': mood.value === option.value })}
                >
                  <span aria-hidden="true">{option.emoji}</span>
                  <small>{t(`today.moods.${option.value}`)}</small>
                </button>
              ))}
            </div>
            <label className="day-life__journal">
              <span>{t('today.journal')}</span>
              <textarea
                value={journalText.value ?? ''}
                onChange={(event) => {
                  journalText.value = event.target.value
                }}
                rows={3}
                maxLength={2000}
                placeholder={t('today.journalPlaceholder')}
              />
            </label>
            <div className="day-life__journal-foot">
              <small>
                {dirty.value ? t('common.unsaved') : savedText.value ? t('common.saved') : ''}
              </small>
              <Button
                size="small"
                type="primary"
                plain={!dirty.value}
                disabled={!dirty.value}
                loading={savingJournal.value}
                onClick={save}
              >
                {t('dayLife.saveJournal')}
              </Button>
            </div>
            <div className="day-life__tasks">
              <h3>
                {t('dayLife.tasks')}{' '}
                {Boolean(tasks.value.length) && (
                  <small>
                    {doneCount.value}/{tasks.value.length}
                  </small>
                )}
              </h3>
              {tasks.value.length ? (
                <ul>
                  {each(tasks.value, (task) => (
                    <li key={`${task.id}-${task.occurrenceDate}`}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={task.completed}
                        aria-label={t(task.completed ? 'today.untoggleTask' : 'today.toggleTask', {
                          title: task.title,
                        })}
                        onClick={() => toggle(task)}
                        className={cx('day-life__check', { 'is-done': task.completed })}
                      >
                        {Boolean(task.completed) && <Icon name="success" aria-hidden="true" />}
                      </button>
                      <span className={cx({ 'is-done': task.completed })}>
                        {task.title}{' '}
                        {Boolean(task.repeatType && task.repeatType !== 'NONE') && (
                          <small>{t(`today.repeats.${task.repeatType}`)}</small>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="day-life__empty">{t('dayLife.noTasks')}</p>
              )}
              <form onSubmit={prevent(quickAdd)} className="day-life__add">
                <input
                  value={quickTitle.value ?? ''}
                  onChange={(event) => {
                    quickTitle.value = event.target.value
                  }}
                  type="text"
                  maxLength={80}
                  enterKeyHint="done"
                  placeholder={t('dayLife.addTaskPlaceholder')}
                  aria-label={t('dayLife.addTaskPlaceholder')}
                />
                <Button
                  nativeType="submit"
                  size="small"
                  type="primary"
                  loading={adding.value}
                  disabled={!quickTitle.value.trim()}
                >
                  {t('common.add')}
                </Button>
              </form>
            </div>
            {Boolean(quote.value) && (
              <blockquote className="day-life__quote">
                {quote.value.content}{' '}
                {Boolean(quote.value.source || quote.value.author) && (
                  <footer>—— {quote.value.source || quote.value.author}</footer>
                )}
              </blockquote>
            )}
          </>
        )}
      </section>
    )
  },
  { name: 'DayLifeCard', props: { date: undefined, today: '' } },
)
