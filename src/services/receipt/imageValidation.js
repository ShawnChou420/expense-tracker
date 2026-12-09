// 收據圖片安全驗證（Receipt OCR v1.1 §5–6）：所有圖片都視為不可信任的輸入。
// 順序：檔案大小 → 讀檔頭判斷真實格式（magic bytes）→ 與 MIME type 比對 →
//       從檔頭讀出寬高（完整解碼前就擋下超大像素的 Image Bomb）→ 交給解碼。
// 不能只看 accept、MIME type 或副檔名；這裡全部只讀檔頭，不解碼、不執行任何內容。

/** 原始檔案上限 15 MB：相機原圖通常 2–12 MB */
export const MAX_FILE_BYTES = 15 * 1024 * 1024
/** 原始圖片像素上限 25 MP */
export const MAX_SOURCE_PIXELS = 25_000_000
/** 單邊上限：避免極端長寬比（例如 1×25,000,000）造成 canvas 失敗 */
export const MAX_SOURCE_EDGE = 16_384
/**
 * 讀取檔頭的位元組數。JPEG 的尺寸（SOF）在 EXIF 之後，iPhone 照片的 EXIF＋縮圖通常 < 100 KB，
 * 讀 1 MB 很寬裕；超過還找不到尺寸就拒絕，不冒險直接解碼。
 */
export const HEADER_BYTES = 1024 * 1024

/** 第一版允許的格式與對應 MIME type */
const ALLOWED = /** @type {const} */ ({
  jpeg: ['image/jpeg', 'image/jpg', 'image/pjpeg'],
  png: ['image/png'],
  webp: ['image/webp'],
})

/**
 * @typedef {'IMAGE_TOO_LARGE' | 'IMAGE_DIMENSIONS_EXCEEDED' | 'UNSUPPORTED_IMAGE_FORMAT'
 *   | 'HEIC_NOT_SUPPORTED' | 'INVALID_IMAGE'} ImageValidationCode
 */

export class ImageValidationError extends Error {
  /** @param {ImageValidationCode} code */
  constructor(code) {
    super(code)
    this.name = 'ImageValidationError'
    this.code = code
  }
}

/**
 * 依檔頭判斷真實格式。只回傳已知格式名稱，不認得就是 null。
 * @param {Uint8Array} bytes
 * @returns {'jpeg' | 'png' | 'webp' | 'gif' | 'heic' | 'avif' | 'bmp' | 'tiff' | 'pdf' | 'zip' | 'svg' | null}
 */
export function sniffImageFormat(bytes) {
  const at = (offset, signature) =>
    signature.every((value, index) => bytes[offset + index] === value)
  const ascii = (offset, length) => String.fromCharCode(...bytes.subarray(offset, offset + length))
  if (bytes.length < 12) return null
  if (at(0, [0xff, 0xd8, 0xff])) return 'jpeg'
  if (at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'webp'
  if (ascii(0, 4) === 'GIF8') return 'gif'
  if (ascii(4, 4) === 'ftyp') {
    const brand = ascii(8, 4)
    if (/^(avif|avis)$/.test(brand)) return 'avif'
    if (/^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(brand)) return 'heic'
    return null
  }
  if (at(0, [0x42, 0x4d])) return 'bmp'
  if (at(0, [0x49, 0x49, 0x2a, 0x00]) || at(0, [0x4d, 0x4d, 0x00, 0x2a])) return 'tiff'
  if (ascii(0, 5) === '%PDF-') return 'pdf'
  if (at(0, [0x50, 0x4b, 0x03, 0x04])) return 'zip'
  // SVG／HTML／XML 都是文字：開頭（略過 BOM 與空白）是 '<' 就一律當成標記語言拒絕
  let start = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0
  while (start < 64 && /\s/.test(String.fromCharCode(bytes[start] ?? 0))) start += 1
  if (bytes[start] === 0x3c) return 'svg'
  return null
}

const u16be = (b, o) => (b[o] << 8) | b[o + 1]
const u16le = (b, o) => b[o] | (b[o + 1] << 8)
const u24le = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)
const u32be = (b, o) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3]

/**
 * 從檔頭讀出寬高與是否為動畫，不解碼像素。讀不到時回傳 null。
 * @param {Uint8Array} bytes
 * @param {'jpeg' | 'png' | 'webp'} format
 * @returns {{ width: number, height: number, animated: boolean } | null}
 */
