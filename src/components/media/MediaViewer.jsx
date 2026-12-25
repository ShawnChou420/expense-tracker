import { component, onBeforeUnmount } from '../../lib/component.js'
import { computed, ref, watch } from '../../lib/state.js'
import { Icon, Popup } from '../../ui/index.js'
import { localText } from '../../i18n/index.js'
import { apiRequest, authToken } from '../../services/authSession.js'
import { isVideo } from './mediaFiles.js'
import { mediaMessages } from './mediaMessages.js'
import './MediaViewer.scoped.css'

const t = localText(mediaMessages)

export const MediaViewer = component(
  (props, { emit, slots }) => {
    const src = ref('')
    const failed = ref(false)
    const downloading = ref(false)
    const label = computed(() => props.item && t(isVideo(props.item) ? 'video' : 'photo'))
    let version = 0

    async function load() {
      const current = ++version
      src.value = ''
      failed.value = downloading.value = false
      if (!props.item || !authToken.value) return
      if (props.item.preview) {
        src.value = props.item.preview
        return
      }
      try {
        const result = await apiRequest('/media/' + props.item.id + '/url')
        if (current === version) src.value = result.url
      } catch {
        if (current === version) failed.value = true
      }
    }

    async function original() {
      const current = version
      if (downloading.value || !props.item?.id) return
      downloading.value = true
      try {
        const link = await apiRequest('/media/' + props.item.id + '/url?variant=source')
        if (current !== version) return
        const anchor = document.createElement('a')
        anchor.href = link.url
        anchor.download = 'diary-' + props.item.date
        anchor.rel = 'noopener noreferrer'
        anchor.referrerPolicy = 'no-referrer'
        anchor.click()
      } catch {
        if (current === version) failed.value = true
      } finally {
        if (current === version) downloading.value = false
      }
    }
    watch([() => props.item?.id, () => props.item?.preview, authToken], load, {
      immediate: true,
      flush: 'sync',
    })
    onBeforeUnmount(() => {
      version++
    })

    return () => (
      <Popup
        show={!!props.item}
        teleport="body"
        closeOnPopstate={false}
        onUpdateShow={(value) => {
          if (!value) emit('close')
        }}
        onKeydown={() => emit('close')}
        className="media-lightbox"
      >
        {Boolean(props.item) && (
          <section aria-label={label.value} className="lightbox-inner">
            <header>
              <span>{props.item.date || label.value}</span>
              <button type="button" aria-label={t('close')} onClick={() => emit('close')}>
                <Icon name="cross" size="22" />
              </button>
            </header>
            {failed.value ? (
              <div role="alert" className="lightbox-status">
                <span>{t('noPreview')}</span>
                {!props.item.preview && (
                  <button type="button" onClick={load}>
                    {t('retry')}
                  </button>
                )}
              </div>
            ) : !src.value ? (
              <div role="status" className="lightbox-status">
                {t('loading')}
              </div>
            ) : isVideo(props.item) ? (
              <video
                controls
                playsInline
                preload="metadata"
                aria-label={label.value}
                src={src.value}
                onError={() => {
                  failed.value = true
                }}
              />
            ) : (
              <img
                src={src.value}
                referrerPolicy="no-referrer"
                alt={label.value}
                onError={() => {
                  failed.value = true
                }}
              />
            )}
            <footer>
              {slots.default?.()}
              {props.item.status === 'ready' && (
                <button type="button" disabled={downloading.value} onClick={original}>
                  <Icon name="down" aria-hidden="true" /> {t('saveOriginal')}
                </button>
              )}
            </footer>
          </section>
        )}
      </Popup>
    )
  },
  { name: 'MediaViewer', props: { item: null } },
)
