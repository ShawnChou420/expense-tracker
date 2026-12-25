import { bind, component, cx, each } from '../../lib/component.js'
import { computed, ref } from '../../lib/state.js'
import { Icon } from '../../ui/index.js'
import { localText } from '../../i18n/index.js'
import { mediaMessages, mediaError } from './mediaMessages.js'
import { isVideo } from './mediaFiles.js'
import { useDiaryMedia } from './useDiaryMedia.js'
import { MediaTile } from './MediaTile.jsx'
import { MediaViewer } from './MediaViewer.jsx'
import { currentLocale } from '../../i18n/index.js'
import './DiaryMedia.scoped.css'

const t = localText(mediaMessages)

export const DiaryMedia = component(
  (props, { emit, expose }) => {
    const {
      album,
      loading,
      checking,
      uploading,
      modifying,
      error,
      issues,
      viewing,
      saved,
      local,
      drafts,
      locked,
      canUpload,
      canMove,
      move,
      refresh,
      choose,
      upload,
      remove,
      confirmLeave,
    } = useDiaryMedia(props, emit, t)
    expose({ confirmLeave, refresh })
    const gallery = ref(null)
    const camera = ref(null)
    const recorder = ref(null)
    const ready = computed(() => saved.value.filter((item) => item.status === 'ready'))
    const pending = computed(() => saved.value.filter((item) => item.status !== 'ready'))
    const mb = (bytes) =>
      new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: 2 }).format(bytes / 1_000_000)
    const meter = computed(() =>
      t('used', { used: mb(album.value.usedBytes), total: mb(album.value.quotaBytes) }),
    )
    const status = (item) => {
      if (item.status === 'error') return t(item.error)
      if (item.status === 'failed') return t(mediaError(item.failure)) + ' ' + t('selectAgain')
      if (item.status === 'uploading') return item.progress + '%'
      return t(item.status)
    }

    return () => (
      <section aria-label={t('today')} className="diary-media">
        <header>
          <h3>
            <Icon name="photo-o" aria-hidden="true" /> {t('today')}
          </h3>
          <button
            type="button"
            aria-label={t('reload')}
            disabled={locked.value || loading.value}
            onClick={() => refresh()}
            className="media-action"
          >
            <Icon name="replay" size="18" aria-hidden="true" />
          </button>
        </header>
        {Boolean(loading.value) && <p role="status">{t('loading')}</p>}
        {Boolean(error.value) && (
          <p role="alert" className="media-error">
            {t(error.value)}{' '}
            <button
              type="button"
              disabled={locked.value || loading.value}
              onClick={() => refresh()}
              className="media-action"
            >
              {t('retry')}
            </button>
          </p>
        )}
        {Boolean(album.value.quotaBytes) && (
          <>
            <label className="media-meter">
              <progress
                value={album.value.usedBytes}
                max={album.value.quotaBytes}
                aria-label={meter.value}
              />{' '}
              {meter.value}
            </label>
            {Boolean(ready.value.length) && (
              <div className="media-ready">
                {each(ready.value, (item, index) => (
                  <MediaTile
                    key={item.id}
                    item={item}
                    index={index}
                    privateMode={props.privateMode}
                    onPreview={(event) => {
                      viewing.value = event
                    }}
                  />
                ))}
              </div>
            )}
            {each(pending.value, (item) => (
              <div key={item.id} className="pending-row">
                <Icon name={isVideo(item) ? 'video-o' : 'photo-o'} size="21" aria-hidden="true" />
                <span role="status" className={cx({ 'media-error': item.status === 'failed' })}>
                  {status(item)}
                </span>
                <button
                  type="button"
                  disabled={modifying.value}
                  onClick={() => remove(item)}
                  className="media-action"
                >
                  {t('remove')}
                </button>
              </div>
            ))}
            {!album.value.uploadsEnabled ? (
              <p className="media-note">{t('cloudOff')}</p>
            ) : !props.verified ? (
              <button
                type="button"
                onClick={() => emit('needs-verification')}
                className="media-action verify"
              >
                <Icon name="envelop-o" aria-hidden="true" /> {t('verify')}
              </button>
            ) : (
              <>
                <div className="media-pick">
                  <button
                    type="button"
                    disabled={locked.value}
                    onClick={() => gallery.value.click()}
                  >
                    <Icon name="photo-o" aria-hidden="true" /> {t('pick')}
                  </button>
                  <button
                    type="button"
                    disabled={locked.value}
                    onClick={() => camera.value.click()}
                  >
                    <Icon name="photograph" aria-hidden="true" /> {t('take')}
                  </button>
                  <button
                    type="button"
                    disabled={locked.value}
                    onClick={() => recorder.value.click()}
                  >
                    <Icon name="video-o" aria-hidden="true" /> {t('record')}
                  </button>
                </div>
                <input
                  ref={bind(gallery)}
                  type="file"
                  hidden
                  multiple
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif,video/mp4,video/quicktime,.heic,.heif,.mov"
                  onChange={choose}
                />
                <input
                  ref={bind(camera)}
                  type="file"
                  hidden
                  accept="image/*"
                  capture="environment"
                  onChange={choose}
                />
                <input
                  ref={bind(recorder)}
                  type="file"
                  hidden
                  accept="video/*"
                  capture="environment"
                  onChange={choose}
                />
                <p className="media-note">{t('limit')}</p>
                <details>
                  <summary>{t('details')}</summary>
                  <p>{t('support')}</p>
                  <p>{t('private')}</p>
                </details>
              </>
            )}
          </>
        )}
        {Boolean(checking.value) && <p role="status">{t('checking')}</p>}
        {Boolean(issues.value.length) && (
          <div role="alert" className="media-error">
            {each(issues.value, (issue, index) => (
              <p key={index}>
                {props.privateMode ? t('hidden') : issue.name} · {t(issue.key)}
              </p>
            ))}
          </div>
        )}
        {each(local.value, (item, index) => (
          <div key={item.clientId} className="draft-row">
            <MediaTile
              item={item}
              index={index}
              privateMode={props.privateMode}
              onPreview={(event) => {
                viewing.value = event
              }}
            />
            <div className="draft-label">
              <span>{props.privateMode ? t('hidden') : item.file.name}</span>
              <span role="status" className={cx({ 'media-error': item.status === 'error' })}>
                {status(item)}
              </span>
              {item.status === 'uploading' && (
                <progress value={item.progress} aria-label={status(item)} max="100" />
              )}
            </div>
            <button
              type="button"
              aria-label={item.status === 'uploading' ? t('cancel') : t('remove')}
              disabled={modifying.value}
              onClick={() => remove(item)}
              className="media-action"
            >
              <Icon name="cross" aria-hidden="true" />
            </button>
            {Boolean(
              !locked.value && (item.status === 'error' || (local.value.length > 1 && !item.id)),
            ) && (
              <div className="draft-controls">
                {Boolean(local.value.length > 1 && !item.id) && (
                  <>
                    <button
                      type="button"
                      disabled={!canMove(item, -1)}
                      aria-label={t('previous')}
                      onClick={() => move(item, -1)}
                      className="media-action"
                    >
                      <Icon name="arrow-up" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={!canMove(item, 1)}
                      aria-label={t('next')}
                      onClick={() => move(item, 1)}
                      className="media-action"
                    >
                      <Icon name="arrow-down" aria-hidden="true" />
                    </button>
                  </>
                )}
                {item.status === 'error' && (
                  <button
                    type="button"
                    disabled={!canUpload.value}
                    onClick={() => upload(item)}
                    className="media-action"
                  >
                    {t('retry')}
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
        {Boolean(drafts.value.length && !uploading.value) && (
          <button
            type="button"
            disabled={locked.value || !canUpload.value}
            onClick={() => upload()}
            className="media-upload"
          >
            <Icon name="upgrade" aria-hidden="true" /> {t('upload', { count: drafts.value.length })}
          </button>
        )}
        <MediaViewer
          item={viewing.value}
          onClose={() => {
            viewing.value = null
          }}
        >
          {Boolean(viewing.value) && (
            <>
              {Boolean(canMove(viewing.value, 1) || canMove(viewing.value, -1)) && (
                <>
                  <button
                    type="button"
                    disabled={!canMove(viewing.value, -1)}
                    aria-label={t('previous')}
                    onClick={() => move(viewing.value, -1)}
                  >
                    <Icon name="arrow-left" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={!canMove(viewing.value, 1)}
                    aria-label={t('next')}
                    onClick={() => move(viewing.value, 1)}
                  >
                    <Icon name="arrow" aria-hidden="true" />
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={modifying.value}
                onClick={() => remove(viewing.value)}
              >
                <Icon name="delete-o" aria-hidden="true" />{' '}
                {viewing.value.file ? t('remove') : t('delete')}
              </button>
            </>
          )}
        </MediaViewer>
      </section>
    )
  },
  {
    name: 'DiaryMedia',
    props: { date: undefined, privateMode: false, verified: false, beforeUpload: null },
  },
)
