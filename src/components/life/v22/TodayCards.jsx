import { Fragment } from 'react'
import { bind, component, each, onKey } from '../../../lib/component.js'
import { computed, nextTick, ref, unref } from '../../../lib/state.js'
import { Popup } from '../../../ui/index.js'
import { w } from './words.js'
import { HomeDisclosure } from './HomeDisclosure.jsx'
import { GoalLine } from './GoalLine.jsx'
import { TodayTasks } from './TodayTasks.jsx'
import { FuelPriceCard } from '../../FuelPriceCard.jsx'
import { Glyph } from './Glyph.jsx'
import { todayTools } from '../../../domain/todayLayout.js'
import { t } from '../../../i18n/index.js'
import './TodayCards.scoped.css'

export const TodayCards = component(
  (props, { emit, slots }) => {
    const { cards, draft, expanded, temporary, edit, cancel, move, save, reset, toggle } =
      props.layout
    const goal = computed(() => props.model.goal)
    const titles = computed(() => ({
      fuel: t('fuel.title'),
      savings: w('goal'),
      tasks: t('home.tasks'),
    }))
    const groups = computed(() => todayTools(props.model))
    const trigger = ref(null)
    function openEditor(event) {
      trigger.value = event.currentTarget
      edit()
    }
    function restoreFocus() {
      if (trigger.value?.isConnected) trigger.value.focus({ preventScroll: true })
    }
    function openTool(tool) {
      if (tool.action) emit('action', tool.action)
      else emit('action', 'stats', tool.id)
    }
    const sheet = ref(null)
    function focusEditor() {
      nextTick(() => sheet.value?.focus({ preventScroll: true }))
    }

    return () => (
      <>
        <div className="today-toolbar">
          {slots.default?.()}
          <button type="button" onClick={openEditor} className="et-link edit-home">
            <Glyph name="editHome" size={17} />
            {t('home.edit')}
          </button>
        </div>
        {Boolean(unref(temporary)) && (
          <p role="status" className="et-note">
            {t('home.temporary')}
          </p>
        )}
        {each(unref(cards), (card) => (
          <Fragment key={card.id}>
            {card.id === 'fuel' ? (
              <FuelPriceCard
                home
                data-today="fuel"
                now={props.model.now}
                historical={props.model.date !== props.model.today}
                preview={props.preview}
                expanded={card.expanded}
                hidden={props.model.hidden}
                onToggle={() => unref(toggle)(card.id)}
              />
            ) : card.id === 'savings' ? (
              <HomeDisclosure
                data-today="savings"
                title={w('goal')}
                icon="goal"
                expanded={card.expanded}
                onToggle={() => unref(toggle)(card.id)}
                slots={{
                  summary: () =>
                    goal.value.target ? (
                      <>
                        <span className="goal-label">
                          <span>{props.model.hidden ? w('private') : goal.value.name}</span>
                          <b>
                            {props.model.hidden
                              ? '••'
                              : goal.value.percent == null
                                ? '—'
                                : goal.value.percent + '%'}
                          </b>
                        </span>
                        {Boolean(!props.model.hidden && goal.value.percent != null) && (
                          <span aria-hidden="true" className="et-track">
                            <i style={{ width: Math.min(100, goal.value.percent) + '%' }} />
                          </span>
                        )}
                      </>
                    ) : (
                      <>{t('home.setGoal')}</>
                    ),
                }}
              >
                <GoalLine
                  goal={goal.value}
                  money={props.money}
                  hidden={props.model.hidden}
                  embedded
                  onOpen={() => emit('action', 'goals')}
                />
              </HomeDisclosure>
            ) : card.id === 'tasks' ? (
              <TodayTasks
                data-today="tasks"
                home
                key={props.model.date + '-' + props.model.refreshTasks}
                date={props.model.date}
                today={props.model.today}
                mood={props.model.journal?.mood}
                preview={props.preview}
                expanded={card.expanded}
                onToggle={() => unref(toggle)(card.id)}
                onOpen={() => emit('action', 'diary')}
                onChanged={() => emit('action', 'refresh-month')}
              />
            ) : null}
          </Fragment>
        ))}
        <HomeDisclosure
          title={t('home.tools')}
          icon="tools"
          data-today="tools"
          expanded={unref(expanded)('tools')}
          onToggle={() => unref(toggle)('tools')}
          slots={{
            action: () => (
              <button type="button" onClick={openEditor} className="et-link">
                {t('home.edit')}
              </button>
            ),
          }}
        >
          {each(groups.value, (group) => (
            <section key={group.label} className="tool-group">
              <h3>{t('home.' + group.label)}</h3>
              <div className="links">
                {each(group.items, (tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    data-tool={tool.id}
                    onClick={() => openTool(tool)}
                  >
                    {tool.label ? w(tool.label) : t('customize.modules.' + tool.id)}
                    <Glyph name="right" size={14} />
                  </button>
                ))}
              </div>
            </section>
          ))}
        </HomeDisclosure>
        {!props.preview && (
          <Popup
            position="bottom"
            teleport="body"
            show={!!unref(draft)}
            aria-label={t('home.edit')}
            onUpdateShow={(event) => !event && unref(cancel)()}
            onOpened={focusEditor}
            onClosed={restoreFocus}
            className="et-popup"
          >
            {Boolean(unref(draft)) && (
              <div
                data-sheet="home"
                onKeyDown={onKey('Escape', unref(cancel))}
                className="et-sheet et-stack"
              >
                <header className="et-sheet-title">
                  <h2 ref={bind(sheet)} tabIndex={-1}>
                    {t('home.edit')}
                  </h2>
                  <button
                    type="button"
                    aria-label={w('close')}
                    onClick={unref(cancel)}
                    className="et-square"
                  >
                    <Glyph name="close" />
                  </button>
                </header>
                <p className="et-note">{t('home.device')}</p>
                {each(unref(draft), (row, index) => (
                  <div key={row.id} data-card={row.id} className="edit-card">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={row.visible}
                      onClick={() => {
                        row.visible = !row.visible
                      }}
                      className="visibility"
                    >
                      <span aria-hidden="true" className="switch" />
                      {titles.value[row.id]}
                    </button>
                    <button
                      type="button"
                      disabled={!index}
                      aria-label={t('customize.moveUp', { name: titles.value[row.id] })}
                      onClick={() => unref(move)(index, -1)}
                      className="et-square"
                    >
                      <Glyph name="right" size={20} className="up" />
                    </button>
                    <button
                      type="button"
                      disabled={index === unref(draft).length - 1}
                      aria-label={t('customize.moveDown', { name: titles.value[row.id] })}
                      onClick={() => unref(move)(index, 1)}
                      className="et-square"
                    >
                      <Glyph name="right" size={20} className="down" />
                    </button>
                  </div>
                ))}
                <button type="button" onClick={unref(reset)} className="et-link">
                  {t('customize.reset')}
                </button>
                <div className="et-actions">
                  <button type="button" onClick={unref(cancel)} className="et-secondary">
                    {w('cancel')}
                  </button>
                  <button type="button" onClick={unref(save)} className="et-primary">
                    {w('save')}
                  </button>
                </div>
              </div>
            )}
          </Popup>
        )}
      </>
    )
  },
  {
    name: 'TodayCards',
    props: { model: undefined, layout: undefined, money: undefined, preview: false },
  },
)
