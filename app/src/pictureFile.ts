/**
 * A picture file as pixels. For a browser, or a worker of one, because it is the browser that unpacks the file.
 *
 *   pictureInfo(bytes)            what kind of file it is and how large the picture is, from its first bytes
 *   await pixelsOf(bytes)         the picture, turned the way it was taken
 *
 * A file of a few kilobytes can hold a picture of a billion pixels. So its size is looked up before anything is unpacked.
 * Only the decoded pixels are used for tracing and preview.
 */
import { maxFile } from './exportLimits.ts'
import { MOST_PIXELS, type Pixels } from './pictures.ts'

export const PICTURE_FILES = ['png', 'jpg', 'jpeg', 'webp', 'gif']
export const isPicture = (name: string) =>
  name.includes('.') && PICTURE_FILES.includes(name.slice(name.lastIndexOf('.') + 1).toLowerCase())
export interface PictureInfo {
  type: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'
  width: number
  height: number
}
export function pictureInfo(file: ArrayBuffer | Uint8Array): PictureInfo | undefined {
  const b = file instanceof Uint8Array ? file : new Uint8Array(file),
    v = new DataView(b.buffer, b.byteOffset, b.byteLength),
    word = (at: number, n = 4) => String.fromCharCode(...b.subarray(at, at + n))
  if (b.length < 30) return
  if (
    v.getUint32(0) === 0x89504e47 &&
    v.getUint32(4) === 0x0d0a1a0a &&
    v.getUint32(8) === 13 &&
    word(12) === 'IHDR'
  )
    return { type: 'image/png', width: v.getUint32(16), height: v.getUint32(20) }
  if (word(0, 6) === 'GIF87a' || word(0, 6) === 'GIF89a')
    return { type: 'image/gif', width: v.getUint16(6, true), height: v.getUint16(8, true) }
  if (word(0) === 'RIFF' && word(8) === 'WEBP') {
    const type = 'image/webp',
      three = (at: number) => b[at] + (b[at + 1] << 8) + (b[at + 2] << 16) + 1
    if (word(12) === 'VP8X' && v.getUint32(16, true) === 10)
      return { type, width: three(24), height: three(27) }
    if (word(12) === 'VP8L' && b[20] === 0x2f) {
      const bits = v.getUint32(21, true)
      return { type, width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
    }
    if (word(12) === 'VP8 ' && b[23] === 0x9d && b[24] === 1 && b[25] === 0x2a)
      return { type, width: v.getUint16(26, true) & 0x3fff, height: v.getUint16(28, true) & 0x3fff }
    return
  }
  if (v.getUint16(0) !== 0xffd8) return
  // A JPG is a list of parts. One of them starts the picture and has its size.
  for (let at = 2; at + 9 < b.length && b[at] === 0xff;) {
    const kind = b[at + 1]
    if (kind === 0xff) at++
    else if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind))
      return { type: 'image/jpeg', width: v.getUint16(at + 7), height: v.getUint16(at + 5) }
    else at += 2 + v.getUint16(at + 2)
  }
}
/** px. A trace needs no more on the longer side. */
const ENOUGH = 2400
export async function pixelsOf(
  file: ArrayBuffer | Uint8Array<ArrayBuffer>,
): Promise<Pixels & { data: Uint8ClampedArray<ArrayBuffer> }> {
  if (file.byteLength > maxFile) throw Error('Pictures can be up to 16 MB.')
  const info = pictureInfo(file)
  if (!info || !info.width || !info.height) throw Error('Choose a PNG, JPG, WebP or GIF picture.')
  if (info.width * info.height > MOST_PIXELS) throw Error('Use a picture of up to 50 megapixels.')
  if (typeof createImageBitmap !== 'function')
    throw Error('This browser cannot decode pictures. Try an SVG file.')
  const bitmap = await createImageBitmap(new Blob([file], { type: info.type })).catch(() => {
    throw Error('This picture cannot be read. The file may be damaged.')
  })
  try {
    if (bitmap.width * bitmap.height > MOST_PIXELS) throw Error('Use a picture of up to 50 megapixels.')
    // An EXIF quarter turn can swap width and height.
    if (
      (bitmap.width !== info.width || bitmap.height !== info.height) &&
      (bitmap.width !== info.height || bitmap.height !== info.width)
    )
      throw Error('The picture size does not match its header. Try exporting a new PNG.')
    const by = Math.min(1, ENOUGH / Math.max(bitmap.width, bitmap.height)),
      width = Math.max(1, Math.round(bitmap.width * by)),
      height = Math.max(1, Math.round(bitmap.height * by)),
      canvas =
        typeof OffscreenCanvas === 'undefined'
          ? Object.assign(document.createElement('canvas'), { width, height })
          : new OffscreenCanvas(width, height),
      g = canvas.getContext('2d', { willReadFrequently: true }) as
        CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
    if (!g) throw Error('This browser cannot unpack pictures.')
    g.imageSmoothingQuality = 'high'
    g.drawImage(bitmap, 0, 0, width, height)
    return { width, height, data: g.getImageData(0, 0, width, height).data }
  } finally {
    bitmap.close()
  }
}
