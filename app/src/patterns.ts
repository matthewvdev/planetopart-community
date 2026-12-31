import { draftCap } from './extrusion.ts'
import { carryFeature, remapFace } from './attachments.ts'
import { frameOf, isMain, motionAround, reflected, toWorld, type Vec3 } from './planes.ts'
import type { Curve, Pt } from './sketchTools.ts'
import { mapSplines } from './smooth.ts'
import { mapOutlines, outlineRings, outlinesOf } from './profileOutlines.ts'
import { constrain, localTranslation, offsets, round, uid, type Feature } from './model.ts'

export type Point2 = [number, number]

export interface GroupBounds {
  min: [number, number, number]
  max: [number, number, number]
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
  width: number
  depth: number
  height: number
  cx: number
  cy: number
  cz: number
}

export interface SelectGroupOptions {
  /**
   * When selecting a non-root feature (`op !== 'new'`), also include same-body
   * features transitively supported by it. Defaults to `true`.
   */
  includeSupported?: boolean
}

export interface PatternBaseOptions {
  /** Existing feature IDs to avoid collisions with (source group IDs are always reserved). */
  existingIds?: Iterable<string>
  /** Custom ID generator for deterministic tests or custom schemes. Defaults to `uid`. */
  idGenerator?: () => string
}

export interface DuplicateOptions extends PatternBaseOptions {
  /** X offset per copy in mm. If dx/dy/dz are all omitted, defaults to `bounds.width + gap`. */
  dx?: number
  /** Y offset per copy in mm. */
  dy?: number
  /** Z offset per copy in mm. */
  dz?: number
  /** Default gap in mm when dx/dy/dz are all omitted. Defaults to `5`. */
  gap?: number
  /** Optional CCW rotation step in degrees per copy. Defaults to `0`. */
  rotation?: number
  /** Rotation pivot in XY mm when `rotation` is non-zero. Defaults to group bounds center. */
  pivot?: Point2
  /** Number of duplicate copies to create (integer >= 1). Defaults to `1`. */
  count?: number
  /** Suffix appended to primary feature names. Defaults to `'copy'`. */
  nameSuffix?: string
}

export interface LinearPatternOptions extends PatternBaseOptions {
  /** Total instances along direction 1, including the original (integer >= 1). */
  count: number
  /** Distance along direction 1 in mm (step distance or total span depending on `mode`). */
  spacing?: number
  /** Direction 1 angle in degrees CCW from +X (used with `spacing`). Defaults to `0`. */
  angle?: number
  /** Explicit direction 1 X step (or total X span if `mode === 'extent'`). Overrides `spacing`/`angle`. */
  dx?: number
  /** Explicit direction 1 Y step (or total Y span if `mode === 'extent'`). Overrides `spacing`/`angle`. */
  dy?: number
  /** Explicit direction 1 Z step (or total Z span if `mode === 'extent'`). */
  dz?: number
  /** Total instances along optional direction 2 for a 2D grid (integer >= 1). Defaults to `1`. */
  count2?: number
  /** Distance along direction 2 in mm. */
  spacing2?: number
  /** Direction 2 angle in degrees CCW from +X. Defaults to `(angle ?? 0) + 90`. */
  angle2?: number
  /** Explicit direction 2 X step (or total span if `mode === 'extent'`). */
  dx2?: number
  /** Explicit direction 2 Y step (or total span if `mode === 'extent'`). */
  dy2?: number
  /** Explicit direction 2 Z step (or total span if `mode === 'extent'`). */
  dz2?: number
  /** `'spacing'` = step between adjacent copies (default); `'extent'` = total span divided by `count - 1`. */
  mode?: 'spacing' | 'extent'
  /** Include the original group at index 0 in the output (unchanged IDs). Defaults to `false`. */
  includeOriginal?: boolean
}

export interface CircularPatternOptions extends PatternBaseOptions {
  /** Total instances around the circle, including the original (integer >= 1). */
  count: number
  /** Rotation center `[cx, cy]` in XY mm. Defaults to `[0, 0]`. */
  center?: Point2
  /** Total sweep angle or per-step angle in degrees CCW. Defaults to `360`. */
  angle?: number
  /**
   * `'total'` (default): distributes `count` instances across `angle`. Full circles
   * (`|angle| === 360`) step by `angle / count` so the last copy does not overlap the original;
   * partial arcs step by `angle / (count - 1)`.
   * `'step'`: each copy steps by `angle` degrees.
   */
  mode?: 'total' | 'step'
  /**
   * Rotate features around `center` so they face radially (`true`, default),
   * or translate the group rigidly around the orbit keeping orientations fixed (`false`).
   */
  rotateItems?: boolean
  /** Orbit anchor used when `rotateItems` is `false`. Defaults to the primary feature center. */
  anchor?: Point2
  /** Optional axial Z step per instance in mm for helical patterns. Defaults to `0`. */
  dz?: number
  /** Include the original group at index 0 in the output (unchanged IDs). Defaults to `false`. */
  includeOriginal?: boolean
}

