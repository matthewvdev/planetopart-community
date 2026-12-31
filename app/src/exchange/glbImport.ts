import { Matrix4, Quaternion, Vector3 } from 'three'
import { boundingBox, type BoundingBox } from '../measurements.ts'
import { maxTriangles } from '../exportLimits.ts'
import { uid } from '../model.ts'
import { maxLayers, type SavedLayers } from '../sculpt/layers.ts'
import { maxTriangles as sculptLimit } from '../sculpt/surface.ts'
import { glbReader, entry, ensure, integer, numbers, list, at, type Entry } from './glbRead.ts'

export type ScenePart = {
  id: string
  name: string
  color: string
  box: BoundingBox
  points: Float64Array
  layers?: SavedLayers
  issue?: string
}
export type SceneData = { name: string; parts: ScenePart[]; notes: string[] }

function cleanName(s: unknown, limit: number, fallback: string) {
  const clean =
    typeof s === 'string'
      ? s
          .replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, ' ')
          .trim()
          .slice(0, limit)
      : ''
  return clean || fallback
}
function transform(node: Entry) {
  if (node.matrix !== undefined) {
    ensure(node.rotation === undefined && node.translation === undefined && node.scale === undefined)
    const a = numbers(node.matrix, 16)
    ensure(a[3] === 0 && a[7] === 0 && a[11] === 0 && a[15] === 1)
    return new Matrix4().fromArray(a)
  }
  const t = numbers(node.translation ?? [0, 0, 0], 3)
  const q = numbers(node.rotation ?? [0, 0, 0, 1], 4)
  const s = numbers(node.scale ?? [1, 1, 1], 3)
  ensure(Math.abs(Math.hypot(...q) - 1) < 0.001, 'The GLB contains an invalid rotation.')
  return new Matrix4().compose(new Vector3(...t), new Quaternion(...q).normalize(), new Vector3(...s))
}
function srgb(x: number) {
  const c = x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055
  return Math.max(0, Math.min(255, Math.round(c * 255)))
    .toString(16)
    .padStart(2, '0')
}
const complex = 'Choose a simpler GLB with up to 500 mesh objects and 150,000 triangles.'
const staticOnly = 'Export static, uncompressed triangle meshes. Apply modifiers and poses first.'
const morphNote =
  'Some shape keys are baked into the current surface. Editable layers need matching vertices, up to eight keys and at most 60,000 triangles per body.'

