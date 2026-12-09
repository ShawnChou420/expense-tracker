import { describe, expect, it } from 'vitest'
import {
  decodedMatchesHeader,
  MAX_FILE_BYTES,
  readImageHeader,
  sniffImageFormat,
  validateImageBytes,
  validateReceiptImage,
} from './imageValidation.js'

const bytes = (...parts) => {
  const out = []
  for (const part of parts)
    if (typeof part === 'string') for (const char of part) out.push(char.charCodeAt(0))
    else if (Array.isArray(part)) out.push(...part)
    else out.push(part)
  return new Uint8Array(out)
}
const u32be = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const u16be = (n) => [(n >>> 8) & 255, n & 255]
const u24le = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255]

/** 只有簽章與 IHDR 的 PNG 檔頭 */
const png = (width, height, extraChunk = '') =>
  bytes(
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    u32be(13),
    'IHDR',
    u32be(width),
    u32be(height),
    [8, 2, 0, 0, 0],
    [0, 0, 0, 0], // CRC（這裡不檢查）
    ...(extraChunk ? [u32be(8), extraChunk, [0, 0, 0, 1, 0, 0, 0, 0], [0, 0, 0, 0]] : []),
    u32be(0),
    'IDAT',
  )
/** SOI → APP1（EXIF 佔位）→ SOF0 */
const jpeg = (width, height, exifBytes = 20) =>
  bytes(
    [0xff, 0xd8],
    [0xff, 0xe1],
    u16be(exifBytes + 2),
    new Array(exifBytes).fill(0),
    [0xff, 0xc0],
    u16be(17),
    8,
    u16be(height),
    u16be(width),
    [3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1],
  )
const webpVp8x = (width, height, flags = 0) =>
  bytes(
    'RIFF',
    [0, 0, 0, 0],
    'WEBP',
    'VP8X',
    u32be(10).reverse(),
    flags,
    [0, 0, 0],
    u24le(width - 1),
    u24le(height - 1),
  )
const webpLossless = (width, height) => {
  const bits = (width - 1) | ((height - 1) << 14)
  return bytes(
    'RIFF',
    [0, 0, 0, 0],
    'WEBP',
    'VP8L',
    [0, 0, 0, 0],
    0x2f,
    [bits & 255, (bits >>> 8) & 255, (bits >>> 16) & 255, (bits >>> 24) & 255],
    [0, 0, 0, 0, 0],
  )
}

const codeOf = (fn) => {
  try {
    fn()
  } catch (error) {
    return /** @type {any} */ (error).code
  }
  return null
}

describe('sniffImageFormat', () => {
  it('依檔頭辨認允許的格式', () => {
    expect(sniffImageFormat(png(10, 10))).toBe('png')
    expect(sniffImageFormat(jpeg(10, 10))).toBe('jpeg')
    expect(sniffImageFormat(webpVp8x(10, 10))).toBe('webp')
  })
  it('辨認禁止的格式', () => {
    expect(sniffImageFormat(bytes('GIF89a', new Array(10).fill(0)))).toBe('gif')
    expect(sniffImageFormat(bytes('%PDF-1.7', new Array(10).fill(0)))).toBe('pdf')
    expect(sniffImageFormat(bytes([0x50, 0x4b, 0x03, 0x04], new Array(10).fill(0)))).toBe('zip')
    expect(sniffImageFormat(bytes('  <svg xmlns="http://www.w3.org/2000/svg">'))).toBe('svg')
    expect(sniffImageFormat(bytes([0xef, 0xbb, 0xbf], '<?xml version="1.0"?>'))).toBe('svg')
    expect(sniffImageFormat(bytes('<!doctype html><html>'))).toBe('svg')
    expect(sniffImageFormat(bytes([0, 0, 0, 24], 'ftypheic', new Array(8).fill(0)))).toBe('heic')
    expect(sniffImageFormat(bytes([0, 0, 0, 24], 'ftypmif1', new Array(8).fill(0)))).toBe('heic')
    expect(sniffImageFormat(bytes('MZ', new Array(20).fill(0x90)))).toBe(null)
  })
  it('太短的檔案不判斷', () => {
    expect(sniffImageFormat(bytes([0xff, 0xd8, 0xff]))).toBe(null)
  })
})

describe('readImageHeader', () => {
  it('PNG：IHDR 寬高與 APNG 動畫', () => {
    expect(readImageHeader(png(1200, 3400), 'png')).toEqual({
      width: 1200,
      height: 3400,
      animated: false,
    })
    expect(readImageHeader(png(10, 10, 'acTL'), 'png')?.animated).toBe(true)
  })
  it('JPEG：略過 EXIF 找到 SOF', () => {
    expect(readImageHeader(jpeg(4032, 3024, 5000), 'jpeg')).toEqual({
      width: 4032,
      height: 3024,
      animated: false,
    })
  })
  it('JPEG：找不到 SOF 或區段長度錯誤時回傳 null', () => {
    expect(
      readImageHeader(bytes([0xff, 0xd8, 0xff, 0xda, 0, 8], new Array(20).fill(0)), 'jpeg'),
    ).toBe(null)
    expect(
      readImageHeader(bytes([0xff, 0xd8, 0xff, 0xe1, 0, 0], new Array(20).fill(0)), 'jpeg'),
    ).toBe(null)
    // 被截斷的 EXIF：迴圈在檔頭範圍內結束，不會無限迴圈
    expect(readImageHeader(jpeg(100, 100, 60000).subarray(0, 1000), 'jpeg')).toBe(null)
  })
  it('WebP：VP8X 動畫旗標與 VP8L 尺寸', () => {
    expect(readImageHeader(webpVp8x(800, 2000), 'webp')).toEqual({
      width: 800,
      height: 2000,
      animated: false,
    })
    expect(readImageHeader(webpVp8x(800, 2000, 0x02), 'webp')?.animated).toBe(true)
    expect(readImageHeader(webpLossless(640, 480), 'webp')).toEqual({
      width: 640,
      height: 480,
      animated: false,
    })
  })
})

