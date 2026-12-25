import { computed, onScopeDispose, ref, watch } from '../../lib/state.js'
import { showConfirmDialog } from '../../ui/feedback.jsx'
import { apiRequest, authToken } from '../../services/authSession.js'
import { checkRoom, checkVideoDuration, inspectFile, uploadFile } from './mediaFiles.js'
import { mediaError } from './mediaMessages.js'

const emptyAlbum = () => ({ items: [], usedBytes: 0, quotaBytes: 0, uploadsEnabled: false })

export function useDiaryMedia(props, emit, t) {
  const album = ref(emptyAlbum())
  const local = ref([])
  const loading = ref(false)
  const checking = ref(false)
  const uploading = ref(false)
  const modifying = ref(false)
  const error = ref('')
  const issues = ref([])
  const viewing = ref(null)
  const dayPath = () => '/diaries/' + props.date + '/media'
  const saved = computed(() => {
    const hidden = new Set(local.value.map((draft) => draft.id))
    return album.value.items.filter((item) => !hidden.has(item.id))
  })
  const drafts = computed(() => local.value.filter((item) => item.status === 'queued'))
  const dirty = computed(
    () =>
      checking.value || uploading.value || local.value.some((item) => item.status !== 'processing'),
  )
  const locked = computed(() => checking.value || uploading.value || modifying.value)
  const canUpload = computed(
    () => album.value.uploadsEnabled && props.verified && !!authToken.value,
  )

  let generation = 0
  let request = 0
  let timer
  let polls = 0
  function discard(draft) {
    draft.controller?.abort()
    if (draft.preview) URL.revokeObjectURL(draft.preview)
    if (viewing.value === draft) viewing.value = null
    local.value = local.value.filter((row) => row !== draft)
  }
  function reset() {
    generation++
    request++
    clearTimeout(timer)
    for (const draft of local.value) discard(draft)
    album.value = emptyAlbum()
    error.value = ''
    issues.value = []
    viewing.value = null
    loading.value = checking.value = uploading.value = modifying.value = false
    polls = 0
  }
  function reconcile(items) {
    for (const draft of local.value) {
      if (!draft.id || draft.controller) continue
      const item = items.find((row) => row.id === draft.id)
      if (item?.status === 'ready') {
        discard(draft)
      } else if (item?.status === 'failed') {
        draft.status = 'error'
        draft.error = mediaError(item.failure)
        draft.replace = true
      } else if (item?.status === 'processing') {
        draft.status = 'processing'
      } else if (!item && draft.status === 'processing') {
        draft.status = 'error'
        draft.error = 'MEDIA_MISSING'
        draft.replace = true
      }
    }
  }
  async function refresh(quiet = false) {
    if (!authToken.value || !props.date) return
    const id = ++request
    clearTimeout(timer)
    loading.value = !quiet
    if (!quiet) polls = 0
    try {
      const result = await apiRequest(dayPath())
      if (id !== request) return
      const ready = (rows) =>
        rows
          .filter((row) => row.status === 'ready')
          .map((row) => row.id)
          .join()
      const changed = ready(album.value.items) !== ready(result.items)
      if (viewing.value && !viewing.value.file) {
        viewing.value = result.items.find((row) => row.id === viewing.value.id) || null
      }
      album.value = result
      reconcile(result.items)
      error.value = ''
      if (changed && quiet) emit('changed')
      // Stop polling on hidden tabs or long outages. A visible refresh button remains available.
      if (
        result.items.some((row) => row.status === 'processing') &&
        !document.hidden &&
        polls < 60
      ) {
        timer = setTimeout(() => refresh(true), ++polls < 10 ? 2200 : 10000)
      }
    } catch (e) {
      if (id === request) error.value = mediaError(e)
    } finally {
      if (id === request) loading.value = false
    }
  }
  async function choose(event) {
    const files = [...(event.target.files || [])]
    event.target.value = ''
    if (!files.length || !canUpload.value || locked.value) return
    const current = generation
    checking.value = true
    issues.value = []
    try {
      for (const file of files) {
        if (generation !== current) return
        let preview
        try {
          const type = await inspectFile(file)
          if (generation !== current) return
          const held = new Set(
            album.value.items.filter((item) => item.status !== 'failed').map((item) => item.id),
          )
          const pending = local.value.filter((draft) => !held.has(draft.id))
          const remaining =
            album.value.quotaBytes -
            album.value.usedBytes -
            pending.reduce((sum, row) => sum + row.file.size, 0)
          checkRoom(
            [...saved.value.filter((row) => row.status !== 'failed'), ...local.value],
            remaining,
            type,
            file.size,
          )
          preview = URL.createObjectURL(file)
          if (type.startsWith('video/')) await checkVideoDuration(preview)
          if (generation !== current) {
            URL.revokeObjectURL(preview)
            return
          }
          local.value.push({
            clientId: crypto.randomUUID(),
            file,
            type,
            preview,
            progress: 0,
            status: 'queued',
          })
        } catch (e) {
          if (preview) URL.revokeObjectURL(preview)
          if (generation === current) issues.value.push({ name: file.name, key: mediaError(e) })
        }
      }
    } finally {
      if (generation === current) checking.value = false
    }
  }
  async function erase(id) {
    try {
      await apiRequest('/media/' + id, { method: 'DELETE' })
    } catch (e) {
      if (e.status !== 404) throw e
    }
  }
  async function transfer(draft, current) {
    const controller = new AbortController()
    const active = () => generation === current && !controller.signal.aborted
    draft.controller = controller
    draft.status = 'uploading'
    draft.progress = 0
    try {
      if (draft.replace) {
        if (draft.id) await erase(draft.id)
        if (!active()) return
        draft.id = null
        draft.replace = false
        draft.clientId = crypto.randomUUID()
      }
      const reservation = await apiRequest(dayPath(), {
        method: 'POST',
        body: { type: draft.type, bytes: draft.file.size, clientId: draft.clientId },
      })
      if (generation !== current) return
      draft.id = reservation.id
      if (!active()) {
        await erase(draft.id)
        return
      }
      if (reservation.status === 'pending') {
        await uploadFile(reservation.uploadUrl, draft.file, draft.type, controller.signal, (n) => {
          if (active()) draft.progress = n
        })
        if (!active()) return
        await apiRequest('/media/' + draft.id + '/complete', { method: 'POST', body: {} })
      }
      if (active()) draft.status = 'processing'
    } catch (e) {
      if (!active()) return
      draft.status = 'error'
      draft.error = mediaError(e)
      draft.replace = draft.error === 'MEDIA_EXPIRED' || draft.error === 'MEDIA_MISSING'
    } finally {
      draft.controller = null
    }
  }
  async function upload(retry = null) {
    if (locked.value || !canUpload.value) return
    const current = generation
    const queue = retry ? [retry] : [...drafts.value]
    uploading.value = true
    try {
      if (props.beforeUpload) {
        try {
          const savedText = await props.beforeUpload()
          if (current !== generation) return
          if (savedText === false) {
            error.value = 'saveFirst'
            return
          }
        } catch {
          if (current === generation) error.value = 'saveFirst'
          return
        }
      }
      // Avoid several parallel 100 MB requests and keep the user's chosen order.
      for (const draft of queue) {
        if (generation !== current) return
        if (local.value.includes(draft)) await transfer(draft, current)
      }
      if (generation === current) await refresh(true)
    } finally {
      if (generation === current) uploading.value = false
    }
  }
  async function remove(item) {
    if (modifying.value) return
    const current = generation
    if (!item.file && item.status === 'ready') {
      try {
        await showConfirmDialog({
          message: t('deleteConfirm'),
          confirmButtonText: t('delete'),
          cancelButtonText: t('cancel'),
        })
      } catch {
        return
      }
    }
    if (generation !== current) return
    modifying.value = true
    try {
      if (item.file) discard(item)
      if (item.id) await erase(item.id)
      if (generation !== current) return
      viewing.value = null
      if (item.id) await refresh(true)
    } catch (e) {
      if (generation === current) error.value = mediaError(e)
    } finally {
      if (generation === current) modifying.value = false
    }
  }
  function canMove(item, amount) {
    const rows = item.file ? local.value : saved.value.filter((row) => row.status !== 'failed')
    const target = rows[rows.indexOf(item) + amount]
    return (
      canUpload.value &&
      !locked.value &&
      !!target &&
      (item.file
        ? !item.id && !target.id
        : item.status === 'ready' && !local.value.some((row) => row.id))
    )
  }
  async function move(item, amount) {
    if (!canMove(item, amount)) return
    const rows = item.file ? [...local.value] : saved.value.filter((row) => row.status !== 'failed')
    const index = rows.indexOf(item)
    rows.splice(index, 1)
    rows.splice(index + amount, 0, item)
    if (item.file) {
      local.value = rows
      return
    }
    const current = generation
    modifying.value = true
    try {
      await apiRequest(dayPath() + '/order', {
        method: 'PUT',
        body: { ids: rows.map((row) => row.id) },
      })
      if (generation === current) await refresh(true)
    } catch (e) {
      if (generation === current) {
        viewing.value = null
        error.value = mediaError(e)
      }
    } finally {
      if (generation === current) modifying.value = false
    }
  }

  function warn(event) {
    if (!dirty.value) return
    event.preventDefault()
    event.returnValue = true
  }
  async function confirmLeave() {
    if (!dirty.value) return true
    try {
      await showConfirmDialog({
        message: t('leave'),
        confirmButtonText: t('leaveNow'),
        cancelButtonText: t('cancel'),
      })
      return true
    } catch {
      return false
    }
  }
  function resume() {
    if (!document.hidden && authToken.value && !locked.value) refresh(true)
  }
  watch(
    [authToken, () => props.date],
    () => {
      reset()
      refresh()
    },
    { immediate: true, flush: 'sync' },
  )
  watch(
    () => props.privateMode,
    () => {
      viewing.value = null
    },
  )
  watch(dirty, (busy) => {
    emit('busy', busy)
    if (busy) window.addEventListener('beforeunload', warn)
    else window.removeEventListener('beforeunload', warn)
  })
  window.addEventListener('online', resume)
  document.addEventListener('visibilitychange', resume)
  onScopeDispose(() => {
    reset()
    window.removeEventListener('beforeunload', warn)
    window.removeEventListener('online', resume)
    document.removeEventListener('visibilitychange', resume)
    emit('busy', false)
  })
  return {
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
  }
}