export function readScene(bytes: ArrayBuffer, filename: string): SceneData {
  const { document: doc, accessor } = glbReader(bytes)
  const nodes = list(doc.nodes, 4096),
    meshes = list(doc.meshes, 1024),
    materials = list(doc.materials ?? [], 4096)
  const notes = new Set<string>()
  if (list(doc.animations ?? []).length)
    notes.add('Only the starting pose is imported. Animation tracks stay in the GLB.')
  if (list(doc.images ?? []).length)
    notes.add('Textures stay in the file. Each object uses a single base color.')
  const parts: ScenePart[] = []
  let remaining = maxTriangles * 3
  let targetBudget = maxTriangles * 3 * maxLayers
  let primitivesLeft = 8192
  const colorOf = (value: unknown) => {
    if (value === undefined) return '#8096b7'
    const material = at(materials, value)
    const pbr = entry(material.pbrMetallicRoughness ?? {})
    const color = numbers(pbr.baseColorFactor ?? [1, 1, 1, 1], 4)
    return '#' + color.slice(0, 3).map(srgb).join('')
  }
  function object(node: Entry, world: Matrix4) {
    ensure(parts.length < 500, complex)
    ensure(node.skin === undefined, staticOnly)
    const mesh = at(meshes, node.mesh)
    const name = cleanName(node.name, 64, cleanName(mesh.name, 64, 'Body ' + (parts.length + 1)))
    const primitives = list(mesh.primitives, 4096)
    const determinant = world.determinant()
    ensure(Number.isFinite(determinant) && determinant !== 0, 'A GLB object has a zero or invalid scale.')
    const m = world.elements
    const colors = new Set<string>()
    const n = list(entry(primitives[0]).targets ?? [], 64).length
    const weights = numbers(node.weights ?? mesh.weights ?? Array(n).fill(0), n)
    ensure(
      weights.every((v) => Math.abs(v) <= 1000),
      'Reduce the GLB shape key weights before importing.',
    )
    const extra =
      mesh.extras && typeof mesh.extras === 'object' && !Array.isArray(mesh.extras) ? entry(mesh.extras) : {}
    const labels = Array.isArray(extra.targetNames) ? extra.targetNames : []
    const muted = Array.isArray(extra.planeToPartMuted) ? extra.planeToPartMuted : []
    let layers: SavedLayers | undefined
    if (n && n <= maxLayers && weights.every((w) => w >= 0 && w <= 1)) {
      layers = {
        version: 1,
        active: n < maxLayers ? -1 : 0,
        vertices: 0,
        items: weights.map((w, i) => {
          const hidden = w === 0 && Number.isInteger(muted[i]) && muted[i] >= 0 && muted[i] <= 100
          return {
            name: cleanName(labels[i], 40, 'Shape ' + (i + 1)),
            amount: hidden ? muted[i] : Math.round(w * 100),
            visible: !hidden,
            offsets: [],
          }
        }),
      }
    }
    const verts = new Map<string, { index: number; marks: number[] }>()
    const xyz: number[] = []
    // Transform directions separately so offsets have no translation. The
    // inverse of the export axis mapping is (x, -z, y), metres to mm.
    function project(x: number, y: number, z: number, origin: number) {
      return [
        (x * m[0] + y * m[4] + z * m[8] + origin * m[12]) * 1000,
        -(x * m[2] + y * m[6] + z * m[10] + origin * m[14]) * 1000,
        (x * m[1] + y * m[5] + z * m[9] + origin * m[13]) * 1000,
      ]
    }
    for (const item of primitives) {
      ensure(--primitivesLeft >= 0, complex)
      const p = entry(item)
      const extensions = entry(p.extensions ?? {})
      ensure((p.mode ?? 4) === 4 && !('KHR_draco_mesh_compression' in extensions), staticOnly)
      const attrs = entry(p.attributes)
      ensure(attrs.POSITION !== undefined, staticOnly)
      colors.add(colorOf(p.material))
      if ('COLOR_0' in attrs) notes.add('Vertex paint is omitted. The object uses its material base color.')
      const points = accessor(attrs.POSITION, 3)
      const indices = p.indices === undefined ? undefined : accessor(p.indices, 1)
      const count = indices?.length ?? points.length / 3
      ensure(count > 0 && count % 3 === 0, staticOnly)
      remaining -= count
      targetBudget -= count * n
      ensure(remaining >= 0 && targetBudget >= 0, complex)
      if (xyz.length / 9 + count / 3 > sculptLimit) layers = undefined
      const targets = list(p.targets ?? [], 64)
      ensure(targets.length === n, 'All primitives of one mesh must have the same number of shape keys.')
      const deltas = targets.map((raw) => {
        const k = entry(raw)
        if (k.POSITION === undefined) return
        const a = accessor(k.POSITION, 3)
        ensure(a.length === points.length, 'A shape key is missing vertices.')
        return a
      })
      for (let j = 0; j < count; j++) {
        const i = determinant < 0 && j % 3 ? j + (j % 3 === 1 ? 1 : -1) : j
        const vertex = 3 * (indices ? indices[i] : i)
        ensure(vertex + 2 < points.length, 'A triangle refers to a missing vertex.')
        let x = points[vertex],
          y = points[vertex + 1],
          z = points[vertex + 2]
        for (let k = 0; k < n; k++) {
          const d = deltas[k]
          if (!d || !weights[k]) continue
          x += weights[k] * d[vertex]
          y += weights[k] * d[vertex + 1]
          z += weights[k] * d[vertex + 2]
        }
        const point = project(x, y, z, 1)
        ensure(
          point.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e8),
          'The GLB extends too far from its origin. Move it closer before exporting.',
        )
        xyz.push(...point)
        if (!layers) continue
        const key = point.join(',')
        const existing = verts.get(key)
        const marks: number[] = []
        for (let k = 0; k < n; k++) {
          const d = deltas[k]
          const delta = d ? project(d[vertex], d[vertex + 1], d[vertex + 2], 0) : [0, 0, 0]
          ensure(
            delta.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e8),
            'One shape key moves too far.',
          )
          marks.push(...delta)
          if (!existing && delta.some((v) => v !== 0)) layers.items[k].offsets.push(verts.size, ...delta)
        }
        if (!existing) verts.set(key, { index: verts.size, marks })
        else if (existing.marks.some((v, k) => v !== marks[k])) layers = undefined
        if (verts.size > 60002) layers = undefined
      }
    }
    if (colors.size > 1) notes.add('Multi-material objects use the first material’s base color.')
    if (layers) layers.vertices = verts.size
    if (n && !layers) notes.add(morphNote)
    if (xyz.length / 9 > sculptLimit)
      notes.add(
        'Objects above 60,000 triangles can be moved and measured. Simplify them in the source app for brush editing.',
      )
    const points = Float64Array.from(xyz)
    const box = boundingBox(points)
    parts.push({ id: uid(), name, color: [...colors][0], box, points, layers })
  }
  const visited = new Set<number>()
  function visit(key: unknown, parent: Matrix4, depth = 0) {
    const id = integer(key, nodes.length - 1)
    ensure(depth <= 64 && !visited.has(id), 'Check the GLB scene hierarchy. Each object needs a single parent.')
    visited.add(id)
    const node = entry(nodes[id])
    ensure(!('EXT_mesh_gpu_instancing' in entry(node.extensions ?? {})), staticOnly)
    const world = parent.clone().multiply(transform(node))
    if (node.mesh !== undefined) object(node, world)
    for (const child of list(node.children ?? [], nodes.length)) visit(child, world, depth + 1)
  }
  let roots: unknown[]
  if (doc.scenes !== undefined) roots = list(at(list(doc.scenes), doc.scene ?? 0).nodes, nodes.length)
  else {
    const children = new Set<unknown>()
    for (const node of nodes)
      for (const k of list(entry(node).children ?? [], nodes.length)) children.add(integer(k, nodes.length - 1))
    roots = nodes.map((_, i) => i).filter((i) => !children.has(i))
  }
  for (const root of roots) visit(root, new Matrix4())
  if (doc.scenes === undefined)
    ensure(visited.size === nodes.length, 'Check the GLB hierarchy for missing roots.')
  ensure(parts.length, 'This scene has no mesh objects. Choose an exported GLB with solid bodies.')
  return { parts, notes: [...notes], name: cleanName(filename.replace(/\.glb$/i, ''), 64, 'Imported scene') }
}
