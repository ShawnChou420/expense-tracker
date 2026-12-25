import { component, cx, each } from '../lib/component.js'
import { computed, ref, watch } from '../lib/state.js'
import {
  ActionSheet,
  Button,
  Cell,
  CellGroup,
  Checkbox,
  Field,
  Icon,
  Popup,
  Radio,
  RadioGroup,
  Stepper,
  Switch,
  showToast,
} from '../ui/index.js'
import { LEAVE_TYPES, getLeaveType } from '../domain/leaveTypes.js'
import {
  MAX_HISTORY_DAYS,
  createHistoryDrafts,
  editHistoryDrafts,
  historyDraftsToRecords,
  summarizeHistoryDrafts,
  validateHistoryRange,
} from '../domain/historyImport.js'
import { formatHours } from '../domain/home.js'
import './HistoryImportWizard.scoped.css'

export const HistoryImportWizard = component(
  (props, { emit }) => {
    // 補登歷史班表：選期間 → 預覽 → 修正請假與異常班次 → 確認保存。
    // 依既有的班別、每週排班與 Smoko 設定產生草稿；已有紀錄的日期一律不動，使用者確認後才保存。

    const STEPS = ['選擇期間', '預覽班表', '修正請假', '確認保存']
    const step = ref(0)
    const start = ref('')
    const end = ref('')
    const drafts = ref(/** @type {import('../domain/historyImport.js').HistoryDraft[]} */ ([]))
    const skippedExisting = ref(0)
    const selected = ref(/** @type {string[]} */ ([]))
    const saving = ref(false)
    const savedCount = ref(0)

    watch(
      () => props.show,
      (show) => {
        if (!show) return
        step.value = 0
        start.value = props.defaultStart || props.today
        end.value = props.today
        drafts.value = []
        selected.value = []
        savedCount.value = 0
      },
      { immediate: true },
    )

    const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']
    const dayLabel = (/** @type {string} */ date) => {
      const [y, m, d] = date.split('-').map(Number)
      return `${m}/${d}（${WEEKDAYS[new Date(y, m - 1, d).getDay()]}）`
    }

    // 每一個上班草稿用既有薪資計算試算，顯示工時與 Smoko
    const preview = computed(() => {
      const map = new Map()
      for (const draft of drafts.value) {
        if (draft.kind === 'work') map.set(draft.date, props.buildWork(draft, 0))
      }
      return map
    })
    const summary = computed(() => summarizeHistoryDrafts(drafts.value))
    const invalidCount = computed(
      () =>
        drafts.value.filter((draft) => draft.kind === 'work' && !preview.value.get(draft.date))
          .length,
    )
    const totalHours = computed(() =>
      [...preview.value.values()].reduce((sum, record) => sum + (record?.paidMinutes || 0), 0),
    )

    /** 依月份分組，長清單比較好找 */
    const groups = computed(() => {
      const result = []
      for (const draft of drafts.value) {
        const month = draft.date.slice(0, 7)
        let group = result.at(-1)
        if (!group || group.month !== month) {
          group = {
            month,
            label: `${Number(month.slice(0, 4))} 年 ${Number(month.slice(5))} 月`,
            items: [],
          }
          result.push(group)
        }
        group.items.push(draft)
      }
      return result
    })

    function rowDetail(draft) {
      if (draft.kind === 'rest') return '休息日（不保存）'
      if (draft.kind === 'leave') {
        const type = getLeaveType(draft.leaveType)
        return `${type?.label ?? '請假'}（無薪）`
      }
      const record = preview.value.get(draft.date)
      if (!record) return `${draft.startTime || '--'}–${draft.endTime || '--'} · 時間不完整`
      const smoko = draft.smokoMode === 'MANUAL' ? '手動' : '自動'
      return `${draft.startTime}–${draft.endTime} · ${formatHours(record.paidMinutes)} · Smoko ${record.smokoCount} 次（${smoko}）${draft.isCleaningDay ? ' · 清潔日' : ''}`
    }

    function goPreview() {
      const error = validateHistoryRange({ start: start.value, end: end.value, today: props.today })
      if (error) return showToast(error)
      const result = createHistoryDrafts({
        records: props.records,
        profile: props.profile,
        start: start.value,
        end: end.value,
      })
      drafts.value = result.drafts
      skippedExisting.value = result.skippedExisting
      selected.value = []
      step.value = 1
    }

    // --- 修正：多選後一次修改 ---
    const isSelected = (date) => selected.value.includes(date)
    function toggleSelect(date) {
      selected.value = isSelected(date)
        ? selected.value.filter((item) => item !== date)
        : [...selected.value, date]
    }
    function selectAllWork() {
      selected.value = drafts.value
        .filter((draft) => draft.kind === 'work')
        .map((draft) => draft.date)
    }

    const actionsOpen = ref(false)
    const bulkActions = [
      ...LEAVE_TYPES.map((type) => ({
        name: `設為${type.label}`,
        patch: { kind: 'leave', leaveType: type.id },
      })),
      { name: '恢復上班（依排班）', patch: { kind: 'work' } },
      { name: '修改上下班時間與 Smoko', edit: true },
    ]
    function onBulkAction(action) {
      actionsOpen.value = false
      if (action.edit) return openEditor(selected.value)
      drafts.value = editHistoryDrafts(drafts.value, selected.value, action.patch, props.profile)
      showToast(`已修改 ${selected.value.length} 天`)
      selected.value = []
    }

    // --- 單日／多日編輯 ---
    const editorOpen = ref(false)
    const editorDates = ref(/** @type {string[]} */ ([]))
    const editor = ref({
      kind: 'work',
      leaveType: 'HOLIDAY',
      startTime: '',
      endTime: '',
      smokoMode: 'AUTO',
      smokoCount: 0,
      isCleaningDay: false,
    })
    const editorTitle = computed(() =>
      editorDates.value.length === 1
        ? dayLabel(editorDates.value[0])
        : `${editorDates.value.length} 天一起修改`,
    )
    const editorTemplate = computed(() => {
      const draft = drafts.value.find((item) => item.date === editorDates.value[0])
      return props.profile.shiftTemplates.find((item) => item.id === draft?.templateId) ?? null
    })

    function openEditor(dates) {
      if (!dates.length) return
      const first = drafts.value.find((draft) => draft.date === dates[0])
      editorDates.value = [...dates]
      editor.value = {
        kind: first.kind === 'rest' ? 'work' : first.kind,
        leaveType: first.leaveType || 'HOLIDAY',
        startTime: first.startTime,
        endTime: first.endTime,
        smokoMode: first.smokoMode,
        smokoCount: first.smokoCount ?? preview.value.get(first.date)?.smokoCount ?? 0,
        isCleaningDay: first.isCleaningDay,
      }
      editorOpen.value = true
    }

    function applyEditor() {
      const dates = editorDates.value
      const value = editor.value
      let next = drafts.value
      if (value.kind === 'leave') {
        next = editHistoryDrafts(
          next,
          dates,
          { kind: 'leave', leaveType: value.leaveType },
          props.profile,
        )
      } else if (value.kind === 'rest') {
        next = editHistoryDrafts(next, dates, { kind: 'rest' }, props.profile)
      } else {
        next = editHistoryDrafts(next, dates, { kind: 'work' }, props.profile)
        if (
          dates.length === 1 &&
          value.isCleaningDay !== drafts.value.find((d) => d.date === dates[0])?.isCleaningDay
        ) {
          next = editHistoryDrafts(
            next,
            dates,
            { isCleaningDay: value.isCleaningDay },
            props.profile,
          )
        }
        if (value.startTime && value.endTime) {
          next = editHistoryDrafts(
            next,
            dates,
            { startTime: value.startTime, endTime: value.endTime },
            props.profile,
          )
        }
        next = editHistoryDrafts(
          next,
          dates,
          { smokoMode: value.smokoMode, smokoCount: value.smokoCount },
          props.profile,
        )
      }
      drafts.value = next
      editorOpen.value = false
      selected.value = []
    }

    function toggleEditorCleaning(value) {
      editor.value.isCleaningDay = value
      const template = editorTemplate.value
      if (!template) return
      if (value && template.cleaningStartTime && template.cleaningEndTime) {
        editor.value.startTime = template.cleaningStartTime
        editor.value.endTime = template.cleaningEndTime
      } else if (!value) {
        editor.value.startTime = template.startTime
        editor.value.endTime = template.endTime
      }
    }

    // --- 保存 ---
    async function confirmSave() {
      if (invalidCount.value)
        return showToast(`還有 ${invalidCount.value} 天的時間不完整，請先修正`)
      const { records, invalid } = historyDraftsToRecords(drafts.value, {
        records: props.records,
        buildWork: props.buildWork,
        nextId: props.nextId,
      })
      if (invalid) return showToast(`還有 ${invalid} 天無法計算，請檢查上下班時間`)
      if (!records.length) return showToast('沒有需要保存的紀錄')
      saving.value = true
      try {
        savedCount.value = await props.submit(records)
        step.value = 4
      } catch (error) {
        showToast(error?.message || '保存失敗，請稍後再試')
      } finally {
        saving.value = false
      }
    }

    function close() {
      emit('update:show', false)
    }

    return () => (
      <Popup
        show={props.show}
        position="right"
        safeAreaInsetBottom
        closeOnClickOverlay={step.value === 0 || step.value === 4}
        onUpdateShow={(event) => emit('update:show', event)}
        className="history-wizard full-page-popup"
      >
        <div className="history-wizard__panel">
          <header className="history-wizard__header full-page__header">
            <div>
              <p className="history-wizard__eyebrow">補登歷史工作</p>
              <h2>{step.value < 4 ? STEPS[step.value] : '已保存'}</h2>
            </div>
            <button
              type="button"
              aria-label="返回"
              onClick={close}
              className="history-wizard__close full-page__back"
            >
              <Icon name="arrow-left" />
            </button>
          </header>
          {step.value < 4 && (
            <ol aria-label="步驟" className="history-steps">
              {each(STEPS, (label, index) => (
                <li
                  key={label}
                  className={cx({
                    'is-done': index < step.value,
                    'is-current': index === step.value,
                  })}
                >
                  <span>{index + 1}</span>
                  {label}
                </li>
              ))}
            </ol>
          )}
          {/* Step 1：期間 */}
          {step.value === 0 ? (
            <section className="history-wizard__content">
              <p className="history-note">
                依你的班別、每週排班與 Smoko 設定產生班表草稿。已經有紀錄的日期不會被覆蓋。
              </p>
              <CellGroup inset>
                <Field
                  modelValue={start.value}
                  onUpdateModelValue={(value) => {
                    start.value = value
                  }}
                  type="date"
                  label="開始日期"
                  max={props.today}
                />
                <Field
                  modelValue={end.value}
                  onUpdateModelValue={(value) => {
                    end.value = value
                  }}
                  type="date"
                  label="結束日期"
                  max={props.today}
                />
              </CellGroup>
              <p className="history-note">結束日期預設為今天；一次最多 {MAX_HISTORY_DAYS} 天。</p>
            </section>
          ) : step.value === 1 || step.value === 2 ? (
            <section className="history-wizard__content">
              <div className="history-summary">
                <div>
                  <strong>{summary.value.work}</strong>
                  <span>上班</span>
                </div>
                <div>
                  <strong>{summary.value.leave}</strong>
                  <span>請假</span>
                </div>
                <div>
                  <strong>{summary.value.rest}</strong>
                  <span>休息</span>
                </div>
                <div>
                  <strong>{skippedExisting.value}</strong>
                  <span>已有紀錄略過</span>
                </div>
              </div>
              {step.value === 1 ? (
                <p className="history-note">
                  共 {formatHours(totalHours.value)}。這些只是草稿，下一步可以把請假、Holiday
                  或時間不同的日子改掉。
                </p>
              ) : (
                <p className="history-note">
                  勾選多天後一次修改，或點一天單獨調整上下班時間、Smoko 與狀態。
                </p>
              )}
              {Boolean(invalidCount.value) && (
                <p className="history-warning">{invalidCount.value} 天的時間不完整，請修正。</p>
              )}
              {step.value === 2 && (
                <div className="history-select-bar">
                  <Button size="small" plain type="primary" onClick={selectAllWork}>
                    選取所有上班日
                  </Button>
                  {Boolean(selected.value.length) && (
                    <Button
                      size="small"
                      plain
                      onClick={() => {
                        selected.value = []
                      }}
                    >
                      清除選取
                    </Button>
                  )}
                </div>
              )}
              {each(groups.value, (group) => (
                <div key={group.month} className="history-group">
                  <h3>{group.label}</h3>
                  {each(group.items, (draft) => (
                    <div
                      key={draft.date}
                      className={cx('history-row', [
                        `is-${draft.kind}`,
                        { 'is-selected': isSelected(draft.date) },
                      ])}
                    >
                      {step.value === 2 && (
                        <Checkbox
                          modelValue={isSelected(draft.date)}
                          aria-label={`選取 ${draft.date}`}
                          onUpdateModelValue={() => toggleSelect(draft.date)}
                          className="history-row__check"
                        />
                      )}
                      <button
                        type="button"
                        disabled={step.value !== 2}
                        onClick={() => openEditor([draft.date])}
                        className="history-row__body"
                      >
                        <strong>{dayLabel(draft.date)}</strong>
                        <span>{rowDetail(draft)}</span>
                      </button>
                      <span className="history-row__tag">
                        {draft.kind === 'work'
                          ? draft.shiftName
                          : draft.kind === 'leave'
                            ? '請假'
                            : '休息'}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
              {!drafts.value.length && (
                <p className="history-note">這段期間的日期都已經有紀錄，不需要補登。</p>
              )}
            </section>
          ) : step.value === 3 ? (
            <section className="history-wizard__content">
              <div className="history-summary">
                <div>
                  <strong>{summary.value.work}</strong>
                  <span>上班</span>
                </div>
                <div>
                  <strong>{summary.value.leave}</strong>
                  <span>請假</span>
                </div>
                <div>
                  <strong>{formatHours(totalHours.value).replace(' 小時', '')}</strong>
                  <span>小時</span>
                </div>
              </div>
              <ul className="history-confirm">
                <li>
                  只會新增 {start.value} 至 {end.value} 之間還沒有紀錄的日期；休息日不保存。
                </li>
                <li>這些紀錄會標示為「使用者補登」，之後仍可在班表逐日修改。</li>
                <li>確認班表不代表雇主或 Home Affairs 已認定這些工作符合指定工作。</li>
                <li>不需要上傳過去所有薪資單；之後匯入的薪資單會自動拿來比對。</li>
              </ul>
            </section>
          ) : (
            <section className="history-wizard__content history-done">
              <Icon name="passed" className="history-done__icon" />
              <p>已保存 {savedCount.value} 筆補登紀錄。</p>
              <Button block type="primary" onClick={() => emit('view-progress')}>
                查看集簽進度
              </Button>
            </section>
          )}
          {step.value < 4 && (
            <footer className="history-wizard__footer">
              {step.value === 2 && selected.value.length ? (
                <>
                  <Button
                    plain
                    onClick={() => openEditor(selected.value)}
                    className="history-wizard__secondary"
                  >
                    修改時間
                  </Button>
                  <Button
                    type="primary"
                    onClick={() => {
                      actionsOpen.value = true
                    }}
                    className="history-wizard__primary"
                  >
                    已選 {selected.value.length} 天：設為…
                  </Button>
                </>
              ) : (
                <>
                  {step.value > 0 && (
                    <Button
                      plain
                      onClick={() => {
                        step.value -= 1
                      }}
                      className="history-wizard__secondary"
                    >
                      上一步
                    </Button>
                  )}
                  {step.value === 0 ? (
                    <Button type="primary" onClick={goPreview} className="history-wizard__primary">
                      產生班表草稿
                    </Button>
                  ) : step.value < 3 ? (
                    <Button
                      type="primary"
                      disabled={!drafts.value.length}
                      onClick={() => {
                        step.value += 1
                      }}
                      className="history-wizard__primary"
                    >
                      {step.value === 1 ? '下一步：修正請假' : '下一步：確認'}
                    </Button>
                  ) : (
                    <Button
                      type="primary"
                      loading={saving.value}
                      onClick={confirmSave}
                      className="history-wizard__primary"
                    >
                      確認保存
                    </Button>
                  )}
                </>
              )}
            </footer>
          )}
        </div>
        <ActionSheet
          show={actionsOpen.value}
          onUpdateShow={(value) => {
            actionsOpen.value = value
          }}
          actions={bulkActions}
          cancelText="取消"
          description={`已選 ${selected.value.length} 天`}
          closeOnClickAction
          onSelect={onBulkAction}
        />
        <Popup
          show={editorOpen.value}
          onUpdateShow={(value) => {
            editorOpen.value = value
          }}
          position="bottom"
          round
          safeAreaInsetBottom
          className="history-editor"
        >
          <div className="history-editor__body">
            <h3>{editorTitle.value}</h3>
            <RadioGroup
              modelValue={editor.value.kind}
              onUpdateModelValue={(value) => {
                editor.value.kind = value
              }}
              direction="horizontal"
              className="history-editor__kind"
            >
              {(group) => (
                <>
                  <Radio group={group} name="work">
                    上班
                  </Radio>
                  <Radio group={group} name="leave">
                    請假
                  </Radio>
                  <Radio group={group} name="rest">
                    休息日
                  </Radio>
                </>
              )}
            </RadioGroup>
            {editor.value.kind === 'work' ? (
              <>
                <CellGroup inset>
                  <Field
                    modelValue={editor.value.startTime}
                    onUpdateModelValue={(value) => {
                      editor.value.startTime = value
                    }}
                    type="time"
                    label="上班"
                  />
                  <Field
                    modelValue={editor.value.endTime}
                    onUpdateModelValue={(value) => {
                      editor.value.endTime = value
                    }}
                    type="time"
                    label="下班"
                  />
                  {Boolean(
                    editorDates.value.length === 1 && editorTemplate.value?.cleaningStartTime,
                  ) && (
                    <Cell
                      center
                      title="清潔日"
                      slots={{
                        'right-icon': () => (
                          <Switch
                            modelValue={editor.value.isCleaningDay}
                            size="22px"
                            onUpdateModelValue={toggleEditorCleaning}
                          />
                        ),
                      }}
                    />
                  )}
                  <Cell
                    center
                    title="Smoko"
                    slots={{
                      'right-icon': () => (
                        <RadioGroup
                          modelValue={editor.value.smokoMode}
                          onUpdateModelValue={(value) => {
                            editor.value.smokoMode = value
                          }}
                          direction="horizontal"
                        >
                          {(group) => (
                            <>
                              <Radio group={group} name="AUTO">
                                自動
                              </Radio>
                              <Radio group={group} name="MANUAL">
                                手動
                              </Radio>
                            </>
                          )}
                        </RadioGroup>
                      ),
                    }}
                  />
                  {editor.value.smokoMode === 'MANUAL' && (
                    <Cell
                      center
                      title="Smoko 次數"
                      slots={{
                        'right-icon': () => (
                          <Stepper
                            modelValue={editor.value.smokoCount}
                            onUpdateModelValue={(value) => {
                              editor.value.smokoCount = value
                            }}
                            min="0"
                            max="6"
                            integer
                          />
                        ),
                      }}
                    />
                  )}
                </CellGroup>
                <p className="history-note">結束時間早於開始時間會視為跨午夜，記在上班當天。</p>
              </>
            ) : editor.value.kind === 'leave' ? (
              <>
                <RadioGroup
                  modelValue={editor.value.leaveType}
                  onUpdateModelValue={(value) => {
                    editor.value.leaveType = value
                  }}
                  className="history-editor__types"
                >
                  {(group) => (
                    <>
                      {each(LEAVE_TYPES, (type) => (
                        <Radio group={group} key={type.id} name={type.id}>
                          {type.label}
                        </Radio>
                      ))}
                    </>
                  )}
                </RadioGroup>
                <p className="history-note">請假一律無薪，不產生工時，也不計入集簽工作天。</p>
              </>
            ) : null}
            <Button block type="primary" onClick={applyEditor} className="history-wizard__primary">
              套用
            </Button>
          </div>
        </Popup>
      </Popup>
    )
  },
  {
    name: 'HistoryImportWizard',
    props: {
      show: false,
      records: undefined,
      profile: undefined,
      buildWork: undefined,
      nextId: undefined,
      defaultStart: '',
      today: undefined,
      submit: undefined,
    },
  },
)