describe('validateImageBytes', () => {
  const ok = (data, type = '') => validateImageBytes(data, { type, size: 1000 })

  it('接受正常的 JPEG／PNG／WebP（含沒有 MIME type 的 Android 相簿）', () => {
    expect(ok(jpeg(3024, 4032), 'image/jpeg')).toEqual({
      format: 'jpeg',
      width: 3024,
      height: 4032,
    })
    expect(ok(png(1000, 3000), 'image/png').format).toBe('png')
    expect(ok(webpVp8x(1000, 3000), 'image/webp').format).toBe('webp')
    expect(ok(jpeg(100, 100), '').format).toBe('jpeg')
  })
  it('空檔案與超過 15 MB', () => {
    expect(codeOf(() => validateImageBytes(jpeg(10, 10), { type: 'image/jpeg', size: 0 }))).toBe(
      'INVALID_IMAGE',
    )
    expect(
      codeOf(() =>
        validateImageBytes(jpeg(10, 10), { type: 'image/jpeg', size: MAX_FILE_BYTES + 1 }),
      ),
    ).toBe('IMAGE_TOO_LARGE')
  })
  it('副檔名／MIME type 與實際格式不符一律拒絕', () => {
    expect(codeOf(() => ok(png(10, 10), 'image/jpeg'))).toBe('INVALID_IMAGE')
    expect(codeOf(() => ok(bytes('%PDF-1.7', new Array(20).fill(0)), 'image/jpeg'))).toBe(
      'UNSUPPORTED_IMAGE_FORMAT',
    )
    expect(
      codeOf(() => ok(bytes('<svg onload="alert(1)">', new Array(5).fill(32)), 'image/png')),
    ).toBe('UNSUPPORTED_IMAGE_FORMAT')
    expect(codeOf(() => ok(bytes('MZ', new Array(20).fill(0)), 'image/png'))).toBe('INVALID_IMAGE')
  })
  it('GIF、動畫 PNG／WebP 不收', () => {
    expect(codeOf(() => ok(bytes('GIF89a', new Array(20).fill(0)), 'image/gif'))).toBe(
      'UNSUPPORTED_IMAGE_FORMAT',
    )
    expect(codeOf(() => ok(png(10, 10, 'acTL'), 'image/png'))).toBe('UNSUPPORTED_IMAGE_FORMAT')
    expect(codeOf(() => ok(webpVp8x(10, 10, 0x02), 'image/webp'))).toBe('UNSUPPORTED_IMAGE_FORMAT')
  })
  it('HEIC 給專屬提示', () => {
    expect(
      codeOf(() => ok(bytes([0, 0, 0, 24], 'ftypheic', new Array(8).fill(0)), 'image/heic')),
    ).toBe('HEIC_NOT_SUPPORTED')
    expect(codeOf(() => ok(jpeg(10, 10), 'image/heic'))).toBe('HEIC_NOT_SUPPORTED')
  })
  it('完整解碼前就擋下超過 25 MP 或單邊過長的圖（Image Bomb）', () => {
    expect(codeOf(() => ok(png(5000, 5001), 'image/png'))).toBe('IMAGE_DIMENSIONS_EXCEEDED')
    expect(codeOf(() => ok(png(65535, 65535), 'image/png'))).toBe('IMAGE_DIMENSIONS_EXCEEDED')
    expect(codeOf(() => ok(png(20000, 100), 'image/png'))).toBe('IMAGE_DIMENSIONS_EXCEEDED')
    expect(ok(png(5000, 5000), 'image/png').width).toBe(5000)
  })
  it('讀不到尺寸或尺寸為 0 的損毀圖片', () => {
    expect(codeOf(() => ok(png(0, 100), 'image/png'))).toBe('INVALID_IMAGE')
    expect(
      codeOf(() => ok(bytes([0xff, 0xd8, 0xff, 0xe0], new Array(10).fill(0)), 'image/jpeg')),
    ).toBe('INVALID_IMAGE')
  })
})

describe('validateReceiptImage', () => {
  it('只讀檔頭就完成驗證', async () => {
    const file = new Blob([jpeg(1500, 4000)], { type: 'image/jpeg' })
    await expect(validateReceiptImage(file)).resolves.toEqual({
      format: 'jpeg',
      width: 1500,
      height: 4000,
    })
  })
  it('空檔案', async () => {
    await expect(validateReceiptImage(new Blob([]))).rejects.toMatchObject({
      code: 'INVALID_IMAGE',
    })
  })
})

describe('decodedMatchesHeader', () => {
  it('允許 EXIF 旋轉造成的寬高互換，其餘不符視為偽造', () => {
    expect(decodedMatchesHeader({ width: 4032, height: 3024 }, { width: 3024, height: 4032 })).toBe(
      true,
    )
    expect(decodedMatchesHeader({ width: 100, height: 100 }, { width: 8000, height: 8000 })).toBe(
      false,
    )
  })
})