export type MirrorOptions = PatternBaseOptions &
  (
    | {
        /**
         * Cardinal mirror plane:
         * - `'yz'`: vertical plane `x = offset` (mirrors left/right, flips X)
         * - `'xz'`: vertical plane `y = offset` (mirrors front/back, flips Y)
         * - `'xy'`: horizontal plane `z = offset` (mirrors top/bottom, flips Z & rim)
         */
        plane: 'yz' | 'xz' | 'xy'
        /** Plane coordinate offset in mm. Defaults to `0`. */
        offset?: number
        /** Suffix appended to primary feature names. Defaults to `'mirror'`. */
        nameSuffix?: string
      }
    | {
        /** Vertical mirror plane passing through a 2D line in XY defined by `origin` + `angle`. */
        plane: 'line'
        origin: Point2
        /** Direction angle of the mirror line in degrees CCW from +X. */
        angle: number
        nameSuffix?: string
      }
    | {
        /** Vertical mirror plane passing through the 2D line from `from` to `to`. */
        plane: 'line'
        from: Point2
        to: Point2
        nameSuffix?: string
      }
  )

export interface PatternResult {
  /** All resulting features in valid topological order (roots before children, supports before dependents). */
  features: Feature[]
  /** Features grouped per instance. */
  groups: Feature[][]
  /** Primary (first/root) feature ID of each created instance. */
  primaryIds: string[]
  /** Per-instance source-ID to created-ID map. */
  idMaps: Record<string, string>[]
}

const DEG = Math.PI / 180
const MAX_COORD = 1e6
const MAX_NAME_LEN = 48
const VALID_ID = /^[\w-]{1,64}$/

const cleanZero = (n: number): number => (Object.is(n, -0) || n === 0 ? 0 : n)

function normalizeAngle(deg: number): number {
  const wrapped = ((deg % 360) + 360) % 360
  const r = round(wrapped)
  return r >= 360 || r === 0 ? 0 : cleanZero(r)
}

function assertFinite(value: number, label: string): number {
  if (!Number.isFinite(value)) throw new RangeError(`${label} must be a finite number.`)
  return value
}

