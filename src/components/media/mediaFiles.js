import { readImageHeader, sniffImageFormat } from '../../services/receipt/imageValidation.js'

export const PHOTO_LIMIT = 15_000_000
export const VIDEO_LIMIT = 100_000_000
export const isVideo = (item) => item.type?.startsWith('video/')

/** Validate before asking a browser to decode large local files. The worker always validates again. */
export async function inspectFile(file) {
  if (!file?.size || file.size > VIDEO_LIMIT) throw new Error('MEDIA_SIZE')
  const type = String(file.type || '')
    .toLowerCase()
    .replace(/^image\/(p?jpg|pjpeg)$/, 'image/jpeg')
  const prefix = new Uint8Array(await file.slice(0, 1_048_576).arrayBuffer())
  const format = sniffImageFormat(prefix)
  const ftyp = String.fromCharCode(...prefix.slice(4, 8)) === 'ftyp'
  const brand = ftyp && String.fromCharCode(...prefix.slice(8, 12))
  const movie = brand && /^(isom|iso[2456]|mp41|mp42|avc1|M4V |qt {2})$/.test(brand)
  let mime
  if (movie) {
    mime = brand === 'qt  ' ? 'video/quicktime' : 'video/mp4'
  } else {
    if (file.size > PHOTO_LIMIT) throw new Error('MEDIA_SIZE')
    if (['jpeg', 'webp', 'png'].includes(format)) {
      mime = 'image/' + format
      const header = readImageHeader(prefix, format)
      if (!header || header.animated) throw new Error('MEDIA_TYPE')
      const { width, height } = header
      if (
        Math.min(width, height) < 2 ||
        Math.max(width, height) > 10_000 ||
        width * height > 50_000_000
      )
        throw new Error('MEDIA_DIMENSIONS')
    } else if (format === 'heic' || (brand && ['MiHE', 'MiHB'].includes(brand))) {
      mime = type === 'image/heif' ? type : 'image/heic'
    } else {
      throw new Error('MEDIA_TYPE')
    }
  }
  if (type && type !== mime) throw new Error('MEDIA_TYPE')
  return mime
}

/** Bytes are decimal MB, matching the API and storage meter. */
export function checkRoom(items, available, type, bytes) {
  const videos = items.filter(isVideo).length
  if (type.startsWith('video/') ? videos >= 1 : items.length - videos >= 6)
    throw new Error(type.startsWith('video/') ? 'MEDIA_VIDEOS' : 'MEDIA_PHOTOS')
  if (bytes > available) throw new Error('MEDIA_QUOTA')
}

/** Unsupported MOV previews are valid candidates for conversion by the private worker. */
export function checkVideoDuration(url) {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    const timer = setTimeout(() => done(false), 4500)
    function done(invalid) {
      clearTimeout(timer)
      video.onloadedmetadata = video.onerror = null
      video.removeAttribute('src')
      video.load()
      if (invalid) reject(new Error('MEDIA_DURATION'))
      else resolve()
    }
    video.preload = 'metadata'
    video.onloadedmetadata = () => done(Number.isFinite(video.duration) && video.duration > 60)
    video.onerror = () => done(false)
    video.src = url
  })
}

export function uploadFile(url, file, type, signal, progress) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error('cancelled'))
    // A cross-origin object upload must never receive the member Authorization header.
    const xhr = new XMLHttpRequest()
    const abort = () => xhr.abort()
    signal.addEventListener('abort', abort, { once: true })
    xhr.open('PUT', url)
    xhr.timeout = 300_000
    xhr.setRequestHeader('Content-Type', type)
    xhr.setRequestHeader('If-None-Match', '*')
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable)
        progress(Math.min(100, Math.round((100 * event.loaded) / event.total)))
    }
    xhr.onloadend = () => {
      signal.removeEventListener('abort', abort)
      // A retry can see 412 when the previous PUT succeeded but its acknowledgment was lost.
      // The worker will still validate the committed object before making it available.
      if ((xhr.status >= 200 && xhr.status < 300) || xhr.status === 412) resolve()
      else reject(new Error(xhr.status === 403 ? 'MEDIA_EXPIRED' : 'MEDIA_NETWORK'))
    }
    xhr.send(file)
  })
}
