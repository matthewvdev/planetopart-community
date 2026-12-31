import { Quaternion, Vector3 } from 'three'
import { expand, type Drawing, type SolidMesh } from './model.ts'
import { solidHistory } from './edgeFinish.ts'
import {
  frameOf,
  planeOf,
  toPlane,
  toWorld,
  dot,
  cross,
  move,
  motionAround,
  type Motion,
  type Vec3,
} from './planes.ts'
import { transformBodies } from './transform.ts'
import { pickEdge } from './inspect.ts'
import type { FaceSelection } from './selection.ts'
import type { EdgeSeed } from './edgePick.ts'

export type AlignRef = {
  id: string
  center: Vec3
  normal: Vec3
  tap: Vec3
  patch?: number
  diameter?: number
  ring?: Vec3[]
}
export type AlignSettings = {
  moving?: AlignRef
  fixed?: AlignRef
  mode: 'centers' | 'plane' | 'points'
  gap: number
  u: number
  v: number
  spin: number
  flip: boolean
  copy: boolean
}
export type AlignState = AlignSettings & {
  slot: 'moving' | 'fixed' | 'review'
  before?: boolean
  previous: string
  plan?: ReturnType<typeof planAlignment>
  error?: string
}
export const alignmentDefaults: AlignSettings = {
  mode: 'centers',
  gap: 0,
  u: 0,
  v: 0,
  spin: 0,
  flip: false,
  copy: false,
}
const xyz = (p: Float32Array, k: number): Vec3 => [p[k], p[k + 1], p[k + 2]]
const plus = (a: Vec3, b: Vec3, scale = 1): Vec3 => [
  a[0] + b[0] * scale,
  a[1] + b[1] * scale,
  a[2] + b[2] * scale,
]
const minus = (a: Vec3, b: Vec3) => plus(a, b, -1)
const unit = (v: Vec3): Vec3 => {
  const n = Math.hypot(...v)
  if (!Number.isFinite(n) || n < 1e-12) throw Error('Choose a larger face or rim.')
  const q = v.map((k) => k / n) as Vec3
  // A small display triangle on an axial plane can introduce a few ulps.
  return q.map((k) => (Math.abs(k) < 1e-8 ? 0 : Math.abs(k) > 1 - 1e-15 ? Math.sign(k) : k)) as Vec3
}
const orient = (v: Vec3, hint: Vec3): Vec3 => (dot(v, hint) < 0 ? [-v[0], -v[1], -v[2]] : v)
const vec = (a: Vec3) => new Vector3(...a)
export function alignFace(sel: FaceSelection): AlignRef {
  if (!sel.flat) throw Error('Choose a flat face or a circular rim.')
  const mesh = sel.mesh,
    p = mesh.positions
  const indexes: number[] = []
  let sum: Vec3 = [0, 0, 0]
  for (let i = 0; i < mesh.owners.length; i++) {
    if (mesh.patches?.[i] !== sel.patch) continue
    indexes.push(i)
    const at = 9 * i,
      a = xyz(p, at)
    sum = plus(sum, cross(minus(xyz(p, at + 3), a), minus(xyz(p, at + 6), a)))
  }
  const normal = orient(unit(sum), sel.normal)
  const { plane } = planeOf(normal)
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity]
  for (const i of indexes)
    for (let j = 0; j < 9; j += 3) {
      const q = toPlane(plane, xyz(p, i * 9 + j))
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], q[k])
        max[k] = Math.max(max[k], q[k])
      }
    }
  if (max[2] - min[2] > Math.max(0.0002, Math.abs(max[2]) * 5e-7))
    throw Error('Choose a flat face or a circular rim.')
  const center = toWorld(plane, min.map((n, k) => (n + max[k]) * 0.5) as Vec3)
  return { id: mesh.id, center, normal, patch: sel.patch, tap: sel.point }
}
export function alignRim(mesh: SolidMesh, seed: EdgeSeed): AlignRef | undefined {
  const edge = pickEdge(mesh, seed.index)
  if (!edge?.center || !edge.diameter) return
  const { chain, center, diameter } = edge
  const axis = unit(cross(minus(chain[0], center), minus(chain[Math.floor(chain.length / 4)], center)))
  // Resolve direction using the local end plane that borders the rim. An
  // inner bore and a boss close on the same plane can have opposite winding.
  const p = mesh.positions,
    tol = Math.max(0.0001, diameter * 0.0001, Math.hypot(...center) * 4e-7)
  let direction: Vec3 | undefined,
    low = Infinity,
    high = -Infinity,
    best = 0
  for (let at = 0; at < p.length; at += 9) {
    const vertices = [xyz(p, at), xyz(p, at + 3), xyz(p, at + 6)]
    let level = 0,
      touch = 0
    for (const a of vertices) {
      const q = minus(a, center),
        h = dot(q, axis)
      low = Math.min(low, h)
      high = Math.max(high, h)
      if (Math.abs(h) <= tol) level++
      if (Math.abs(Math.hypot(...q) - diameter / 2) <= tol) touch++
    }
    if (level !== 3 || touch < 2) continue
    const n = cross(minus(vertices[1], vertices[0]), minus(vertices[2], vertices[0]))
    const area = dot(n, axis)
    if (Math.abs(area) > best) {
      best = Math.abs(area)
      direction = n
    }
  }
  const normal = orient(axis, direction || (high > -low ? [-axis[0], -axis[1], -axis[2]] : axis))
  return { id: mesh.id, center, normal, diameter, ring: chain, tap: seed.point }
}
// The preview mesh uses Float32. Recover the full-precision plane and
// cylinder axis at a matching native cap, including repeated cuts and
// Boolean operands. Other picks keep their measured surface reference.
export function nativeReference(doc: Drawing, ref: AlignRef): AlignRef {
  const root = doc.features.find((f) => f.id === ref.id)
  if (!root) return ref
  const faces = expand(solidHistory(doc, root).features).filter(
    (f) => !f.hidden && f.h && !f.mesh && !f.revolve,
  )
  const tol = Math.max(0.000006, (Math.hypot(...ref.center) + (ref.diameter || 0)) * 6e-7)
  let closest = Infinity,
    out = ref
  for (const f of faces) {
    const n = frameOf(f.plane).z
    if (Math.abs(dot(n, ref.normal)) < 1 - 1e-9) continue
    const [x, y, z] = toPlane(f.plane, ref.center)
    const [tx, ty] = toPlane(f.plane, ref.tap)
    const layers = [f.z, f.z + f.h]
    const drill = f.drill
    if (drill) {
      const entry = drill.entry ?? (drill.side === 1 ? f.z + f.h : f.z)
      layers.push(entry)
      if (drill.style === 'bore') layers.push(entry - drill.side * drill.depth)
    }
    if (f.through && ref.diameter) {
      for (const neighbor of faces) {
        if (neighbor.through || (neighbor.plane || 'xy') !== (f.plane || 'xy')) continue
        layers.push(neighbor.z, neighbor.z + neighbor.h)
      }
    }
    const level = layers.reduce((a, b) => (Math.abs(b - z) < Math.abs(a - z) ? b : a))
    const depth = Math.abs(level - z)
    if (depth > tol) continue
    const off = Math.hypot(x - f.x, y - f.y)
    const normal = orient(n, ref.normal)
    if (ref.diameter) {
      if (f.shape !== 'circle' || off > tol) continue
      const sizes = [f.w]
      if (drill && drill.style !== 'plain') sizes.push(drill.head)
      const diameter = sizes.reduce((a, b) =>
        Math.abs(b - ref.diameter!) < Math.abs(a - ref.diameter!) ? b : a,
      )
      const radiusError = Math.abs(diameter - ref.diameter)
      const score = depth + off + radiusError
      if (radiusError > 2 * tol || score >= closest) continue
      const r = (diameter * 0.5) / (Math.hypot(tx - f.x, ty - f.y) || 1)
      out = {
        ...ref,
        normal,
        diameter,
        center: toWorld(f.plane, [f.x, f.y, level]),
        tap: toWorld(f.plane, [f.x + (tx - f.x) * r, f.y + (ty - f.y) * r, level]),
      }
      closest = score
    } else {
      const score = depth + Math.min(tol, off)
      if (score >= closest) continue
      const center = toWorld(f.plane, [off < tol ? f.x : x, off < tol ? f.y : y, level])
      out = { ...ref, normal, center, tap: toWorld(f.plane, [tx, ty, level]) }
      closest = score
    }
  }
  return out
}
export function setReference(state: AlignState, ref: AlignRef): AlignState {
  const slot = state.slot === 'moving' ? 'moving' : 'fixed'
  if (state[slot === 'moving' ? 'fixed' : 'moving']?.id === ref.id)
    throw Error('Select the other body. A part cannot move onto itself.')
  const next = { ...state, [slot]: ref, before: false, error: undefined, plan: undefined }
  next.slot = next.moving && next.fixed ? 'review' : next.moving ? 'fixed' : 'moving'
  return next
}
function rotation(source: Vec3, dest: Vec3, turn: number, axis: Vec3) {
  const a = vec(unit(source)),
    b = vec(unit(dest))
  const q = new Quaternion()
  if (a.dot(b) < -1 + 1e-13) {
    q.setFromAxisAngle(vec(frameOf(planeOf(source).plane).x), Math.PI)
  } else q.setFromUnitVectors(a, b)
  if (turn) q.premultiply(new Quaternion().setFromAxisAngle(vec(axis), (turn * Math.PI) / 180))
  q.normalize()
  if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w)
  const size = Math.hypot(q.x, q.y, q.z)
  if (size < 1e-12) return { axis: [0, 0, 1] as Vec3, angle: 0 }
  const angle = (Math.atan2(size, q.w) * 360) / Math.PI,
    quarter = Math.round(angle / 90) * 90
  return { axis: unit([q.x, q.y, q.z]), angle: Math.abs(quarter - angle) < 1e-8 ? quarter : angle }
}
export function planAlignment(doc: Drawing, d: AlignSettings) {
  const { moving: a, fixed: b, gap, u, v, flip, spin, copy } = d
  if (!a || !b) throw Error('Pick both a moving and a fixed reference.')
  if (a.id === b.id) throw Error('Pick references on different bodies.')
  if ([gap, u, v, spin].some((n) => !Number.isFinite(n))) throw Error('Check the distances and angle.')
  const root = doc.features.find((f) => f.id === a.id && f.op === 'new' && !f.hidden && f.h > 0)
  if (!root || !doc.features.some((f) => f.id === b.id && f.op === 'new' && !f.hidden && f.h > 0))
    throw Error('Choose two visible bodies.')
  const z = unit(b.normal),
    x = frameOf(planeOf(z).plane).x,
    y = cross(z, x)
  const dir: Vec3 = flip ? z : [-z[0], -z[1], -z[2]]
  const { axis, angle } = rotation(a.normal, dir, spin, z)
  const pivot = toWorld(root.plane, [root.x, root.y, root.z + root.h / 2])
  const source = d.mode === 'points' ? a.tap : a.center
  const anchor =
    d.mode === 'points'
      ? b.tap
      : d.mode === 'plane'
        ? plus(source, z, dot(minus(b.center, source), z))
        : b.center
  const end = plus(plus(plus(anchor, x, u), y, v), z, gap)
  const by = minus(end, move(motionAround(axis, angle, pivot), source))
  const motion: Motion = motionAround(axis, angle, pivot, by)
  const delta = transformBodies(doc, [root], { by, axis, angle, copy })
  const selected = delta.selected || root.id
  return { delta: { ...delta, selected }, motion, anchor, end, normal: z, source, selected }
}
