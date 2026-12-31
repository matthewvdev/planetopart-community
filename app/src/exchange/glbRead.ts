// Only decode the small, local subset needed by a static solid modeller.
// Do not pass arbitrary scenes to the browser's general scene/texture loader.
import { maxFile, maxTriangles } from '../exportLimits.ts'

export type Entry = Record<string, unknown>
export function ensure(
  test: unknown,
  message = 'This GLB is incomplete. Export a binary glTF 2.0 file.',
): asserts test {
  if (!test) throw Error(message)
}
export function entry(value: unknown): Entry {
  ensure(!!value && typeof value === 'object' && !Array.isArray(value))
  return value as Entry
}
export function list(v: unknown, limit = 8192): unknown[] {
  ensure(Array.isArray(v) && v.length <= limit)
  return v
}
export function integer(n: unknown, limit: number) {
  ensure(typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= limit)
  return n
}
export function at(values: unknown[], index: unknown) {
  return entry(values[integer(index, values.length - 1)])
}
export function numbers(v: unknown, count: number) {
  const a = list(v, count)
  ensure(a.length === count && a.every(Number.isFinite))
  return a as number[]
}

const compressed = 'Export a standard GLB with mesh compression turned off.'
const large = 'Choose a scene with at most 150,000 triangles and fewer mesh attributes.'

export function glbReader(bytes: ArrayBuffer) {
  ensure(bytes.byteLength <= maxFile, 'Choose a GLB up to 16 MB.')
  const dv = new DataView(bytes)
  ensure(
    dv.byteLength >= 28 &&
      dv.getUint32(0, true) === 0x46546c67 &&
      dv.getUint32(4, true) === 2 &&
      dv.getUint32(8, true) === dv.byteLength,
  )
  const jsonSize = dv.getUint32(12, true)
  ensure(
    jsonSize > 0 &&
      jsonSize % 4 === 0 &&
      jsonSize + 28 <= dv.byteLength &&
      dv.getUint32(16, true) === 0x4e4f534a,
  )
  ensure(jsonSize <= 4 * 1024 * 1024, 'Simplify the GLB scene or split it into smaller files.')
  const start = 28 + jsonSize
  const len = dv.getUint32(start - 8, true)
  ensure(len % 4 === 0 && start + len === bytes.byteLength && dv.getUint32(start - 4, true) === 0x004e4942)
  let document: Entry
  try {
    document = entry(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes, 20, jsonSize))),
    )
  } catch {
    throw Error('The GLB scene description could not be read.')
  }
  ensure(entry(document.asset).version === '2.0', 'Export the model as glTF 2.0 binary (.glb).')
  const buffer = at(list(document.buffers, 1), 0)
  ensure(
    buffer.uri === undefined && !list(document.images ?? []).some((v) => entry(v).uri !== undefined),
    'Use one self-contained GLB with embedded geometry and images.',
  )
  ensure(
    !list(document.extensionsRequired ?? []).some(
      (v) =>
        v !== 'KHR_materials_unlit' &&
        v !== 'KHR_texture_transform' &&
        v !== 'KHR_materials_pbrSpecularGlossiness',
    ),
    'This GLB needs an unsupported extension. Export a plain, uncompressed GLB.',
  )
  const size = integer(buffer.byteLength, len)
  ensure(len - size <= 3)
  const views = list(document.bufferViews, 16384)
  const accessors = list(document.accessors, 16384)
  const maxCount = 3 * maxTriangles
  let remaining = maxCount * 16
  const cache = new Map<number, Float32Array | Uint32Array>()
  function read(
    view: unknown,
    off: unknown,
    rows: number,
    cols: number,
    component: number,
    packed: boolean,
    put: (i: number, v: number) => void,
  ) {
    const info = at(views, view)
    ensure(info.buffer === 0)
    if (info.extensions !== undefined) {
      const ext = entry(info.extensions)
      ensure(!('EXT_meshopt_compression' in ext || 'KHR_meshopt_compression' in ext), compressed)
    }
    const head = integer(info.byteOffset ?? 0, size)
    const span = integer(info.byteLength, size - head)
    const displacement = integer(off ?? 0, span)
    const w = component === 5121 ? 1 : component === 5123 ? 2 : 4
    ensure([5121, 5123, 5125, 5126].includes(component))
    ensure((head + displacement) % w === 0 && displacement % w === 0)
    const stride = integer(info.byteStride ?? w * cols, 252)
    ensure(stride >= w * cols && (info.byteStride === undefined || (!packed && stride % 4 === 0)))
    ensure(displacement + (rows - 1) * stride + w * cols <= span)
    for (let i = 0, pos = start + head + displacement; i < rows; i++, pos += stride)
      for (let j = 0; j < cols; j++) {
        const index = pos + w * j
        const value =
          component === 5126
            ? dv.getFloat32(index, true)
            : w === 4
              ? dv.getUint32(index, true)
              : w === 2
                ? dv.getUint16(index, true)
                : dv.getUint8(index)
        ensure(Number.isFinite(value), 'The GLB has invalid vertex coordinates.')
        put(i * cols + j, value)
      }
  }
  // Support both regular interleaved data and sparse shape keys from Blender.
  function accessor(index: unknown, cols: 1 | 3) {
    const id = integer(index, accessors.length - 1)
    const item = entry(accessors[id])
    const component = integer(item.componentType, 65535)
    ensure(
      !item.normalized &&
        (cols === 3
          ? item.type === 'VEC3' && component === 5126
          : item.type === 'SCALAR' && [5121, 5123, 5125].includes(component)),
      'Use float vertex positions and unsigned triangle indices in your GLB.',
    )
    const cached = cache.get(id)
    if (cached) return cached
    const count = integer(item.count, maxCount)
    remaining -= count * cols
    ensure(count > 0 && remaining >= 0, large)
    const result = cols === 3 ? new Float32Array(3 * count) : new Uint32Array(count)
    if (item.bufferView !== undefined)
      read(item.bufferView, item.byteOffset, count, cols, component, cols === 1, (i, v) => {
        result[i] = v
      })
    else ensure(!item.byteOffset && item.sparse !== undefined)
    if (item.sparse !== undefined) {
      const sparse = entry(item.sparse)
      const n = integer(sparse.count, count)
      const indices = entry(sparse.indices),
        values = entry(sparse.values)
      const kind = integer(indices.componentType, 65535)
      ensure(n > 0 && [5121, 5123, 5125].includes(kind))
      const map = new Uint32Array(n)
      read(indices.bufferView, indices.byteOffset, n, 1, kind, true, (i, v) => {
        ensure(v < count && (!i || v > map[i - 1]))
        map[i] = v
      })
      read(values.bufferView, values.byteOffset, n, cols, component, true, (i, v) => {
        result[map[Math.floor(i / cols)] * cols + (i % cols)] = v
      })
    }
    cache.set(id, result)
    return result
  }
  return { document, accessor }
}
