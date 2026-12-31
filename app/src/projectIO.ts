import type { Drawing, Feature } from './model.ts'

export const maxProjectBytes = 80 * 1024 ** 2
type Geometry = NonNullable<Feature['mesh']>
type Reference = { reuse: number }
type SavedItem = Omit<Feature, 'mesh' | 'sourceSTEP'> & {
  mesh?: Geometry | Reference
  sourceSTEP?: string | Reference
}
type SavedDrawing = Omit<Drawing, 'features'> & { geometryEncoding?: number; features: SavedItem[] }
const same = (a?: number[], b?: number[]) =>
  a === b || (!!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]))

// A pattern can contain hundreds of placements of the same surface. Share only
// immutable geometry. The feature ID, placement and operations stay independent.
export function packedDrawing(doc: Drawing): SavedDrawing {
  const steps = new Map<string, number>()
  const geometries = new Map<string, { index: number; mesh: Geometry }[]>()
  let packed = false
  const features: SavedItem[] = doc.features.map((feature, index) => {
    const { mesh, sourceSTEP } = feature
    const out: SavedItem = { ...feature }
    if (mesh) {
      const p = mesh.positions
      const key = [
        p.length,
        p[0],
        p[p.length >> 1],
        p[p.length - 1],
        ...mesh.size,
        ...mesh.center,
        mesh.resolution,
        mesh.format,
      ].join(',')
      const bucket = geometries.get(key) || []
      const owner = bucket.find(
        ({ mesh: m }) =>
          m === mesh || (m.layers === mesh.layers && same(m.positions, p) && same(m.normals, mesh.normals)),
      )
      if (owner) {
        out.mesh = { reuse: owner.index }
        packed = true
      } else {
        bucket.push({ index, mesh })
        geometries.set(key, bucket)
      }
    }
    if (sourceSTEP) {
      const owner = steps.get(sourceSTEP)
      if (owner === undefined) steps.set(sourceSTEP, index)
      else {
        out.sourceSTEP = { reuse: owner }
        packed = true
      }
    }
    return out
  })
  return { ...doc, features, ...(packed ? { geometryEncoding: 1 } : {}) }
}

// Only accept a direct link to a previous value. No cycles, paths or external resources.
export function unpackDrawing(input: unknown): unknown {
  if (!input || typeof input !== 'object' || !('geometryEncoding' in input)) return input
  const value = input as SavedDrawing
  if (value.geometryEncoding !== 1 || !Array.isArray(value.features) || value.features.length > 500)
    throw Error('This project uses an unsupported geometry format.')
  const bad = (): never => {
    throw Error('This project has a broken geometry reference.')
  }
  const features = value.features.map((f, index) => {
    if (!f || typeof f !== 'object') return bad()
    const owner = (r: Reference) => {
      if (!r || !Number.isInteger(r.reuse) || r.reuse < 0 || r.reuse >= index || Object.keys(r).length !== 1)
        return bad()
      return value.features[r.reuse]
    }
    const item = { ...f }
    if (f.mesh && typeof f.mesh === 'object' && 'reuse' in f.mesh) {
      const m = owner(f.mesh).mesh
      if (!m || typeof m !== 'object' || 'reuse' in m) return bad()
      item.mesh = m
    }
    if (f.sourceSTEP !== undefined && typeof f.sourceSTEP !== 'string') {
      const t = owner(f.sourceSTEP).sourceSTEP
      if (typeof t !== 'string' || !t) return bad()
      item.sourceSTEP = t
    }
    return item
  })
  const { geometryEncoding: _, ...rest } = value
  return { ...rest, features }
}

// Serialize in bounded slices. This also measures UTF-8 bytes on devices
// where a single giant JSON string can exhaust the WebView heap.
export function projectBlob(doc: Drawing, limit = maxProjectBytes) {
  const { features, ...header } = packedDrawing(doc)
  const parts: BlobPart[] = []
  let bytes = 0
  function append(s: string) {
    const encoded = new TextEncoder().encode(s)
    bytes += encoded.length
    if (bytes > limit)
      throw Error(
        'This project exceeds the 80 MB backup limit. Choose Make a copy from the project menu and remove unused bodies from the copy before exporting.',
      )
    parts.push(encoded)
  }
  append(JSON.stringify(header).slice(0, -1) + ',"features":[')
  features.forEach((f, i) => append((i ? ',' : '') + JSON.stringify(f)))
  append(']}')
  return new Blob(parts, { type: 'application/json' })
}

// Older versions pretty-printed every mesh coordinate on its own line.
// Recover these files if their compact JSON fits the normal project budget.
// Process slices so the full expanded text is never held alongside the model.
export async function projectText(file: Blob, limit = maxProjectBytes, chunk = 1024 * 1024) {
  if (file.size <= limit) return file.text()
  const tooBig = () => new Error('The project exceeds 80 MB of model data. Open a smaller backup.')
  if (file.size > limit * 3) throw tooBig()
  const parts: string[] = []
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let space = false,
    quoted = false,
    escape = false,
    last = 0,
    total = 0
  const delimiter = (n: number) => n === 123 || n === 125 || n === 91 || n === 93 || n === 44 || n === 58
  for (let start = 0; start < file.size; start += chunk) {
    const data = new Uint8Array(await file.slice(start, start + chunk).arrayBuffer())
    const compact = new Uint8Array(data.length + 1)
    let used = 0
    for (const byte of data) {
      if (quoted) {
        if (escape) escape = false
        else if (byte === 92) escape = true
        else if (byte === 34) quoted = false
      } else {
        if (byte === 32 || byte === 9 || byte === 10 || byte === 13) {
          space = true
          continue
        }
        // Do not inadvertently turn an invalid "1 2" into the number 12.
        if (space && last && !delimiter(last) && !delimiter(byte)) compact[used++] = 32
        space = false
        if (byte === 34) quoted = true
      }
      compact[used++] = byte
      last = byte
    }
    total += used
    if (total > limit) throw tooBig()
    parts.push(decoder.decode(compact.subarray(0, used), { stream: true }))
  }
  parts.push(decoder.decode())
  return parts.join('')
}
