import { component, each, onBeforeUnmount } from '../../lib/component.js'
import { computed, ref, watch } from '../../lib/state.js'
import { Icon } from '../../ui/index.js'
import { localText } from '../../i18n/index.js'
import { apiRequest, authToken } from '../../services/authSession.js'
import { mediaMessages, mediaError } from './mediaMessages.js'
import { MediaTile } from './MediaTile.jsx'
import { MediaViewer } from './MediaViewer.jsx'
import { currentLocale } from '../../i18n/index.js'
import './MediaAlbum.scoped.css'

const t = localText(mediaMessages)

export const MediaAlbum = component(
  (props, { emit }) => {
    const loading = ref(false)
    const error = ref('')
    const viewing = ref(null)
    const entries = ref([])
    const days = computed(() => {
      const map = new Map()
      for (const item of entries.value) {
        if (item.status !== 'ready' || !item.date.startsWith(props.month + '-')) continue
        if (!map.has(item.date)) map.set(item.date, [])
        map.get(item.date).push(item)
      }
      const formatter = new Intl.DateTimeFormat(currentLocale(), {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      })
      return [...map]
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([date, items]) => ({
          date,
          items,
          title: formatter.format(new Date(date + 'T12:00:00Z')),
        }))
    })
    let sequence = 0
    // Never render a parent-supplied snapshot retained by the previous account.
    let account = authToken.value
    let staleItems = null
    async function load() {
      const id = ++sequence
      error.value = ''
      entries.value = []
      viewing.value = null
      loading.value = false
      if (authToken.value !== account) {
        account = authToken.value
        staleItems = props.items
      }
      if (!authToken.value || !props.month) return
      if (props.items != null && props.items !== staleItems) {
        entries.value = props.items
        return
      }
      loading.value = true
      try {
        const result = await apiRequest('/media?month=' + encodeURIComponent(props.month))
        if (id !== sequence) return
        entries.value = result.items
        emit('loaded', entries.value)
      } catch (e) {
        if (id === sequence) error.value = mediaError(e)
      } finally {
        if (id === sequence) loading.value = false
      }
    }
    watch([() => props.month, () => props.items, () => props.refreshKey, authToken], load, {
      immediate: true,
      flush: 'sync',
    })
    watch(
      () => props.privateMode,
      () => {
        viewing.value = null
      },
    )
    onBeforeUnmount(() => {
      sequence++
    })

    return () => (
      <section aria-label={t('title')} className="media-album">
        {loading.value ? (
          <p role="status">{t('loading')}</p>
        ) : error.value ? (
          <p role="alert">
            {t(error.value)}{' '}
            <button type="button" onClick={load}>
              {t('retry')}
            </button>
          </p>
        ) : days.value.length === 0 ? (
          <p className="empty">
            <Icon name="photo-o" size="28" aria-hidden="true" /> {t('empty')}
          </p>
        ) : null}
        {each(days.value, (day) => (
          <div key={day.date} className="album-day">
            <button
              type="button"
              onClick={() => emit('open-date', day.date)}
              className="album-date"
            >
              <time dateTime={day.date}>{day.title}</time>
              <Icon name="arrow" aria-hidden="true" />
            </button>
            <div className="media-grid">
              {each(day.items, (item, index) => (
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
          </div>
        ))}
        <MediaViewer
          item={viewing.value}
          onClose={() => {
            viewing.value = null
          }}
        />
      </section>
    )
  },
  {
    name: 'MediaAlbum',
    props: { month: undefined, privateMode: false, refreshKey: 0, items: null },
  },
)
