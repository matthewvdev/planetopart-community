import { validLayers, type SavedLayers } from './sculpt/layers.ts'
import { validLoop } from './validLoop.ts'
export { validLoop } from './validLoop.ts'
import { readParts, type BuiltPart } from './mechanicalRecords.ts'
import { edgeOptionsValid, type EdgeOption } from './edgeOptions.ts'
import { savedBin, type BinSpec } from './binLayout.ts'
import { validGuides, type Construction } from './construction.ts'
import { unpackDrawing } from './projectIO.ts'
import { validFaceOperation, type FaceOperation } from './faceOperation.ts'
import { canCenter, canTaper, draftLimits, sketchLevel } from './extrusion.ts'
import { validSheets, type SavedSheet } from './sheet.ts'
import { savedParameters, type Parameters } from './variables.ts'
import { checkDrill, type Drill } from './drill.ts'
import type { Curve } from './sketchTools.ts'
import { carry, isMain, motionBetween, settle, toPlane, toWorld, validPlane, type Plane } from './planes.ts'
import { curves as sketchCurves, readSketch } from './sketch.ts'
import { validSplines, type Splines } from './smooth.ts'
import {
  validSketch,
  validSweep,
  validCurve,
  validLink,
  type PathLink,
  type WireSketch,
  type Sweep,
} from './pathTypes.ts'
import { validFace, type FaceRef } from './faces.ts'
import { facetOutlines, validOutlines, type ProfileOutline } from './profileOutlines.ts'

export type ProfileRule = {
  type: 'fixed' | 'horizontal' | 'vertical' | 'length' | 'equal' | 'parallel' | 'perpendicular'
  i: number
  j?: number
  value?: number
}
export type { Plane } from './planes.ts'
export type Profile = 'rect' | 'circle' | 'polygon'
export interface LoftSection {
  shape: Profile
  w: number
  d: number
  radius: number
  rotation: number
  x: number
  y: number
  z: number
  points?: [number, number][]
}
export interface Loft {
  sections: LoftSection[]
  ruled: boolean
}
export function validLoft(value: Loft) {
  if (
    !value ||
    typeof value.ruled !== 'boolean' ||
    !Array.isArray(value.sections) ||
    value.sections.length < 2 ||
    value.sections.length > 8
  )
    return false
  let vertices = 0
  return value.sections.every((p, i) => {
    if (
      !p ||
      !['rect', 'circle', 'polygon'].includes(p.shape) ||
      ![p.x, p.y, p.z, p.rotation, p.radius, p.w, p.d].every(
        (n) => Number.isFinite(n) && Math.abs(n) <= 10000,
      ) ||
      p.w < 0.1 ||
      p.d < 0.1 ||
      p.radius < 0 ||
      p.radius > Math.min(p.w, p.d) / 2 ||
      (p.shape === 'circle' && p.d !== p.w) ||
      (i ? p.z - value.sections[i - 1].z < 0.0999999 : p.z !== 0 || p.x !== 0 || p.y !== 0)
    )
      return false
    if (p.shape !== 'polygon') return p.points === undefined
    if (
      !Array.isArray(p.points) ||
      (vertices += p.points.length) > 512 ||
      p.points.some(
        (pair) =>
          !Array.isArray(pair) ||
          pair.length !== 2 ||
          pair.some((n) => !Number.isFinite(n) || Math.abs(n) > 0.501),
      )
    )
      return false
    return validLoop(p.points)
  })
}
export type Operation = 'new' | 'join' | 'cut' | 'intersect'
export type Finish = 'chamfer' | 'fillet'
export type EdgeFinish = { kind: Finish; keys: string[]; size: number; detail?: EdgeOption }
export type Rim = 'top' | 'bottom' | 'both'
export interface Combine {
  syncHeight?: boolean
  id: string
  a: string
  b: string
  op: 'join' | 'cut' | 'intersect'
  hidden: boolean
}
export interface Feature {
  plane?: Plane
  revolve?: { angle: number; offset: number }
  shell?: { wall: number; open: Rim }
  through?: boolean
  drill?: Drill
  equalSides?: boolean
  symmetric?: boolean
  draft?: number
  rules?: ProfileRule[]
  edgeFinish?: EdgeFinish
  faceOperation?: FaceOperation
  sourceSTEP?: string
  /** Zero-based solid index in an imported multi-solid STEP file. */
  sourcePart?: number
  pathLink?: PathLink
  curveLoop?: Curve[]
  /** Further outlines of the same profile, islands and holes, in the frame of points and curveLoop. See profileOutlines.ts. */
  outlines?: ProfileOutline[]
  /** The splines behind the arcs of curveLoop and of all outlines, for STEP. See smooth.ts. */
  splines?: Splines
  sweep?: Sweep
  loft?: Loft
  sculpted?: true
  mesh?: {
    layers?: SavedLayers
    format?: 'glb'
    positions: number[]
    normals?: number[]
    resolution?: number
    center: [number, number, number]
    size: [number, number, number]
  }
  points?: [number, number][]
  id: string
  name: string
  shape: Profile
  op: Operation
  body: string // id of root feature, self if new
  x: number
  y: number
  z: number // center XY, base z
  w: number
  d: number
  h: number // local widths, diameter for circle, positive height. zero = sketch only
  rotation: number // degrees ccw around z at center
  radius: number // rect XY rounding
  finish: Finish
  rim: Rim
  size: number // size 0 = none. Before booleans
  color: string
  hidden: boolean
}
export interface SolidMesh {
  /** Connected display face label per triangle. Valid only for this mesh. */
  patches?: Uint32Array
  otherSide?: boolean
  section?: { area: number; loops: [number, number][][] }
  id: string // body root
  positions: Float32Array // non-indexed triangles
  normals: Float32Array
  edges: Float32Array // line segments
  owners: string[] // one feature id per triangle
  volume: number // mm^3
}

