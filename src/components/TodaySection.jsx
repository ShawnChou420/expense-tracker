import { component, cx, each, prevent } from '../lib/component.js'
import { computed, ref, watch } from '../lib/state.js'
import { Button, Field, Icon, Popup, Skeleton, showConfirmDialog, showToast } from '../ui/index.js'
import { formatDateLabel } from '../i18n/format.js'
import { todayRepository } from '../repositories/todayRepository.js'
import { authToken } from '../services/authSession.js'
import { MOODS, REPEAT_OPTIONS, addDays, getTaskProgress } from '../domain/today.js'
import { t, currentLocale } from '../i18n/index.js'
import './TodaySection.scoped.css'

export const TodaySection = component(
  (props, { expose }) => {
    // 首頁「今天」：今日待辦、給今天的你一句話、心情與備註。
    // 會員資料存在資料庫（一次 /api/today 取回）；小語載入失敗不影響其他卡片。

    const partStyle = (/** @type {'tasks' | 'quote' | 'mood'} */ part) => ({
      order: props.parts[part]?.order ?? 0,
    })

    const loading = ref(true)
    const loadError = ref('')
    const tasks = ref([])
    const overdue = ref([])
    const quote = ref(null)
    const quoteFailed = ref(false)
    const refreshing = ref(false)

    const progress = computed(() => getTaskProgress(tasks.value))
    const isMember = computed(() => Boolean(authToken.value))
    // 澳洲英文小句子的翻譯與用法說明是繁體中文，只在中文介面顯示；其他語系只顯示英文句子
    const showQuoteHelp = computed(() => String(currentLocale()).startsWith('zh'))

    // 每次載入的序號：登入狀態或日期在載入途中改變時，只採用最後一次的結果（避免舊請求的錯誤蓋掉新結果）
    let loadSeq = 0

    async function load() {
      const seq = ++loadSeq
      loading.value = true
      loadError.value = ''
      try {
        const data = await todayRepository.load(props.today)
        if (seq !== loadSeq) return
        tasks.value = data.tasks || []
        overdue.value = data.overdue || []
        quote.value = data.quote
        quoteFailed.value = !data.quote
        applyJournal(data.journal)
      } catch (error) {
        if (seq !== loadSeq) return
        loadError.value = error.message || t('today.loadFailedShort')
      } finally {
        if (seq === loadSeq) loading.value = false
      }
    }

    async function reloadTasks() {
      const [list, pending] = await Promise.all([
        todayRepository.tasksFor(props.today),
        todayRepository.overdueFor(props.today),
      ])
      tasks.value = list
      overdue.value = pending
    }

    // --- 待辦 ---
    const quickTitle = ref('')
    const adding = ref(false)

    async function quickAdd() {
      const title = quickTitle.value.trim()
      if (!title || adding.value) return
      adding.value = true
      try {
        const task = await todayRepository.createTask({
          title,
          taskDate: props.today,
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

    async function toggle(task) {
      const completed = !task.completed
      task.completed = completed // 先更新畫面，失敗再還原
      try {
        await todayRepository.updateTask(task.id, {
          completed,
          occurrenceDate: task.occurrenceDate || props.today,
        })
      } catch (error) {
        task.completed = !completed
        showToast(error.message)
      }
    }

    const editor = ref({
      show: false,
      id: null,
      title: '',
      description: '',
      taskDate: '',
      repeatType: 'NONE',
      saving: false,
    })

    function openEditor(task = null) {
      editor.value = {
        show: true,
        id: task?.id ?? null,
        title: task?.title ?? '',
        description: task?.description ?? '',
        taskDate: task?.taskDate ?? props.today,
        repeatType: task?.repeatType ?? 'NONE',
        saving: false,
      }
    }

    async function saveEditor() {
      const form = editor.value
      if (!form.title.trim()) {
        showToast(t('today.enterTask'))
        return
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(form.taskDate)) {
        showToast(t('today.chooseDate'))
        return
      }
      form.saving = true
      const body = {
        title: form.title.trim(),
        description: form.description.trim(),
        taskDate: form.taskDate,
        repeatType: form.repeatType,
      }
      try {
        if (form.id === null) await todayRepository.createTask(body)
        else await todayRepository.updateTask(form.id, body)
        form.show = false
        await reloadTasks()
        showToast(form.id === null ? t('today.added') : t('common.saved'))
      } catch (error) {
        showToast(error.message)
      } finally {
        form.saving = false
      }
    }

    async function removeTask(task) {
      try {
        await showConfirmDialog({
          title: t('today.deleteTaskTitle'),
          message:
            task.repeatType && task.repeatType !== 'NONE'
              ? t('today.deleteRepeatMessage', { title: task.title })
              : t('today.deleteTaskMessage', { title: task.title }),
        })
      } catch {
        return
      }
      try {
        await todayRepository.removeTask(task.id)
        editor.value.show = false
        await reloadTasks()
      } catch (error) {
        showToast(error.message)
      }
    }

    // 之前沒完成的事：使用者自己決定，不自動改日期或刪除
    const showOverdue = ref(false)

    async function completeOverdue(task) {
      try {
        await todayRepository.updateTask(task.id, { completed: true })
        overdue.value = overdue.value.filter((item) => item.id !== task.id)
      } catch (error) {
        showToast(error.message)
      }
    }

    async function postponeOverdue(task) {
      try {
        await todayRepository.updateTask(task.id, { taskDate: props.today })
        await reloadTasks()
        showToast(t('today.movedToToday'))
      } catch (error) {
        showToast(error.message)
      }
    }

    function keepOverdue(task) {
      // 保留原日期：只是這次先不處理，資料不變
      overdue.value = overdue.value.filter((item) => item.id !== task.id)
      if (overdue.value.length === 0) showOverdue.value = false
    }

    // --- 每日小語 ---
    async function refreshQuote() {
      if (refreshing.value) return
      refreshing.value = true
      try {
        quote.value = await todayRepository.refreshQuote(props.today)
        quoteFailed.value = false
      } catch (error) {
        showToast(error.message)
      } finally {
        refreshing.value = false
      }
    }

    async function retryQuote() {
      await load()
    }

    // --- 心情與備註 ---
    const journalDate = ref(props.today)
    const journalText = ref('')
    const savedText = ref('')
    const mood = ref(null)
    const journalState = ref('idle') // idle | saving | saved | failed
    const savedAt = ref('')
    const journalLoading = ref(false)
    const dirty = computed(() => journalText.value !== savedText.value)
    const isJournalToday = computed(() => journalDate.value === props.today)

    function applyJournal(journal) {
      journalText.value = journal?.content ?? ''
      savedText.value = journalText.value
      mood.value = journal?.mood ?? null
      journalState.value = journal?.saved ? 'saved' : 'idle'
      savedAt.value = journal?.updatedAt ? formatTime(journal.updatedAt) : ''
    }

    function formatTime(iso) {
      const date = new Date(iso)
      return Number.isNaN(date.getTime())
        ? ''
        : `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
    }

    async function moveJournal(days) {
      if (dirty.value) {
        try {
          await showConfirmDialog({
            title: t('today.unsavedTitle'),
            message: t('today.unsavedSwitchDate'),
          })
        } catch {
          return
        }
      }
      const next = addDays(journalDate.value, days)
      if (next > props.today) return
      journalLoading.value = true
      try {
        applyJournal(await todayRepository.journalFor(next))
        journalDate.value = next
      } catch (error) {
        showToast(error.message)
      } finally {
        journalLoading.value = false
      }
    }

    async function chooseMood(value) {
      const previous = mood.value
      const next = previous === value ? null : value // 再點一次取消
      mood.value = next
      try {
        const saved = await todayRepository.saveJournal(journalDate.value, { mood: next })
        savedAt.value = saved?.updatedAt ? formatTime(saved.updatedAt) : savedAt.value
      } catch (error) {
        mood.value = previous
        showToast(error.message)
      }
    }

    async function saveJournal() {
      if (journalState.value === 'saving') return
      journalState.value = 'saving'
      const content = journalText.value
      try {
        const saved = await todayRepository.saveJournal(journalDate.value, { content })
        savedText.value = content
        savedAt.value = saved?.updatedAt ? formatTime(saved.updatedAt) : ''
        journalState.value = 'saved'
        showToast(t('today.noteSaved'))
      } catch (error) {
        // 內容保留在輸入框，不會消失
        journalState.value = 'failed'
        showToast(error.message || t('today.saveFailed'))
      }
    }

    const journalStatus = computed(() => {
      if (journalState.value === 'saving') return t('common.saving')
      if (journalState.value === 'failed') return t('today.saveFailedRetry')
      if (dirty.value) return t('common.unsaved')
      if (journalState.value === 'saved')
        return savedAt.value ? t('today.savedAt', { time: savedAt.value }) : t('common.saved')
      return isMember.value ? t('today.privateNote') : t('today.guestTemporary')
    })

    watch(
      () => [props.today, authToken.value],
      () => {
        journalDate.value = props.today
        load()
      },
      { immediate: true },
    )

    expose({ reload: load })

    return () => (
      <div className="today-section">
        {/* 今日待辦 */}
        {Boolean(props.parts.tasks?.visible) && (
          <section
            data-report="today-tasks"
            aria-labelledby="today-tasks-title"
            className="today-card app-page__card"
            style={partStyle('tasks')}
          >
            <div className="today-card__head">
              <h2 id="today-tasks-title">{t('today.tasks')}</h2>
              {Boolean(!loading.value && progress.value.total > 0) && (
                <span className="today-card__count">
                  {t('today.doneOfTotal', {
                    done: progress.value.done,
                    total: progress.value.total,
                  })}
                </span>
              )}
              <button
                type="button"
                aria-label={t('today.addTaskAria')}
                onClick={() => openEditor()}
                className="today-card__icon-button"
              >
                <Icon name="plus" />
              </button>
            </div>
            {loading.value ? (
              <Skeleton row={3} />
            ) : loadError.value ? (
              <div role="alert" className="today-card__error">
                <p>{t('today.loadFailed', { error: loadError.value })}</p>
                <Button size="small" type="primary" plain onClick={load}>
                  {t('common.retry')}
                </Button>
              </div>
            ) : (
              <>
                {overdue.value.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      showOverdue.value = true
                    }}
                    className="today-overdue"
                  >
                    <Icon name="info-o" aria-hidden="true" />
                    <span>{t('today.overdueCount', { count: overdue.value.length })}</span>
                    <Icon name="arrow" aria-hidden="true" />
                  </button>
                )}
                {tasks.value.length > 0 ? (
                  <ul className="today-tasks">
                    {each(tasks.value, (task) => (
                      <li key={`${task.id}-${task.occurrenceDate}`} className="today-task">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={task.completed}
                          aria-label={t(
                            task.completed ? 'today.untoggleTask' : 'today.toggleTask',
                            { title: task.title },
                          )}
                          onClick={() => toggle(task)}
                          className={cx('today-task__check', {
                            'today-task__check--done': task.completed,
                          })}
                        >
                          {Boolean(task.completed) && <Icon name="success" aria-hidden="true" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditor(task)}
                          className={cx('today-task__title', {
                            'today-task__title--done': task.completed,
                          })}
                        >
                          {task.title}{' '}
                          {Boolean(task.repeatType && task.repeatType !== 'NONE') && (
                            <small>{t(`today.repeats.${task.repeatType}`)}</small>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="today-card__empty">{t('today.noTasks')}</p>
                )}
                <form onSubmit={prevent(quickAdd)} className="today-quick-add">
                  <input
                    value={quickTitle.value ?? ''}
                    onChange={(event) => {
                      quickTitle.value = event.target.value
                    }}
                    type="text"
                    maxLength={80}
                    enterKeyHint="done"
                    placeholder={t('today.addTaskPlaceholder')}
                    aria-label={t('today.quickAddAria')}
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
              </>
            )}
          </section>
        )}
        {/* 給今天的你，一句話 */}
        {Boolean(props.parts.quote?.visible) && (
          <section
            data-report="daily-quote"
            aria-labelledby="today-quote-title"
            className="today-quote app-page__card"
            style={partStyle('quote')}
          >
            <div className="today-card__head">
              <h2 id="today-quote-title">{t('today.quote')}</h2>
              {Boolean(isMember.value && quote.value && quote.value.refreshesLeft > 0) && (
                <button
                  type="button"
                  disabled={refreshing.value}
                  onClick={refreshQuote}
                  className="today-quote__refresh"
                >
                  <Icon name="replay" aria-hidden="true" />
                  {t('today.anotherQuote')}
                </button>
              )}
            </div>
            {loading.value ? (
              <Skeleton row={2} />
            ) : quote.value ? (
              <div className="today-quote__body">
                <blockquote lang={quote.value.language || undefined} className="today-quote__text">
                  {quote.value.content}{' '}
                  {Boolean(quote.value.source || quote.value.author) && (
                    <footer>—— {quote.value.source || quote.value.author}</footer>
                  )}
                </blockquote>
                {Boolean(showQuoteHelp.value && quote.value.translation) && (
                  <p className="today-quote__translation">{quote.value.translation}</p>
                )}
                {Boolean(showQuoteHelp.value && quote.value.note) && (
                  <p className="today-quote__note">{quote.value.note}</p>
                )}
              </div>
            ) : quoteFailed.value ? (
              <div className="today-card__error">
                <p>{t('today.quoteUnavailable')}</p>
                <Button size="small" plain type="primary" onClick={retryQuote}>
                  {t('common.retry')}
                </Button>
              </div>
            ) : null}
          </section>
        )}
        {/* 心情與備註 */}
        {Boolean(props.parts.mood?.visible) && (
          <section
            data-report="mood-journal"
            aria-labelledby="today-mood-title"
            className="today-card app-page__card"
            style={partStyle('mood')}
          >
            <div className="today-card__head">
              <h2 id="today-mood-title">
                {isJournalToday.value
                  ? t('today.moodQuestion')
                  : t('today.dayRecord', { date: formatDateLabel(journalDate.value) })}
              </h2>
              <div className="today-date-nav">
                <button
                  type="button"
                  aria-label={t('today.previousDay')}
                  onClick={() => moveJournal(-1)}
                >
                  <Icon name="arrow-left" />
                </button>
                <button
                  type="button"
                  aria-label={t('today.nextDay')}
                  disabled={isJournalToday.value}
                  onClick={() => moveJournal(1)}
                >
                  <Icon name="arrow" />
                </button>
              </div>
            </div>
            {loading.value || journalLoading.value ? (
              <Skeleton row={3} />
            ) : !loadError.value ? (
              <>
                <div role="group" aria-label={t('today.mood')} className="today-moods">
                  {each(MOODS, (option) => (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={mood.value === option.value}
                      onClick={() => chooseMood(option.value)}
                      className={cx('today-mood', {
                        'today-mood--active': mood.value === option.value,
                      })}
                    >
                      <span aria-hidden="true">{option.emoji}</span>
                      <small>{t(`today.moods.${option.value}`)}</small>
                    </button>
                  ))}
                </div>
                <label className="today-journal">
                  <span className="today-journal__label">
                    {isJournalToday.value ? t('today.todayNote') : t('common.note')}
                  </span>
                  <textarea
                    value={journalText.value ?? ''}
                    onChange={(event) => {
                      journalText.value = event.target.value
                    }}
                    rows={3}
                    maxLength={2000}
                    placeholder={t('today.journalTodayPlaceholder')}
                  />
                </label>
                <div className="today-journal__foot">
                  <small
                    aria-live="polite"
                    className={cx({
                      'today-journal__status--failed': journalState.value === 'failed',
                    })}
                  >
                    {journalStatus.value}
                  </small>
                  <Button
                    size="small"
                    type="primary"
                    plain={!dirty.value}
                    loading={journalState.value === 'saving'}
                    disabled={!dirty.value && journalState.value !== 'failed'}
                    onClick={saveJournal}
                  >
                    {t('common.save')}
                  </Button>
                </div>
              </>
            ) : null}
          </section>
        )}
        {/* 新增／編輯待辦 */}
        <Popup
          show={editor.value.show}
          onUpdateShow={(value) => {
            editor.value.show = value
          }}
          position="bottom"
          round
          teleport="body"
          safeAreaInsetBottom
          className="today-popup"
        >
          <form onSubmit={prevent(saveEditor)} className="today-editor">
            <h3>{editor.value.id === null ? t('today.newTask') : t('today.editTask')}</h3>
            <Field
              modelValue={editor.value.title}
              onUpdateModelValue={(value) => {
                editor.value.title = value
              }}
              label={t('today.taskContent')}
              maxlength="80"
              placeholder={t('today.taskPlaceholder')}
              required
            />
            <Field
              modelValue={editor.value.description}
              onUpdateModelValue={(value) => {
                editor.value.description = value
              }}
              label={t('common.note')}
              type="textarea"
              rows={2}
              autosize
              maxlength="500"
              placeholder={t('common.optional')}
            />
            <label className="today-editor__row">
              <span>{t('common.date')}</span>
              <input
                value={editor.value.taskDate ?? ''}
                onChange={(event) => {
                  editor.value.taskDate = event.target.value
                }}
                type="date"
                required
              />
            </label>
            <div className="today-editor__row">
              <span>{t('today.repeat')}</span>
              <div role="radiogroup" aria-label={t('today.repeat')} className="today-editor__chips">
                {each(REPEAT_OPTIONS, (option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={editor.value.repeatType === option.value}
                    onClick={() => {
                      editor.value.repeatType = option.value
                    }}
                    className={cx({ active: editor.value.repeatType === option.value })}
                  >
                    {t(`today.repeats.${option.value}`)}
                  </button>
                ))}
              </div>
            </div>
            {editor.value.repeatType !== 'NONE' && (
              <p className="today-editor__hint">{t('today.repeatHint')}</p>
            )}
            <div className="today-editor__actions">
              {editor.value.id !== null && (
                <Button
                  type="danger"
                  plain
                  onClick={() =>
                    removeTask({
                      id: editor.value.id,
                      title: editor.value.title,
                      repeatType: editor.value.repeatType,
                    })
                  }
                >
                  {t('common.delete')}
                </Button>
              )}
              <Button nativeType="submit" type="primary" block loading={editor.value.saving}>
                {t('common.save')}
              </Button>
            </div>
          </form>
        </Popup>
        {/* 之前未完成的事項 */}
        <Popup
          show={showOverdue.value}
          onUpdateShow={(value) => {
            showOverdue.value = value
          }}
          position="bottom"
          round
          teleport="body"
          safeAreaInsetBottom
          closeable
          className="today-popup"
        >
          <div className="today-editor">
            <h3>{t('today.overdueTitle')}</h3>
            <p className="today-editor__hint">{t('today.overdueHint')}</p>
            <ul className="today-overdue-list">
              {each(overdue.value, (task) => (
                <li key={task.id}>
                  <div>
                    <strong>{task.title}</strong>
                    <small>
                      {t('today.originalDate', { date: formatDateLabel(task.taskDate) })}
                    </small>
                  </div>
                  <div className="today-overdue-list__actions">
                    <Button size="small" type="primary" onClick={() => completeOverdue(task)}>
                      {t('common.done')}
                    </Button>
                    <Button size="small" plain type="primary" onClick={() => postponeOverdue(task)}>
                      {t('today.moveToToday')}
                    </Button>
                    <Button size="small" plain onClick={() => keepOverdue(task)}>
                      {t('today.keepDate')}
                    </Button>
                    <Button size="small" plain type="danger" onClick={() => removeTask(task)}>
                      {t('common.delete')}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </Popup>
      </div>
    )
  },
  {
    name: 'TodaySection',
    props: {
      today: undefined,
      parts: {
        tasks: { visible: true, order: 0 },
        quote: { visible: true, order: 1 },
        mood: { visible: true, order: 2 },
      },
    },
  },
)
