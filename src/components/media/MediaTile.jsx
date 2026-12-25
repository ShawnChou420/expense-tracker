import { component, cx } from '../../lib/component.js'
import { computed, ref, watch } from '../../lib/state.js'
import { Icon } from '../../ui/index.js'
import { localText } from '../../i18n/index.js'
import { apiRequest, authToken } from '../../services/authSession.js'
import { isVideo } from './mediaFiles.js'
import { mediaMessages } from './mediaMessages.js'
import './MediaTile.scoped.css'

const t = localText(mediaMessages)

export const MediaTile = component(
  (props, { emit }) => {
    const failed = ref(false)
    const renewed = ref('')
    const src = computed(() => renewed.value || props.item.thumbnailUrl || props.item.preview)
    const video = computed(() => isVideo(props.item))
    const title = computed(() =>
      props.privateMode
        ? t('hidden')
        : [props.item.date, t(video.value ? 'video' : 'photo'), props.index + 1]
            .filter(Boolean)
            .join(' '),
    )
    watch(
      () => props.item.thumbnailUrl,
      () => {
        failed.value = false
        renewed.value = ''
      },
    )
    // A lazy thumbnail can scroll into view after its five-minute URL has expired.
    async function recover() {
      if (
        !authToken.value ||
        !props.item.id ||
        props.item.preview ||
        renewed.value ||
        props.privateMode
      ) {
        failed.value = true
        return
      }
      const token = authToken.value
      const id = props.item.id
      try {
        const link = await apiRequest('/media/' + id + '/url?variant=thumb')
        if (id === props.item.id && token === authToken.value) {
          if (link.url === src.value) failed.value = true
          else renewed.value = link.url
        }
      } catch {
        failed.value = true
      }
    }

    return () => (
      <button
        type="button"
        aria-label={title.value}
        disabled={props.privateMode}
        onClick={() => emit('preview', props.item)}
        className={cx('media-tile', { obscured: props.privateMode })}
      >
        {src.value && !failed.value && (!props.item.preview || !video.value) ? (
          <img
            src={src.value}
            alt=""
            referrerPolicy="no-referrer"
            loading="lazy"
            decoding="async"
            onError={recover}
          />
        ) : (
          <Icon name={video.value ? 'video-o' : 'photo-o'} size="26px" aria-hidden="true" />
        )}
        {Boolean(video.value && !props.privateMode) && (
          <span className="duration">
            <Icon name="play" aria-hidden="true" />
            {Boolean(props.item.durationMs) && <>{Math.ceil(props.item.durationMs / 1000)}s</>}
          </span>
        )}
        {Boolean(props.privateMode) && (
          <span className="hidden">
            <Icon name="closed-eye" aria-hidden="true" />
          </span>
        )}
      </button>
    )
  },
  { name: 'MediaTile', props: { item: undefined, privateMode: false, index: undefined } },
)
