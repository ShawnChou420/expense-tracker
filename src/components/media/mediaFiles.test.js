import { describe, it, expect, vi, afterEach } from 'vitest'
import { checkRoom, inspectFile, uploadFile } from './mediaFiles.js'
import { mediaError, mediaMessages } from './mediaMessages.js'

const file = (text, type) => new Blob([text], { type })
const png = (width, height) => {
  const bytes = new Uint8Array(33)
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82])
  const data = new DataView(bytes.buffer)
  data.setUint32(16, width)
  data.setUint32(20, height)
  return file(bytes, 'image/png')
}

describe('private diary media validation', () => {
  it('checks headers including common MOV and HEIC brands before decoding', async () => {
    await expect(inspectFile(png(640, 480))).resolves.toBe('image/png')
    for (const [brand, mime] of [
      ['isom', 'video/mp4'],
      ['qt  ', 'video/quicktime'],
      ['heic', 'image/heic'],
      ['mif1', 'image/heic'],
    ]) {
      await expect(inspectFile(file('0000ftyp' + brand, ''))).resolves.toBe(mime)
    }
    await expect(inspectFile(file('0000ftypmp41', 'image/jpeg'))).rejects.toThrow('MEDIA_TYPE')
    await expect(inspectFile(file('<svg>bad</svg>', 'image/png'))).rejects.toThrow('MEDIA_TYPE')
    await expect(inspectFile(file('', 'image/jpeg'))).rejects.toThrow('MEDIA_SIZE')
    await expect(inspectFile(png(10_000, 5001))).rejects.toThrow('MEDIA_DIMENSIONS')
    await expect(inspectFile(png(2, 10_001))).rejects.toThrow('MEDIA_DIMENSIONS')
    await expect(inspectFile({ size: 100_000_001 })).rejects.toThrow('MEDIA_SIZE')
  })

  it('counts queued photos and video separately and includes reservations in available space', () => {
    const photos = Array.from({ length: 6 }, () => ({ type: 'image/jpeg' }))
    const movie = { type: 'video/quicktime' }
    expect(() => checkRoom(photos, 10, 'video/mp4', 10)).not.toThrow()
    expect(() => checkRoom(photos, 10, 'image/heic', 10)).toThrow('MEDIA_PHOTOS')
    expect(() => checkRoom([movie], 10, 'video/mp4', 5)).toThrow('MEDIA_VIDEOS')
    expect(() => checkRoom([movie], 9, 'image/png', 10)).toThrow('MEDIA_QUOTA')
  })

  it('uses complete localized copy and does not display arbitrary API errors', () => {
    expect(Object.keys(mediaMessages)).toEqual(['zh-TW', 'en-AU', 'ja', 'ko'])
    for (const translations of Object.values(mediaMessages)) {
      expect(Object.values(translations).every((value) => !!value?.trim())).toBe(true)
    }
    expect(mediaError('MEDIA_QUOTA')).toBe('MEDIA_QUOTA')
    expect(mediaError('MEDIA_VERIFY')).toBe('verify')
    expect(mediaError('MEDIA_UNKNOWN')).toBe('MEDIA_NETWORK')
    expect(mediaError(new Error('untrusted detail'))).toBe('MEDIA_NETWORK')
  })
})

describe('object PUT', () => {
  afterEach(() => vi.unstubAllGlobals())
  const mockRequest = () => {
    let request
    vi.stubGlobal(
      'XMLHttpRequest',
      class {
        upload = {}
        headers = {}
        status = 0
        constructor() {
          request = this
        }
        open(method, url) {
          Object.assign(this, { method, url })
        }
        setRequestHeader(key, value) {
          this.headers[key] = value
        }
        send(body) {
          this.body = body
        }
        abort() {
          this.onloadend()
        }
      },
    )
    return () => request
  }

  it('sends only signed object headers, preserves progress, recognizes an already committed retry', async () => {
    const request = mockRequest()
    const body = file('test', 'image/jpeg')
    const progress = vi.fn()
    const done = uploadFile('/signed', body, 'image/jpeg', new AbortController().signal, progress)
    const xhr = request()
    expect(xhr.method).toBe('PUT')
    expect(xhr.headers).toEqual({ 'Content-Type': 'image/jpeg', 'If-None-Match': '*' })
    expect(xhr.body).toBe(body)
    xhr.upload.onprogress({ lengthComputable: true, loaded: 1, total: 4 })
    expect(progress).toHaveBeenCalledWith(25)
    xhr.status = 412
    xhr.onloadend()
    await expect(done).resolves.toBeUndefined()
  })

  it('aborts interrupted transfers and signals expired URLs', async () => {
    const request = mockRequest()
    const session = new AbortController()
    const transfer = () =>
      uploadFile('/signed', file('test', 'image/jpeg'), 'image/jpeg', session.signal, () => {})
    const first = transfer()
    request().status = 403
    request().onloadend()
    await expect(first).rejects.toThrow('MEDIA_EXPIRED')
    const second = transfer()
    session.abort()
    await expect(second).rejects.toThrow('MEDIA_NETWORK')
    await expect(transfer()).rejects.toThrow('cancelled')
  })
})
