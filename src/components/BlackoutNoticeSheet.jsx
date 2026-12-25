import { component, each } from '../lib/component.js'
import { computed, ref, watch } from '../lib/state.js'
import { Button, CellGroup, Field, Popup, showConfirmDialog, showToast } from '../ui/index.js'
import { localizeMessage } from '../i18n/messages.js'
import {
  NOTICE_BODY_MAX,
  NOTICE_TITLE_MAX,
  normalizeBlackoutNotice,
} from '../domain/leaveBlackouts.js'
import { t } from '../i18n/index.js'
import './BlackoutNoticeSheet.scoped.css'

export const BlackoutNoticeSheet = component(
  (props, { emit }) => {
    // 禁休公告：期間＋標題（選填）＋主管公告全文。只是提醒，不影響班表、薪資或集簽天數。

    const mode = ref('view')
    const form = ref({ id: '', startDate: '', endDate: '', title: '', body: '' })
    const editing = ref(null)
    const busy = ref(false)

    watch(
      () => props.show,
      (show) => {
        if (!show) return
        if (props.notices.length) mode.value = 'view'
        else startCreate()
      },
      { immediate: true },
    )

    const formTitle = computed(() =>
      editing.value ? t('blackout.editTitle') : t('payrollPage.addBlackout'),
    )

    function startCreate() {
      editing.value = null
      form.value = {
        id: `notice-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        startDate: props.date,
        endDate: props.date,
        title: '',
        body: '',
      }
      mode.value = 'edit'
    }

    function startEdit(notice) {
      editing.value = notice
      form.value = {
        // 舊版單日禁休編輯後轉存成新的公告
        id: notice.legacyDate ? `notice-${Date.now()}` : notice.id,
        startDate: notice.startDate,
        endDate: notice.endDate,
        title: notice.title,
        body: notice.body,
      }
      mode.value = 'edit'
    }

    async function submit() {
      let notice
      try {
        notice = normalizeBlackoutNotice(form.value)
      } catch (error) {
        return showToast(error.message)
      }
      busy.value = true
      try {
        await props.save(notice, editing.value)
        showToast(t('blackout.saved'))
        emit('update:show', false)
      } catch (error) {
        showToast(localizeMessage(error?.message) || t('errors.saveFailed'))
      } finally {
        busy.value = false
      }
    }

    async function confirmRemove(notice) {
      try {
        await showConfirmDialog({
          title: t('blackout.deleteTitle'),
          message: t('blackout.deleteMessage', { start: notice.startDate, end: notice.endDate }),
        })
      } catch {
        return
      }
      busy.value = true
      try {
        await props.remove(notice)
        showToast(t('shopping.deleted'))
        emit('update:show', false)
      } catch (error) {
        showToast(localizeMessage(error?.message) || t('shopping.deleteFailed'))
      } finally {
        busy.value = false
      }
    }

    return () => (
      <Popup
        show={props.show}
        position="bottom"
        round
        closeable
        safeAreaInsetBottom
        onUpdateShow={(event) => emit('update:show', event)}
        className="notice-sheet"
      >
        <div className="notice-sheet__body">
          {mode.value === 'view' ? (
            <>
              <h2>{t('payrollPage.blackoutNotice')}</h2>
              {each(props.notices, (notice) => (
                <article key={notice.id} className="notice-card">
                  <p className="notice-card__period">
                    {t('blackout.period', { start: notice.startDate, end: notice.endDate })}
                  </p>
                  <h3>{notice.title || t('payrollPage.blackoutTag')}</h3>
                  {notice.body ? (
                    <p className="notice-card__text">{notice.body}</p>
                  ) : (
                    <p className="notice-card__empty">{t('blackout.noBody')}</p>
                  )}
                  <div className="notice-card__actions">
                    <Button
                      size="small"
                      plain
                      type="danger"
                      loading={busy.value}
                      onClick={() => confirmRemove(notice)}
                    >
                      {t('common.delete')}
                    </Button>
                    <Button size="small" plain type="primary" onClick={() => startEdit(notice)}>
                      {t('blackout.edit')}
                    </Button>
                  </div>
                </article>
              ))}
              <Button
                block
                plain
                type="primary"
                onClick={startCreate}
                className="notice-sheet__primary"
              >
                {t('blackout.addAnother')}
              </Button>
            </>
          ) : (
            <>
              <h2>{formTitle.value}</h2>
              <CellGroup inset>
                <Field
                  modelValue={form.value.startDate}
                  onUpdateModelValue={(value) => {
                    form.value.startDate = value
                  }}
                  type="date"
                  label={t('blackout.start')}
                  required
                />
                <Field
                  modelValue={form.value.endDate}
                  onUpdateModelValue={(value) => {
                    form.value.endDate = value
                  }}
                  type="date"
                  label={t('blackout.end')}
                  required
                />
                <Field
                  modelValue={form.value.title}
                  onUpdateModelValue={(value) => {
                    form.value.title = value
                  }}
                  label={t('blackout.titleLabel')}
                  placeholder={t('blackout.titlePlaceholder')}
                  maxlength={NOTICE_TITLE_MAX}
                />
                <Field
                  modelValue={form.value.body}
                  onUpdateModelValue={(value) => {
                    form.value.body = value
                  }}
                  type="textarea"
                  label={t('blackout.bodyLabel')}
                  placeholder={t('blackout.bodyPlaceholder')}
                  rows={5}
                  autosize
                  maxlength={NOTICE_BODY_MAX}
                  showWordLimit
                />
              </CellGroup>
              <p className="notice-sheet__note">{t('blackout.note')}</p>
              <Button
                block
                type="primary"
                loading={busy.value}
                onClick={submit}
                className="notice-sheet__primary"
              >
                {t('blackout.save')}
              </Button>
            </>
          )}
        </div>
      </Popup>
    )
  },
  {
    name: 'BlackoutNoticeSheet',
    props: { show: false, notices: [], date: undefined, save: undefined, remove: undefined },
  },
)