function assertCount(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${label} must be an integer >= 1.`)
  }
  return value
}

function assertCoordInRange(value: number, label: string): number {
  if (!Number.isFinite(value) || Math.abs(value) >= MAX_COORD) {
    throw new RangeError(`${label} (${value}) is outside the valid CAD range (-1e6, 1e6).`)
  }
  return value
}

function formatName(baseName: string, suffix: string): string {
  const trimmed = baseName.trim()
  if (!suffix) return trimmed.slice(0, MAX_NAME_LEN)
  const tail = ` ${suffix}`
  if (tail.length >= MAX_NAME_LEN) return tail.trim().slice(0, MAX_NAME_LEN)
  const head = trimmed.slice(0, MAX_NAME_LEN - tail.length).trimEnd()
  return head ? `${head}${tail}` : suffix.slice(0, MAX_NAME_LEN)
}

function allocateId(used: Set<string>, generator: () => string): string {
  for (let attempt = 0; attempt < 64; attempt++) {
    const raw = generator()
    if (typeof raw === 'string' && VALID_ID.test(raw) && !used.has(raw)) {
      used.add(raw)
      return raw
    }
  }
  let fallback = uid()
  let n = 1
  while (!VALID_ID.test(fallback) || used.has(fallback)) {
    fallback = `${uid()}_${n++}`.slice(0, 64)
  }
  used.add(fallback)
  return fallback
}

function clonePoints(points?: [number, number][]): [number, number][] | undefined {
  return points ? points.map(([x, y]) => [cleanZero(x), cleanZero(y)]) : undefined
}

function clonePattern(pattern?: Feature['pattern']): Feature['pattern'] {
  if (pattern?.count !== undefined) return { ...pattern }
  return pattern ? { dx: cleanZero(round(pattern.dx)), dy: cleanZero(round(pattern.dy)) } : undefined
}

function cloneRevolve(revolve?: {
  angle: number
  offset: number
}): { angle: number; offset: number } | undefined {
  return revolve
    ? { angle: cleanZero(round(revolve.angle)), offset: cleanZero(round(revolve.offset)) }
    : undefined
}

/** The further outlines without a -0 in them. */
const cloneOutlines = (f: Feature) =>
  f.outlines && {
    outlines: mapOutlines(
      f,
      ([x, y]) => [cleanZero(x), cleanZero(y)],
      (c) => ({ ...c }),
    ),
  }

function cloneFeatureRaw(f: Feature): Feature {
  return {
    ...f,
    points: clonePoints(f.points),
    ...cloneOutlines(f),
    pattern: clonePattern(f.pattern),
    revolve: cloneRevolve(f.revolve),
  }
}

function sanitizeFeature(f: Feature): Feature {
  assertCoordInRange(f.x, `Feature "${f.name}" x`)
  assertCoordInRange(f.y, `Feature "${f.name}" y`)
  assertCoordInRange(f.z, `Feature "${f.name}" z`)
  const rotation = isMain(f.plane) ? normalizeAngle(f.rotation) : f.rotation
  const out = constrain({
    ...f,
    name: f.name.slice(0, MAX_NAME_LEN),
    rotation,
    points: clonePoints(f.points),
    ...cloneOutlines(f),
    pattern: f.op === 'new' ? undefined : clonePattern(f.pattern),
    revolve: cloneRevolve(f.revolve),
  })
  out.x = cleanZero(out.x)
  out.y = cleanZero(out.y)
  out.z = cleanZero(out.z)
  if (isMain(f.plane)) out.rotation = normalizeAngle(out.rotation)
  if (out.pattern && out.pattern.count === undefined) {
    assertCoordInRange(out.pattern.dx, `Feature "${out.name}" pattern.dx`)
    assertCoordInRange(out.pattern.dy, `Feature "${out.name}" pattern.dy`)
  }
  return out
}

/**
 * Ensures any internal body root and internal support feature precedes its dependents,
 * preserving the original relative order whenever dependencies are already ordered.
 */
function orderGroup(group: readonly Feature[]): Feature[] {
  if (group.length <= 1) return group.slice()
  const byId = new Map<string, Feature>()
  const indexOf = new Map<string, number>()
  group.forEach((f, i) => {
    byId.set(f.id, f)
    indexOf.set(f.id, i)
  })

  const depsOf = (f: Feature): string[] => {
    const deps: string[] = []
    if (f.body !== f.id && byId.has(f.body)) deps.push(f.body)
    if (f.support && f.support !== f.id && byId.has(f.support) && f.support !== f.body) {
      deps.push(f.support)
    }
    return deps
  }

  let alreadyOrdered = true
  for (let i = 0; i < group.length; i++) {
    for (const dep of depsOf(group[i])) {
      if ((indexOf.get(dep) ?? -1) > i) {
        alreadyOrdered = false
        break
      }
    }
    if (!alreadyOrdered) break
  }
  if (alreadyOrdered) return group.slice()

  const remaining = new Map<string, Set<string>>()
  const dependents = new Map<string, string[]>()
  for (const f of group) {
    const deps = new Set(depsOf(f))
    remaining.set(f.id, deps)
    for (const d of deps) {
      const list = dependents.get(d)
      if (list) list.push(f.id)
      else dependents.set(d, [f.id])
    }
  }

  const ready: string[] = group.filter((f) => remaining.get(f.id)!.size === 0).map((f) => f.id)
  const ordered: Feature[] = []
  while (ready.length) {
    ready.sort((a, b) => (indexOf.get(a) ?? 0) - (indexOf.get(b) ?? 0))
    const nextId = ready.shift()!
    ordered.push(byId.get(nextId)!)
    for (const childId of dependents.get(nextId) ?? []) {
      const set = remaining.get(childId)!
      set.delete(nextId)
      if (set.size === 0) ready.push(childId)
    }
  }
  if (ordered.length !== group.length) {
    throw new Error('Circular support or body reference detected in feature group.')
  }
  return ordered
}

/**
 * Selects an independent feature group from a drawing's feature list.
 * - If a target is a root (`op === 'new'`), includes the root and all features sharing its `body`.
 * - If a target is a child (`op !== 'new'`), includes the feature and (by default) any same-body
 *   features transitively supported by it.
 * Preserves the original feature order from `features`.
 */
export function selectFeatureGroup(
  features: readonly Feature[],
  targetId: string | readonly string[],
  options: SelectGroupOptions = {},
): Feature[] {
  const ids = Array.isArray(targetId) ? targetId : [targetId]
  const includeSupported = options.includeSupported ?? true
  const selected = new Set<string>()
  const byId = new Map(features.map((f) => [f.id, f]))

  for (const id of ids) {
    const target = byId.get(id)
    if (!target) continue
    if (target.op === 'new') {
      for (const f of features) {
        if (f.body === target.id) selected.add(f.id)
      }
    } else {
      selected.add(target.id)
      if (includeSupported) {
        let grew = true
        while (grew) {
          grew = false
          for (const f of features) {
            if (!selected.has(f.id) && f.body === target.body && f.support && selected.has(f.support)) {
              selected.add(f.id)
              grew = true
            }
          }
        }
      }
    }
  }

  return features.filter((f) => selected.has(f.id))
}

/**
 * Computes world-space 2D outline vertices for a single feature (ignoring `pattern`).
 * For `circle`, returns the 4 axis-aligned extrema points; for `rect`, the 4 rotated corners;
 * for `polygon`, all transformed polygon vertices.
 */
export function featureWorldPoints(f: Feature): Point2[] {
  const rad = f.rotation * DEG
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  if (f.shape === 'circle') {
    const r = f.w / 2
    return [
      [f.x + r, f.y],
      [f.x, f.y + r],
      [f.x - r, f.y],
      [f.x, f.y - r],
    ]
  }
  if (f.shape === 'polygon' && f.points?.length) {
    return outlineRings(f).flatMap(({ ring }) =>
      ring.map(([lx, ly]): Point2 => [f.x + c * lx - s * ly, f.y + s * lx + c * ly]),
    )
  }
  const hx = f.w / 2
  const hy = f.d / 2
  const corners: Point2[] = [
    [-hx, -hy],
    [hx, -hy],
    [hx, hy],
    [-hx, hy],
  ]
  return corners.map(([lx, ly]) => [f.x + c * lx - s * ly, f.y + s * lx + c * ly])
}

/**
 * Computes the exact 3D world-space axis-aligned bounding box of a Feature group,
 * accounting for feature rotations, rounded rectangle corners, polygon vertices,
 * and 2×2 `pattern` offsets.
 */
export function groupBounds(group: readonly Feature[]): GroupBounds {
  if (!group.length) {
    return {
      min: [0, 0, 0],
      max: [0, 0, 0],
      minX: 0,
      maxX: 0,
      minY: 0,
      maxY: 0,
      minZ: 0,
      maxZ: 0,
      width: 0,
      depth: 0,
      height: 0,
      cx: 0,
      cy: 0,
      cz: 0,
    }
  }
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity

  for (const part of group) {
    const f = (part.draft || 0) < 0 ? draftCap(part) : part
    const rad = f.rotation * DEG
    const c = Math.cos(rad)
    const s = Math.sin(rad)
    const ac = Math.abs(c)
    const as = Math.abs(s)
    const centers = offsets(f)
    minZ = Math.min(minZ, f.z)
    maxZ = Math.max(maxZ, f.z + f.h)

    for (const [ox, oy] of centers) {
      const cx = f.x + ox
      const cy = f.y + oy
      if (f.shape === 'circle') {
        const r = f.w / 2
        minX = Math.min(minX, cx - r)
        maxX = Math.max(maxX, cx + r)
        minY = Math.min(minY, cy - r)
        maxY = Math.max(maxY, cy + r)
      } else if (f.shape === 'polygon' && f.points?.length) {
        for (const [lx, ly] of outlineRings(f).flatMap((o) => o.ring)) {
          const wx = cx + c * lx - s * ly
          const wy = cy + s * lx + c * ly
          minX = Math.min(minX, wx)
          maxX = Math.max(maxX, wx)
          minY = Math.min(minY, wy)
          maxY = Math.max(maxY, wy)
        }
      } else {
        const r = Math.max(0, Math.min(f.radius, f.w / 2, f.d / 2))
        const ix = f.w / 2 - r
        const iy = f.d / 2 - r
        const hx = ix * ac + iy * as + r
        const hy = ix * as + iy * ac + r
        minX = Math.min(minX, cx - hx)
        maxX = Math.max(maxX, cx + hx)
        minY = Math.min(minY, cy - hy)
        maxY = Math.max(maxY, cy + hy)
      }
    }
  }

  const rMinX = cleanZero(round(minX))
  const rMaxX = cleanZero(round(maxX))
  const rMinY = cleanZero(round(minY))
  const rMaxY = cleanZero(round(maxY))
  const rMinZ = cleanZero(round(minZ))
  const rMaxZ = cleanZero(round(maxZ))
  return {
    min: [rMinX, rMinY, rMinZ],
    max: [rMaxX, rMaxY, rMaxZ],
    minX: rMinX,
    maxX: rMaxX,
    minY: rMinY,
    maxY: rMaxY,
    minZ: rMinZ,
    maxZ: rMaxZ,
    width: cleanZero(round(maxX - minX)),
    depth: cleanZero(round(maxY - minY)),
    height: cleanZero(round(maxZ - minZ)),
    cx: cleanZero(round((minX + maxX) / 2)),
    cy: cleanZero(round((minY + maxY) / 2)),
    cz: cleanZero(round((minZ + maxZ) / 2)),
  }
}

interface InstanceTransform {
  mapFeature: (f: Feature) => Feature
  nameSuffix?: string
}

function initUsedIds(group: readonly Feature[], options?: PatternBaseOptions): Set<string> {
  const used = new Set<string>()
  if (options?.existingIds) {
    for (const id of options.existingIds) used.add(id)
  }
  for (const f of group) {
    used.add(f.id)
    if (f.body) used.add(f.body)
    if (f.support) used.add(f.support)
  }
  return used
}

function identifyPrimaryIds(ordered: readonly Feature[]): Set<string> {
  const roots = ordered.filter((f) => f.op === 'new')
  if (roots.length) return new Set(roots.map((f) => f.id))
  return ordered.length ? new Set([ordered[0].id]) : new Set()
}

function instantiateGroup(
  ordered: readonly Feature[],
  used: Set<string>,
  generator: () => string,
  primarySet: ReadonlySet<string>,
  transform: InstanceTransform,
): { features: Feature[]; primaryId: string; idMap: Record<string, string> } {
  const idMap = new Map<string, string>()
  for (const f of ordered) {
    idMap.set(f.id, allocateId(used, generator))
  }

  const created = ordered.map((source) => {
    const transformed = transform.mapFeature(source)
    const newId = idMap.get(source.id)!
    const newBody = idMap.get(source.body) ?? source.body
    const newSupport = source.support ? (idMap.get(source.support) ?? source.support) : undefined
    const name =
      primarySet.has(source.id) && transform.nameSuffix
        ? formatName(source.name, transform.nameSuffix)
        : source.name
    return sanitizeFeature({
      ...transformed,
      id: newId,
      body: newBody,
      support: transformed.support ? newSupport : undefined,
      on: remapFace(transformed.on, idMap),
      after: idMap.has(source.body) ? undefined : source.after,
      pathLink: undefined,
      name,
    })
  })

  const firstPrimary = ordered.find((f) => primarySet.has(f.id)) ?? ordered[0]
  return {
    features: created,
    primaryId: idMap.get(firstPrimary.id)!,
    idMap: Object.fromEntries(idMap),
  }
}

const samePlane = (a: Feature, b: Feature) => (a.plane || 'xy') === (b.plane || 'xy')
function translated(f: Feature, root: Feature, dx: number, dy: number, dz: number): Feature {
  const [u, v, w] = localTranslation(dx, dy, dz, root.plane, f.plane)
  return { ...f, x: f.x + u, y: f.y + v, z: f.z + w }
}
function emptyResult(): PatternResult {
  return { features: [], groups: [], primaryIds: [], idMaps: [] }
}

function appendOriginal(ordered: readonly Feature[], result: PatternResult): void {
  const copy = ordered.map(cloneFeatureRaw)
  const primarySet = identifyPrimaryIds(ordered)
  const firstPrimary = ordered.find((f) => primarySet.has(f.id)) ?? ordered[0]
  const identityMap: Record<string, string> = {}
  for (const f of ordered) identityMap[f.id] = f.id
  result.groups.push(copy)
  result.features.push(...copy)
  result.primaryIds.push(firstPrimary.id)
  result.idMaps.push(identityMap)
}

function translateAndRotateFeature(
  f: Feature,
  dx: number,
  dy: number,
  dz: number,
  deltaDeg: number,
  pivot: Point2,
): Feature {
  if (!deltaDeg) {
    return {
      ...f,
      x: f.x + dx,
      y: f.y + dy,
      z: f.z + dz,
    }
  }
  const rad = deltaDeg * DEG
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  const rx = f.x - pivot[0]
  const ry = f.y - pivot[1]
  return {
    ...f,
    x: pivot[0] + rx * c - ry * s + dx,
    y: pivot[1] + rx * s + ry * c + dy,
    z: f.z + dz,
    rotation: f.rotation + deltaDeg,
  }
}

/**
 * Creates one or more independent duplicates of a Feature group with optional
 * translation and rotation. Preserves child geometry, rotations, polygon vertices,
 * 2×2 `pattern` metadata, and remaps internal `body`/`support` links to fresh IDs.
 */
export function duplicate(group: readonly Feature[], options: DuplicateOptions = {}): PatternResult {
  if (!group.length) return emptyResult()
  const ordered = orderGroup(group)
  const count = assertCount(options.count ?? 1, 'count')
  const bounds = groupBounds(ordered)
  const hasExplicitOffset = options.dx !== undefined || options.dy !== undefined || options.dz !== undefined
  const gap = assertFinite(options.gap ?? 5, 'gap')
  const stepX = assertFinite(hasExplicitOffset ? (options.dx ?? 0) : round(bounds.width + gap), 'dx')
  const stepY = assertFinite(options.dy ?? 0, 'dy')
  const stepZ = assertFinite(options.dz ?? 0, 'dz')
  const stepRot = assertFinite(options.rotation ?? 0, 'rotation')
  const pivot: Point2 = options.pivot
    ? [assertFinite(options.pivot[0], 'pivot[0]'), assertFinite(options.pivot[1], 'pivot[1]')]
    : [bounds.cx, bounds.cy]
  const baseSuffix = options.nameSuffix ?? 'copy'

  const used = initUsedIds(ordered, options)
  const generator = options.idGenerator ?? uid
  const primarySet = identifyPrimaryIds(ordered)
  const result = emptyResult()

  for (let k = 1; k <= count; k++) {
    const suffix = count === 1 ? baseSuffix : `${baseSuffix} ${k}`.trim()
    const instance = instantiateGroup(ordered, used, generator, primarySet, {
      nameSuffix: suffix,
      mapFeature: (f) => {
        if (stepRot && !samePlane(f, ordered[0]))
          throw Error('Keep the orientation when copying a part with features on several planes.')
        const [x, y, z] = localTranslation(k * stepX, k * stepY, k * stepZ, ordered[0].plane, f.plane)
        return translateAndRotateFeature(f, x, y, z, k * stepRot, pivot)
      },
    })
    result.groups.push(instance.features)
    result.features.push(...instance.features)
    result.primaryIds.push(instance.primaryId)
    result.idMaps.push(instance.idMap)
  }

  return result
}

function resolveLinearStep(
  count: number,
  mode: 'spacing' | 'extent',
  spacing: number | undefined,
  angleDeg: number,
  dx: number | undefined,
  dy: number | undefined,
  dz: number | undefined,
  label: string,
): [number, number, number] {
  const hasVec = dx !== undefined || dy !== undefined || dz !== undefined
  let sx = 0
  let sy = 0
  let sz = 0
  if (hasVec) {
    sx = assertFinite(dx ?? 0, `${label}.dx`)
    sy = assertFinite(dy ?? 0, `${label}.dy`)
    sz = assertFinite(dz ?? 0, `${label}.dz`)
  } else {
    const dist = assertFinite(spacing ?? 0, `${label}.spacing`)
    const rad = assertFinite(angleDeg, `${label}.angle`) * DEG
    sx = dist * Math.cos(rad)
    sy = dist * Math.sin(rad)
    sz = 0
  }
  if (mode === 'extent' && count > 1) {
    const denom = count - 1
    sx /= denom
    sy /= denom
    sz /= denom
  }
  return [sx, sy, sz]
}

/**
 * Creates a 1D or 2D (or 3D stepped) linear pattern of an independent Feature group.
 * Index `(0, 0)` represents the original group; copies are generated for every other
 * grid position with fresh IDs and preserved child/support relationships.
 */
export function linearPattern(group: readonly Feature[], options: LinearPatternOptions): PatternResult {
  if (!group.length) return emptyResult()
  const ordered = orderGroup(group)
  const count1 = assertCount(options.count, 'count')
  const count2 = assertCount(options.count2 ?? 1, 'count2')
  const mode = options.mode ?? 'spacing'
  const angle1 = assertFinite(options.angle ?? 0, 'angle')
  const angle2 = assertFinite(options.angle2 ?? angle1 + 90, 'angle2')

  const [s1x, s1y, s1z] = resolveLinearStep(
    count1,
    mode,
    options.spacing,
    angle1,
    options.dx,
    options.dy,
    options.dz,
    'axis1',
  )
  const [s2x, s2y, s2z] =
    count2 > 1
      ? resolveLinearStep(
          count2,
          mode,
          options.spacing2,
          angle2,
          options.dx2,
          options.dy2,
          options.dz2,
          'axis2',
        )
      : [0, 0, 0]

  const used = initUsedIds(ordered, options)
  const generator = options.idGenerator ?? uid
  const primarySet = identifyPrimaryIds(ordered)
  const result = emptyResult()

  if (options.includeOriginal) {
    appendOriginal(ordered, result)
  }

  let seq = 2
  for (let j = 0; j < count2; j++) {
    for (let i = 0; i < count1; i++) {
      if (i === 0 && j === 0) continue
      const dx = i * s1x + j * s2x
      const dy = i * s1y + j * s2y
      const dz = i * s1z + j * s2z
      const suffix = count2 > 1 ? `${i + 1}x${j + 1}` : `${seq}`
      seq++
      const instance = instantiateGroup(ordered, used, generator, primarySet, {
        nameSuffix: suffix,
        mapFeature: (f) => translated(f, ordered[0], dx, dy, dz),
      })
      result.groups.push(instance.features)
      result.features.push(...instance.features)
      result.primaryIds.push(instance.primaryId)
      result.idMaps.push(instance.idMap)
    }
  }

  return result
}

/**
 * Creates a circular (radial or helical) pattern of an independent Feature group
 * around `center` in XY.
 * - With `rotateItems: true` (default), every feature orbits `center` and rotates its
 *   local orientation (`rotation`) so child geometry, polygons and 2×2 patterns stay
 *   rigidly aligned radially.
 * - With `rotateItems: false`, the group translates rigidly along the circular orbit
 *   defined by `anchor` without changing feature orientations.
 */
export function circularPattern(group: readonly Feature[], options: CircularPatternOptions): PatternResult {
  if (!group.length) return emptyResult()
  const ordered = orderGroup(group)
  const count = assertCount(options.count, 'count')
  const center: Point2 = options.center
    ? [assertFinite(options.center[0], 'center[0]'), assertFinite(options.center[1], 'center[1]')]
    : [0, 0]
  const angle = assertFinite(options.angle ?? 360, 'angle')
  const mode = options.mode ?? 'total'
  const rotateItems = options.rotateItems ?? true
  const dzStep = assertFinite(options.dz ?? 0, 'dz')

  let stepDeg = 0
  if (count > 1) {
    if (mode === 'step') {
      stepDeg = angle
    } else {
      const isFullCircle = Math.abs(Math.abs(angle) - 360) < 1e-9
      stepDeg = isFullCircle ? angle / count : angle / (count - 1)
    }
  }

  const primarySet = identifyPrimaryIds(ordered)
  const primaryFeature = ordered.find((f) => primarySet.has(f.id)) ?? ordered[0]
  const anchor: Point2 = options.anchor
    ? [assertFinite(options.anchor[0], 'anchor[0]'), assertFinite(options.anchor[1], 'anchor[1]')]
    : [primaryFeature.x, primaryFeature.y]

  const used = initUsedIds(ordered, options)
  const generator = options.idGenerator ?? uid
  const result = emptyResult()

  if (options.includeOriginal) {
    appendOriginal(ordered, result)
  }

  for (let k = 1; k < count; k++) {
    const thetaDeg = k * stepDeg
    const rad = thetaDeg * DEG
    const c = Math.cos(rad)
    const s = Math.sin(rad)
    const dz = k * dzStep

    const orbitDx = !rotateItems
      ? center[0] + (anchor[0] - center[0]) * c - (anchor[1] - center[1]) * s - anchor[0]
      : 0
    const orbitDy = !rotateItems
      ? center[1] + (anchor[0] - center[0]) * s + (anchor[1] - center[1]) * c - anchor[1]
      : 0

    const instance = instantiateGroup(ordered, used, generator, primarySet, {
      nameSuffix: `${k + 1}`,
      mapFeature: (f) => {
        if (!rotateItems) return translated(f, primaryFeature, orbitDx, orbitDy, dz)
        if (!samePlane(f, primaryFeature))
          return carryFeature(
            f,
            motionAround(
              frameOf(primaryFeature.plane).z,
              thetaDeg,
              toWorld(primaryFeature.plane, [...center, 0]),
              toWorld(primaryFeature.plane, [0, 0, dz]),
            ),
          )
        const rx = f.x - center[0]
        const ry = f.y - center[1]
        return {
          ...f,
          x: center[0] + rx * c - ry * s,
          y: center[1] + rx * s + ry * c,
          z: f.z + dz,
          rotation: f.rotation + thetaDeg,
        }
      },
    })
    result.groups.push(instance.features)
    result.features.push(...instance.features)
    result.primaryIds.push(instance.primaryId)
    result.idMaps.push(instance.idMap)
  }

  return result
}

/** The mirror image across any plane. The outline turns over in y and keeps the order of its corners. */
function mirrorAnywhere(f: Feature, normal: Vec3, level: number): Feature {
  const point = ([x, y]: [number, number]): [number, number] => [cleanZero(x), cleanZero(-y)]
  const turned = (c: Curve): Curve =>
    c.kind === 'line'
      ? { ...c, a: [c.a[0], -c.a[1]], b: [c.b[0], -c.b[1]] }
      : c.kind === 'arc'
        ? { ...c, c: [c.c[0], -c.c[1]], start: -c.start, sweep: -c.sweep }
        : { ...c, c: [c.c[0], -c.c[1]] }
  return {
    ...reflected(f, normal, level),
    points: f.points?.map(point),
    curveLoop: f.curveLoop?.map(turned),
    ...(f.outlines ? { outlines: mapOutlines(f, point, turned) } : {}),
    splines:
      f.splines &&
      mapSplines(
        f.splines,
        ([x, y]) => [x, -y],
        ([x, y]) => [x, -y],
      ),
  }
}

function flipRim(rim: Feature['rim']): Feature['rim'] {
  if (rim === 'top') return 'bottom'
  if (rim === 'bottom') return 'top'
  return 'both'
}

function mirrorFeatureAcrossLine(f: Feature, origin: Point2, lineAngleDeg: number): Feature {
  const alphaRad = lineAngleDeg * DEG
  const twoAlpha = 2 * alphaRad
  const m00 = Math.cos(twoAlpha)
  const m01 = Math.sin(twoAlpha)
  const rx = f.x - origin[0]
  const ry = f.y - origin[1]
  const nx = origin[0] + m00 * rx + m01 * ry
  const ny = origin[1] + m01 * rx - m00 * ry

  // Exact reflection decomposition:
  //   M(alpha) * R(theta) = R(2*alpha - theta) * Sy = R(2*alpha - theta - 180) * Sx
  // Choose Sy for horizontal-ish lines (including XZ, y=x) and Sx for vertical-ish lines
  // (including YZ) so axis-aligned unrotated shapes keep rotation = 0.
  const useFlipY = Math.abs(Math.cos(alphaRad)) >= Math.abs(Math.sin(alphaRad)) - 1e-12
  const nRot = useFlipY ? 2 * lineAngleDeg - f.rotation : 2 * lineAngleDeg - f.rotation - 180

  let points = clonePoints(f.points)
  const across = ([px, py]: [number, number]): [number, number] =>
    useFlipY ? [cleanZero(px), cleanZero(-py)] : [cleanZero(-px), cleanZero(py)]
  // Negating one local coordinate reflects the polygon while keeping normalized [-0.5, 0.5]
  // coordinates exact; reversing the loop restores the original winding orientation.
  if (f.shape === 'polygon' && points) points = points.map(across).reverse()

  const reflect = ([x, y]: Pt): Pt => (useFlipY ? [x, -y] : [-x, y])
  const turned = (c: Curve): Curve => {
    if (c.kind === 'line') return { ...c, a: reflect(c.b), b: reflect(c.a) }
    if (c.kind === 'arc') return { ...c, c: reflect(c.c), start: (useFlipY ? 0 : 180) - c.start - c.sweep }
    return { ...c, c: reflect(c.c) }
  }
  return {
    ...f,
    curveLoop: f.curveLoop?.slice().reverse().map(turned),
    ...(f.outlines ? { outlines: mapOutlines(f, across, turned, true) } : {}),
    splines: f.splines && mapSplines(f.splines, reflect, reflect),
    x: nx,
    y: ny,
    rotation: f.pattern?.count !== undefined ? 2 * lineAngleDeg - f.rotation : nRot,
    points,
    // Reversing vertices also reverses the start and end of every edge.
    ...(points && f.rules
      ? {
          rules: f.rules.map((r) => {
            const n = points!.length
            const edge = (i: number) => (2 * n - 2 - i) % n
            return {
              ...r,
              i: r.type === 'fixed' ? n - 1 - r.i : edge(r.i),
              j: r.j === undefined ? undefined : edge(r.j),
            }
          }),
        }
      : {}),
  }
}

/**
 * Mirrors an independent Feature group across a cardinal plane (`'yz'`, `'xz'`, `'xy'`)
 * or an arbitrary vertical plane defined by a 2D line in XY (`plane: 'line'`).
 *
 * - Vertical mirrors (`'yz'`, `'xz'`, `'line'`) reflect positions, rotations, 2×2 `pattern`
 *   orientations, and polygon vertices (preserving normalized `[-0.5, 0.5]` bounds and winding).
 * - Horizontal mirrors (`'xy'`) reflect `z` across `z = offset` while keeping `h >= 0` and
 *   flipping chamfer/fillet `rim` (`'top' <-> 'bottom'`).
 */
export function mirror(group: readonly Feature[], options: MirrorOptions): PatternResult {
  if (!group.length) return emptyResult()
  const ordered = orderGroup(group)
  const used = initUsedIds(ordered, options)
  const generator = options.idGenerator ?? uid
  const primarySet = identifyPrimaryIds(ordered)
  const nameSuffix = options.nameSuffix ?? 'mirror'

  let mapFeature: (f: Feature) => Feature
  if (options.plane === 'line') {
    if ('from' in options) {
      const x1 = assertFinite(options.from[0], 'from[0]')
      const y1 = assertFinite(options.from[1], 'from[1]')
      const x2 = assertFinite(options.to[0], 'to[0]')
      const y2 = assertFinite(options.to[1], 'to[1]')
      const dx = x2 - x1
      const dy = y2 - y1
      if (Math.hypot(dx, dy) < 1e-9) {
        throw new Error('Mirror line requires two distinct points.')
      }
      const lineAngleDeg = Math.atan2(dy, dx) / DEG
      mapFeature = (f) => mirrorFeatureAcrossLine(f, [x1, y1], lineAngleDeg)
    } else {
      const ox = assertFinite(options.origin[0], 'origin[0]')
      const oy = assertFinite(options.origin[1], 'origin[1]')
      const lineAngleDeg = assertFinite(options.angle, 'angle')
      mapFeature = (f) => mirrorFeatureAcrossLine(f, [ox, oy], lineAngleDeg)
    }
  } else {
    // The mirror normal is specified in the selected part's coordinates.
    // Each side feature has its own local axes; transform that same normal.
    const offset = assertFinite(options.offset ?? 0, 'offset')
    const axis = options.plane === 'yz' ? 0 : options.plane === 'xz' ? 1 : 2
    const normal = (f: Feature) =>
      localTranslation(axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0, ordered[0].plane, f.plane)
    const byId = new Map(ordered.map((f) => [f.id, f]))
    // On a sloped plane, or under a sloped mirror, no axis of the sketch is the one that turns over.
    const straight = (f: Feature) => isMain(f.plane) && normal(f).some((n) => Math.abs(n) === 1)
    const across = toWorld(ordered[0].plane, [axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0])
    mapFeature = (f) => {
      const vec = normal(f)
      const k = vec.findIndex((n) => n !== 0)
      const level = offset * vec[k]
      let mirrored: Feature
      if (!straight(f)) mirrored = mirrorAnywhere(f, across, offset)
      else if (k === 2) {
        const open = f.shell?.open
        mirrored = {
          ...f,
          ...(f.draft ? { ...draftCap(f), draft: -f.draft } : {}),
          z: 2 * level - (f.z + f.h),
          rim: flipRim(f.rim),
          drill: f.drill ? { ...f.drill, side: f.drill.side === 1 ? -1 : 1 } : undefined,
          shell: f.shell
            ? { ...f.shell, open: open === 'top' ? 'bottom' : open === 'bottom' ? 'top' : 'both' }
            : undefined,
        }
      } else
        mirrored =
          k === 0 ? mirrorFeatureAcrossLine(f, [level, 0], 90) : mirrorFeatureAcrossLine(f, [0, level], 0)
      const parent = f.support ? byId.get(f.support) : undefined
      if (!parent && k === 2 && f.support) return { ...mirrored, on: undefined, support: undefined }
      if (parent && f.on && !straight(parent)) {
        const { key, of } = f.on
        mirrored.on = {
          ...f.on,
          key: /^[+-]y/.test(key) ? (key[0] === '+' ? '-' : '+') + key.slice(1) : key,
          of: parent.pattern ? of.replace(/~([0-3])$/, (_, i) => '~' + (Number(i) ^ 3)) : of,
        }
      } else if (parent && f.on) {
        const dimension = normal(parent).findIndex((n) => n !== 0)
        let { key, of } = f.on
        if (dimension === 2) {
          if (key === 'top') key = 'bottom'
          else if (key === 'bottom') key = 'top'
          else if (/^[+-]..$/.test(key)) key = key.slice(0, 2) + (key[2] === 't' ? 'b' : 't')
        } else {
          if (key[1] === (dimension === 0 ? 'x' : 'y')) key = (key[0] === '+' ? '-' : '+') + key.slice(1)
          const side = /^(o(\d+))?e(\d+)$/.exec(key),
            n = side && outlinesOf(parent)[Number(side[2] ?? 0)]?.points.length
          if (side && n) key = (side[1] ?? '') + 'e' + ((2 * n - 2 - Number(side[3])) % n)
          if (parent.pattern)
            of = of.replace(/~([0-3])$/, (_, i) => '~' + (Number(i) ^ (dimension === 0 ? 1 : 3)))
        }
        mirrored.on = { ...f.on, key, of }
      }
      return mirrored
    }
  }

  const instance = instantiateGroup(ordered, used, generator, primarySet, {
    nameSuffix,
    mapFeature,
  })

  return {
    features: instance.features,
    groups: [instance.features],
    primaryIds: [instance.primaryId],
    idMaps: [instance.idMap],
  }
}