export interface Feature {
  // The feature's x,y is the center of the array. For a bolt circle,
  // rotation is the start angle, measured from local +X toward +Y.
  pattern?:
    | { dx: number; dy: number; count?: never; diameter?: never }
    | { count: number; diameter: number; dx?: never; dy?: never }
  // A supported sketch moves with its support's upper plane.
  support?: string
  // The face it lies on, when it was drawn on a clicked one. follow() keeps it there.
  on?: FaceRef
  /** Apply to the output of this Combine, before any later operation. */
  after?: string
}
export type Tool =
  | 'select'
  | 'vertices'
  | 'regions'
  | 'regular'
  | 'slot'
  | 'freehand'
  | Profile
  | 'extrude'
  | Finish
  | 'move'
  | 'measure'
  | 'combine'
  | 'revolve'
  | 'loft'
  | 'construction'
  | 'section'
  | 'edges'
  | 'path'
  | 'holes'
  | 'sweep'
export interface Drawing {
  mechanical?: BuiltPart[]
  bin?: BinSpec
  planes?: Construction[]
  sheets?: SavedSheet[]
  parameters?: Parameters
  paths?: WireSketch[]
  combines?: Combine[]
  id: string
  name: string
  features: Feature[]
  selected: string
  modified: number
}
export const round = (x: number) => Math.round(x * 1000) / 1000
export const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x))
export const uid = () => Math.random().toString(36).slice(2, 11)
export const colors = ['#b3c1d3', '#6793ed', '#50b7b4', '#f0a655', '#d67780', '#566378']
export const base: Feature = {
  id: 'plate',
  name: 'Base plate',
  shape: 'rect',
  op: 'new',
  body: 'plate',
  x: 0,
  y: 0,
  z: 0,
  w: 116,
  d: 80,
  h: 15,
  rotation: 0,
  radius: 12,
  finish: 'chamfer',
  rim: 'both',
  size: 1.4,
  color: colors[0],
  hidden: false,
}
export const sample = (): Drawing => {
  const boss: Feature = {
    ...base,
    id: 'boss',
    name: 'Raised collar',
    shape: 'circle',
    op: 'join',
    w: 56,
    d: 56,
    h: 18,
    z: 15,
    radius: 0,
    rim: 'top',
    size: 2,
    support: 'plate',
  }
  const bore: Feature = {
    ...boss,
    id: 'bore',
    name: 'Center bore',
    through: true,
    op: 'cut',
    w: 31,
    d: 31,
    z: -2,
    h: 40,
    size: 0,
    support: undefined,
  }
  const holes: Feature = {
    ...bore,
    id: 'holes',
    name: 'Mounting holes',
    w: 9,
    d: 9,
    pattern: { dx: 88, dy: 52 },
  }
  const seats: Feature = {
    ...holes,
    id: 'seats',
    name: 'Counterbores',
    through: false,
    w: 16,
    d: 16,
    h: 5,
    z: 10,
    support: 'plate',
  }
  return {
    id: uid(),
    name: 'Bearing mount',
    modified: Date.now(),
    features: [base, boss, bore, holes, seats],
    selected: 'boss',
  }
}
// Before the first update the sample used finite cylinders from z = -2.
// Recognize those original demo cutters only. Retain deliberate blind depths,
// edited profiles, formula-driven projects and unrelated models as supplied.
export function repairBearingDemo(doc: Drawing): Drawing {
  if (
    typeof doc?.name !== 'string' ||
    !doc.name.startsWith('Bearing mount') ||
    doc.parameters?.links?.length ||
    doc.features?.length !== 5
  )
    return doc
  const [plate, boss, bore, holes, seats] = doc.features
  if (
    plate?.id !== 'plate' ||
    plate.op !== 'new' ||
    plate.shape !== 'rect' ||
    plate.name !== 'Base plate' ||
    boss?.id !== 'boss' ||
    boss.op !== 'join' ||
    boss.support !== 'plate' ||
    boss.name !== 'Raised collar' ||
    bore?.id !== 'bore' ||
    holes?.id !== 'holes' ||
    seats?.id !== 'seats' ||
    seats.name !== 'Counterbores' ||
    seats.support !== 'plate'
  )
    return doc
  // Older Android files can also have the *bottom* pulled away from the
  // original cutters. The top, collar and seats then stay fixed together.
  // Only accept the factory pair at the old origin, never a custom depth.
  const top = plate.z + plate.h
  const oldBottom =
    plate.z !== 0 &&
    bore.z === -2 &&
    holes.z === -2 &&
    bore.through === undefined &&
    holes.through === undefined &&
    seats.through === undefined &&
    seats.h === 5 &&
    Math.abs(boss.z - top) < 0.00001 &&
    Math.abs(seats.z + seats.h - top) < 0.00001 &&
    [plate, boss, bore, holes, seats].every((f) => !f.x && !f.y && (!f.plane || f.plane === 'xy'))
  const original = (f: Feature, diameter: number) =>
    f.through === undefined &&
    f.op === 'cut' &&
    f.body === 'plate' &&
    f.shape === 'circle' &&
    !f.support &&
    !f.drill &&
    !f.on &&
    !f.after &&
    !f.revolve &&
    !f.mesh &&
    !f.size &&
    f.w === diameter &&
    f.d === diameter &&
    (Math.abs(f.z - (plate.z - 2)) < 0.00001 || oldBottom)
  const center =
    original(bore, 31) &&
    bore.name === 'Center bore' &&
    !bore.pattern &&
    (bore.h === 40 || (bore.h === 19 + boss.h && bore.h > 40 && bore.h <= 49 && Number.isInteger(bore.h)))
  const mounts =
    original(holes, 9) &&
    holes.name === 'Mounting holes' &&
    holes.h === 40 &&
    holes.pattern?.dx === 88 &&
    holes.pattern.dy === 52
  if ((!center && !mounts) || (oldBottom && !(center && mounts))) return doc
  const features = doc.features.slice()
  if (center) features[2] = { ...bore, through: true }
  if (mounts) features[3] = { ...holes, through: true }
  return { ...doc, features }
}
export function offsets(f: Feature) {
  if (!f.pattern) return [[0, 0]]
  const a = (f.rotation * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a)
  if (f.pattern.count !== undefined) {
    const { count, diameter } = f.pattern
    return Array.from({ length: count }, (_, i) => {
      const theta = a + (i * 2 * Math.PI) / count
      return [(diameter * Math.cos(theta)) / 2, (diameter * Math.sin(theta)) / 2]
    })
  }
  const { dx, dy } = f.pattern
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => [(i * dx * c - j * dy * s) / 2, (i * dx * s + j * dy * c) / 2])
}
export function expand(fs: Feature[]) {
  return fs.flatMap((f) => {
    if (f.shell && f.h > 0 && f.op === 'new' && !f.revolve && !f.mesh && f.shape !== 'polygon') {
      const { wall: t, open } = f.shell
      const outer = { ...f, shell: undefined }
      const extra = Math.max(1, f.h * 0.1)
      const from = open === 'top' ? f.z + t : f.z - extra
      const to = open === 'bottom' ? f.z + f.h - t : f.z + f.h + extra
      const inner: Feature = {
        ...outer,
        id: f.id + '~wall',
        op: 'cut',
        w: f.w - 2 * t,
        d: f.d - 2 * t,
        h: to - from,
        z: from,
        radius: Math.max(0, f.radius - t),
        size: 0,
      }
      return [outer, inner]
    }
    if (f.through && f.op === 'cut' && !f.mesh && !f.revolve) {
      const body = fs.filter((x) => (f.after || x.body === f.body) && x.op !== 'cut' && x.h > 0)
      if (body.length) {
        const span = Math.max(
          ...body.map((x) => Math.hypot(x.x, x.y, x.z) + x.w + x.h + x.d + (x.revolve?.offset || 0) * 2 + 5),
        )
        if (f.drill) {
          const entry = f.drill.side === 1 ? f.z + f.h : f.z
          const reach = Math.max(span, Math.abs(entry) + f.drill.depth + f.drill.head * 5 + 1)
          f = { ...f, z: -reach, h: 2 * reach, size: 0, drill: { ...f.drill, entry } }
        } else f = { ...f, z: -span, h: 2 * span, size: 0 }
      }
    }
    return f.pattern
      ? offsets(f).map(([x, y], i) => ({
          ...f,
          pattern: undefined,
          x: x + f.x,
          y: y + f.y,
          id: f.id + '~' + i,
        }))
      : f
  })
}
export const maxSize = (f: Feature) => Math.floor(Math.min(f.w, f.d, f.h) * 490) / 1000
export function constrain(f: Feature): Feature {
  const size = (n: number) => round(clamp(n, 0.1, 10000))
  const w = size(f.w),
    d = f.shape === 'circle' || (f.shape === 'rect' && f.equalSides && !f.mesh) ? w : size(f.d),
    h = f.h > 0 ? size(f.h) : 0
  const radius = f.shape === 'circle' ? 0 : round(clamp(f.radius, 0, Math.min(w, d) * 0.5))
  const wallLimit = Math.min((Math.min(w, d) - 0.1) / 2, h - 0.1)
  const shell =
    f.shell && f.op === 'new' && wallLimit >= 0.1 && !f.mesh && !f.revolve && f.shape !== 'polygon'
      ? { open: f.shell.open, wall: round(clamp(f.shell.wall, 0.1, wallLimit)) }
      : undefined
  const limits = f.draft && canTaper(f) && h > 0 ? draftLimits({ w, d, h }) : undefined
  const draft = limits ? round(clamp(f.draft!, limits.min, limits.max)) : 0
  // On a sloped plane, or turned, the coordinates are whatever the angle makes of them. Rounded, parts that
  // touch would leave a gap.
  const exact = !!f.mesh || !isMain(f.plane) || f.rotation % 90 !== 0
  const place = (n: number) => (f.mesh ? n : exact ? settle(n) : round(n))
  return {
    ...f,
    ...(f.draft !== undefined ? { draft: draft || undefined } : {}),
    ...(f.symmetric && !canCenter(f) ? { symmetric: undefined } : {}),
    w,
    d,
    h,
    radius,
    shell,
    rotation: isMain(f.plane) ? round(f.rotation % 360) : f.rotation % 360,
    // A split or finished mesh may have a sub-micron centroid. Rounding it
    // on reload shifts mating faces even if the part was never moved.
    x: place(f.x),
    y: place(f.y),
    z: exact || f.on ? f.z : f.symmetric ? round(f.z + h / 2) - h / 2 : round(f.z),
    size: round(
      clamp(f.size, 0, Math.min(maxSize({ w, d, h } as Feature), shell ? shell.wall * 0.95 : Infinity)),
    ),
  }
}
export function localTranslation(x: number, y: number, z: number, from?: Plane, to?: Plane) {
  return toPlane(to, toWorld(from, [x, y, z]))
}
export function modify(fs: Feature[], id: string, p: Partial<Feature>) {
  const old = fs.find((f) => f.id === id)
  if (!old) return fs
  const desired = { ...old, ...p }
  if (desired.equalSides && desired.shape === 'rect' && p.d !== undefined && p.w === undefined) desired.w = p.d
  // A drag, resize or vertex edit of the faceted profile supersedes the
  // original wire. Explicitly supplied replacement curves take precedence.
  if (
    (old.curveLoop || old.outlines?.some((o) => o.curveLoop)) &&
    desired.curveLoop === old.curveLoop &&
    desired.outlines === old.outlines &&
    (old.w !== desired.w || old.d !== desired.d || old.shape !== desired.shape || old.points !== desired.points)
  ) {
    desired.curveLoop = desired.splines = undefined
    desired.outlines = facetOutlines(desired.outlines)
  }
  const next = constrain(desired)
  if ((old.symmetric || next.symmetric) && p.z === undefined)
    next.z = round(sketchLevel(old)) - (next.symmetric ? next.h / 2 : 0)
  if (next.op === 'cut' && next.support && p.h !== undefined && p.z === undefined)
    next.z = round(old.z + old.h - next.h)
  const dz = sketchLevel(next) - sketchLevel(old),
    ang = ((next.rotation - old.rotation) * Math.PI) / 180
  const c = Math.cos(ang),
    s = Math.sin(ang)
  const heights = new Map([[id, next.z + next.h - old.z - old.h]])
  // What stands on the other sides of a part goes with it as one piece, turning included.
  const from = { ...old, z: sketchLevel(old) },
    to = { ...next, z: sketchLevel(next) }
  const moved =
    (old.plane || 'xy') !== (next.plane || 'xy') ||
    (['x', 'y', 'z', 'rotation'] as const).some((k) => from[k] !== to[k])
  const motion = moved ? motionBetween(from, to) : undefined
  return fs.map((f) => {
    if (f.id === id) return next
    const shift = heights.get(f.support || '')
    const travel = shift ?? (f.through ? dz : next.z - old.z)
    if (old.op === 'new' && f.body === old.id) {
      if ((old.plane || 'xy') !== (f.plane || 'xy')) {
        if (!motion) return f
        const there = constrain(carry(f, motion))
        heights.set(f.id, there.plane === (f.plane || 'xy') ? there.z - f.z : 0)
        return there
      }
      const x = f.x - old.x,
        y = f.y - old.y
      heights.set(f.id, travel)
      return constrain({
        ...f,
        plane: next.plane,
        x: next.x + x * c - y * s,
        y: next.y + x * s + y * c,
        rotation: f.rotation + next.rotation - old.rotation,
        z: f.z + travel,
      })
    }
    if (shift) {
      heights.set(f.id, shift)
      return { ...f, z: round(f.z + shift) }
    }
    return f
  })
}
export function readDrawing(value: unknown): Drawing {
  const invalid = () => {
    throw new Error('Choose a valid PlaneToPart project file.')
  }
  if (!value || typeof value !== 'object') return invalid()
  const obj = unpackDrawing(value) as Drawing
  if (typeof obj.name !== 'string' || !Array.isArray(obj.features) || obj.features.length > 500)
    return invalid()
  const seen = new Set<string>(),
    roots = new Set<string>()
  const checkedLayers = new WeakSet<object>()
  const features = obj.features.map((f) => {
    if (
      !f ||
      typeof f.name !== 'string' ||
      typeof f.id !== 'string' ||
      !/^[\w-]{1,64}$/.test(f.id) ||
      seen.has(f.id) ||
      !['new', 'cut', 'join', 'intersect'].includes(f.op) ||
      !['circle', 'rect', 'polygon'].includes(f.shape) ||
      !['chamfer', 'fillet'].includes(f.finish) ||
      !['both', 'top', 'bottom'].includes(f.rim) ||
      !/^#[0-9a-f]{6}$/i.test(f.color) ||
      typeof f.hidden !== 'boolean' ||
      (f.symmetric !== undefined && (typeof f.symmetric !== 'boolean' || (f.symmetric && !canCenter(f)))) ||
      (f.draft !== undefined &&
        (!Number.isFinite(f.draft) ||
          !canTaper(f) ||
          f.draft < draftLimits(f).min ||
          f.draft > draftLimits(f).max)) ||
      (f.support && !seen.has(f.support)) ||
      (f.on !== undefined &&
        !(f.op !== 'new' && f.support && validFace(f.on, seen) && f.on.of.split('~')[0] === f.support)) ||
      ![
        f.x,
        f.y,
        f.z,
        f.w,
        f.d,
        f.h,
        f.radius,
        f.size,
        f.rotation,
        ...(f.pattern
          ? f.pattern.count !== undefined
            ? [f.pattern.count, f.pattern.diameter]
            : [f.pattern.dx, f.pattern.dy]
          : []),
      ].every((n) => Number.isFinite(n) && Math.abs(n) < 1e6)
    )
      return invalid()
    if (f.op === 'new') {
      if (f.id !== f.body || f.pattern) return invalid()
      roots.add(f.id)
    }
    if (!roots.has(f.body)) return invalid()
    if (
      (f.plane && !validPlane(f.plane)) ||
      (f.revolve &&
        (!Number.isFinite(f.revolve.angle) ||
          !Number.isFinite(f.revolve.offset) ||
          f.revolve.angle < 1 ||
          f.revolve.angle > 360 ||
          f.revolve.offset > 10000 ||
          f.revolve.offset < 0))
    )
      return invalid()
    if (
      f.shape === 'polygon' &&
      (!Array.isArray(f.points) ||
        f.points.length > 2048 ||
        f.points.some(
          (p) =>
            !Array.isArray(p) || p.length !== 2 || p.some((v) => !Number.isFinite(v) || Math.abs(v) > 0.501),
        ) ||
        !validLoop(f.points))
    )
      return invalid()
    if (f.pathLink !== undefined && (!validLink(f.pathLink) || f.mesh)) return invalid()
    if (
      f.curveLoop !== undefined &&
      (f.shape !== 'polygon' ||
        !Array.isArray(f.curveLoop) ||
        !f.curveLoop.length ||
        f.curveLoop.length > 2048 ||
        !f.curveLoop.every((c) => validCurve(c) && c.kind !== 'circle'))
    )
      return invalid()
    if (!validOutlines(f)) return invalid()
    const curved = f.curveLoop || f.outlines?.some((o) => o.curveLoop)
    if (f.splines !== undefined && !(curved && validSplines(f.splines))) return invalid()
    if (
      f.sweep !== undefined &&
      (!f.mesh || f.sourceSTEP || f.revolve || f.shell || f.pattern || f.loft || !validSweep(f.sweep))
    )
      return invalid()
    if (
      f.faceOperation !== undefined &&
      (!f.mesh || !f.sourceSTEP || f.edgeFinish || !validFaceOperation(f.faceOperation))
    )
      return invalid()
    if (f.edgeFinish !== undefined) {
      const ef = f.edgeFinish
      if (
        !f.mesh ||
        !f.sourceSTEP ||
        !ef ||
        !['fillet', 'chamfer'].includes(ef.kind) ||
        !Number.isFinite(ef.size) ||
        ef.size <= 0 ||
        ef.size > 10000 ||
        !Array.isArray(ef.keys) ||
        !ef.keys.length ||
        ef.keys.length > 128 ||
        !edgeOptionsValid(ef) ||
        new Set(ef.keys).size !== ef.keys.length ||
        ef.keys.some((k) => typeof k !== 'string' || !k.length || k.length > 400)
      )
        return invalid()
    }
    if (
      f.loft !== undefined &&
      (!f.mesh || f.sourceSTEP || f.revolve || f.shell || f.pattern || !validLoft(f.loft))
    )
      return invalid()
    if (
      f.sculpted !== undefined &&
      (f.sculpted !== true || !f.mesh || f.sourceSTEP || f.loft || f.sweep || f.shell || f.revolve)
    )
      return invalid()
    if (f.mesh) {
      const { positions, center, size } = f.mesh
      if (
        !Array.isArray(positions) ||
        !positions.length ||
        positions.length % 9 ||
        positions.length > 1350000 ||
        !positions.every(Number.isFinite) ||
        (f.mesh.format !== undefined && f.mesh.format !== 'glb') ||
        (f.mesh.resolution !== undefined &&
          (!f.sourceSTEP || ![0.02, 0.04, 0.08].includes(f.mesh.resolution))) ||
        ![center, size].every((a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)) ||
        f.revolve ||
        f.h <= 0
      )
        return invalid()
      if (f.mesh.layers !== undefined) {
        if (!f.sculpted || f.op !== 'new') return invalid()
        if (!checkedLayers.has(f.mesh) && !validLayers(f.mesh.layers, positions)) return invalid()
        checkedLayers.add(f.mesh)
      }
    }
    if (f.shell && (!['top', 'both', 'bottom'].includes(f.shell.open) || !Number.isFinite(f.shell.wall)))
      return invalid()
    if (f.rules !== undefined) {
      if (f.shape !== 'polygon' || !Array.isArray(f.rules) || f.rules.length > 512) return invalid()
      const validIndex = (i?: number) => Number.isInteger(i) && i! >= 0 && i! < f.points!.length
      for (const r of f.rules) {
        if (
          !r ||
          !validIndex(r.i) ||
          !['fixed', 'horizontal', 'vertical', 'length', 'equal', 'parallel', 'perpendicular'].includes(r.type)
        )
          return invalid()
        const pair = ['parallel', 'equal', 'perpendicular'].includes(r.type)
        if (pair ? !validIndex(r.j) || r.i === r.j : r.j !== undefined) return invalid()
        if (
          r.type === 'length'
            ? !Number.isFinite(r.value) || !(r.value! > 0) || r.value! > 15000
            : r.value !== undefined
        )
          return invalid()
      }
    }
    if (f.equalSides !== undefined && typeof f.equalSides !== 'boolean') return invalid()
    if (
      f.pattern?.count !== undefined &&
      (!f.drill || f.pattern.dx !== undefined || f.pattern.dy !== undefined)
    )
      return invalid()
    if (f.drill !== undefined && checkDrill(f)) return invalid()
    if (f.through !== undefined && typeof f.through !== 'boolean') return invalid()
    if (
      f.sourcePart !== undefined &&
      (!f.sourceSTEP ||
        !f.mesh ||
        f.faceOperation ||
        f.edgeFinish ||
        f.op !== 'new' ||
        !Number.isInteger(f.sourcePart) ||
        f.sourcePart < 0 ||
        f.sourcePart >= 500)
    )
      return invalid()
    if (
      f.sourceSTEP &&
      (!f.mesh ||
        typeof f.sourceSTEP !== 'string' ||
        !f.sourceSTEP.startsWith('data:') ||
        f.sourceSTEP.length > 23000000)
    )
      return invalid()
    seen.add(f.id)
    return constrain({ ...f, name: f.name.slice(0, 48) })
  })
  if (
    obj.paths !== undefined &&
    (!Array.isArray(obj.paths) ||
      obj.paths.length > 100 ||
      !obj.paths.every(validSketch) ||
      new Set(obj.paths.map((s) => s.id)).size !== obj.paths.length)
  )
    return invalid()
  const paths = obj.paths?.map((p) => {
    if (p.on !== undefined && (!validFace(p.on, seen) || p.on.of.split('~')[0] !== p.support)) return invalid()
    if (!p.sketch) return p
    const notes: string[] = []
    const sketch = readSketch(p.sketch, notes)
    const result = { ...p, sketch, curves: sketchCurves(sketch) }
    if (!validSketch(result) || notes.length) return invalid()
    return result
  })
  for (const f of features)
    if (
      f.pathLink &&
      (!paths?.some((p) => p.id === f.pathLink?.path) ||
        f.pathLink.holes.some((id) => !features.some((a) => a.id === id && a.body === f.id && a.op === 'cut')))
    )
      return invalid()
  if (
    obj.combines &&
    (!Array.isArray(obj.combines) ||
      obj.combines.length > 500 ||
      new Set(obj.combines.map((c) => c?.id)).size !== obj.combines.length ||
      obj.combines.some(
        (c) =>
          !c ||
          typeof c.id !== 'string' ||
          !/^[\w-]{1,64}$/.test(c.id) ||
          (c.hidden !== undefined && typeof c.hidden !== 'boolean') ||
          (c.syncHeight !== undefined && typeof c.syncHeight !== 'boolean') ||
          c.a === c.b ||
          !roots.has(c.a) ||
          !roots.has(c.b) ||
          !['cut', 'join', 'intersect'].includes(c.op),
      ))
  )
    return invalid()
  if (
    features.some(
      (f) =>
        f.after !== undefined &&
        (f.op === 'new' || !obj.combines?.some((c) => c.id === f.after && c.a === f.body)),
    )
  )
    return invalid()
  const loaded: Drawing = {
    id: uid(),
    ...(paths ? { paths } : {}),
    combines: obj.combines,
    name: obj.name.slice(0, 64) || 'Imported design',
    modified: Date.now(),
    features,
    selected: seen.has(obj.selected) ? obj.selected : '',
  }
  const mechanical = readParts(obj.mechanical, seen)
  if (mechanical) loaded.mechanical = mechanical
  const bin = savedBin(obj.bin)
  if (bin) loaded.bin = bin
  if (obj.planes !== undefined) {
    if (!validGuides(obj.planes)) return invalid()
    loaded.planes = obj.planes
  }
  if (obj.sheets !== undefined) {
    if (!validSheets(obj.sheets)) return invalid()
    loaded.sheets = obj.sheets
  }
  if (obj.parameters !== undefined) {
    if (!obj.parameters) return invalid()
    loaded.parameters = obj.parameters
    loaded.parameters = savedParameters(loaded)
  }
  return repairBearingDemo(loaded)
}
export const opName = { new: 'New body', cut: 'Subtract', join: 'Union', intersect: 'Intersect' }