export function readImageHeader(bytes, format) {
  if (format === 'png') {
    // 8 bytes 簽章 + IHDR chunk（長度 13、型別 'IHDR'），寬高各 4 bytes big-endian
    if (bytes.length < 33 || String.fromCharCode(...bytes.subarray(12, 16)) !== 'IHDR') return null
    // 有 acTL chunk 的是 APNG（動畫），第一版不收
    const animated = findPngChunk(bytes, 'acTL')
    return { width: u32be(bytes, 16), height: u32be(bytes, 20), animated }
  }
  if (format === 'webp') {
    if (bytes.length < 30) return null
    const chunk = String.fromCharCode(...bytes.subarray(12, 16))
    if (chunk === 'VP8X') {
      const flags = bytes[20]
      return {
        width: u24le(bytes, 24) + 1,
        height: u24le(bytes, 27) + 1,
        animated: Boolean(flags & 0x02),
      }
    }
    if (chunk === 'VP8 ') {
      // 有損：frame tag 之後的起始碼 9D 01 2A，接著 14 bit 寬高
      if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null
      return {
        width: u16le(bytes, 26) & 0x3fff,
        height: u16le(bytes, 28) & 0x3fff,
        animated: false,
      }
    }
    if (chunk === 'VP8L') {
      if (bytes[20] !== 0x2f) return null
      const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24)
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, animated: false }
    }
    return null
  }
  // JPEG：逐一走過 marker 區段找 SOF。迴圈次數受檔頭長度限制，不會無限迴圈。
  let offset = 2
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) return null
    const marker = bytes[offset + 1]
    if (marker === 0xff) {
      offset += 1 // 填充位元組
      continue
    }
    if (marker === 0xd9 || marker === 0xda) return null // 影像結束或資料開始前都沒有 SOF
    const length = u16be(bytes, offset + 2)
    if (length < 2) return null
    // SOF0–SOF15，排除 DHT(C4)、JPG(C8)、DAC(CC)
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: u16be(bytes, offset + 5), width: u16be(bytes, offset + 7), animated: false }
    }
    offset += 2 + length
  }
  return null
}

/**
 * @param {Uint8Array} bytes
 * @param {string} type
 */
function findPngChunk(bytes, type) {
  let offset = 8
  // 只看檔頭範圍內、IDAT（像素資料）之前的 chunk
  for (let guard = 0; guard < 1000 && offset + 8 <= bytes.length; guard += 1) {
    const length = u32be(bytes, offset)
    const name = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8))
    if (name === type) return true
    if (name === 'IDAT' || name === 'IEND') return false
    offset += 12 + length
  }
  return false
}

/**
 * 檢查檔頭（純函式，方便測試）。通過時回傳格式與尺寸。
 * @param {Uint8Array} bytes 檔案開頭（最多 HEADER_BYTES）
 * @param {{ type?: string, size: number }} file
 */
export function validateImageBytes(bytes, file) {
  if (!(file.size > 0)) throw new ImageValidationError('INVALID_IMAGE')
  if (file.size > MAX_FILE_BYTES) throw new ImageValidationError('IMAGE_TOO_LARGE')
  const format = sniffImageFormat(bytes)
  if (format === 'heic' || format === 'avif') throw new ImageValidationError('HEIC_NOT_SUPPORTED')
  if (format !== 'jpeg' && format !== 'png' && format !== 'webp')
    throw new ImageValidationError(format ? 'UNSUPPORTED_IMAGE_FORMAT' : 'INVALID_IMAGE')
  // 有些 Android 相簿不給 MIME type（空字串）就只看檔頭；有給就必須與檔頭一致
  const type = String(file.type || '').toLowerCase()
  if (type && !(/** @type {readonly string[]} */ (ALLOWED[format]).includes(type))) {
    throw new ImageValidationError(
      /^image\/hei[cf]/.test(type) ? 'HEIC_NOT_SUPPORTED' : 'INVALID_IMAGE',
    )
  }
  const header = readImageHeader(bytes, format)
  if (!header || !(header.width > 0) || !(header.height > 0))
    throw new ImageValidationError('INVALID_IMAGE')
  if (header.animated) throw new ImageValidationError('UNSUPPORTED_IMAGE_FORMAT')
  if (
    header.width > MAX_SOURCE_EDGE ||
    header.height > MAX_SOURCE_EDGE ||
    header.width * header.height > MAX_SOURCE_PIXELS
  )
    throw new ImageValidationError('IMAGE_DIMENSIONS_EXCEEDED')
  return { format, width: header.width, height: header.height }
}

/**
 * 解碼後再比對一次：實際尺寸必須與檔頭相符（EXIF 旋轉 90° 時寬高互換）。
 * @param {{ width: number, height: number }} header
 * @param {{ width: number, height: number }} decoded
 */
export function decodedMatchesHeader(header, decoded) {
  return (
    (decoded.width === header.width && decoded.height === header.height) ||
    (decoded.width === header.height && decoded.height === header.width)
  )
}

/**
 * 讀檔頭並驗證。只讀前 1 MB，不把整張圖讀進記憶體。
 * @param {Blob & { type?: string }} file
 */
export async function validateReceiptImage(file) {
  if (!file || !(file.size > 0)) throw new ImageValidationError('INVALID_IMAGE')
  if (file.size > MAX_FILE_BYTES) throw new ImageValidationError('IMAGE_TOO_LARGE')
  const buffer = await file.slice(0, HEADER_BYTES).arrayBuffer()
  return validateImageBytes(new Uint8Array(buffer), file)
}
