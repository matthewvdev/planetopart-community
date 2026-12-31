import type { SolidMesh } from './model.ts'

export type Vec3 = [number, number, number]

export interface BoundingBox {
  min: Vec3
  max: Vec3
  size: Vec3
  center: Vec3
  diagonal: number
  empty: boolean
}

export interface SolidMetrics {
  triangleCount: number
  /** Total surface area in mm². */
  surfaceArea: number
  /** Signed enclosed volume in mm³ (positive for outward CCW winding). */
  signedVolume: number
  /** Unsigned enclosed volume in mm³ (`Math.abs(signedVolume)`). */
  volume: number
  /** Axis-aligned bounding box in mm. */
  bounds: BoundingBox
  /** Volume-weighted centroid in mm (falls back to `surfaceCentroid` when volume is zero). */
  centroid: Vec3
  /** Area-weighted surface centroid in mm (falls back to `bounds.center` when area is zero). */
  surfaceCentroid: Vec3
  /** True when the mesh encloses non-zero volume (`volume > 1e-12`). */
  hasVolume: boolean
}

export interface SolidMeasurement extends SolidMetrics {
  id?: string
  /** Number of sharp display edge segments (`Math.floor(edges.length / 6)`). */
  edgeCount: number
  /** Sum of lengths of all edge segments in mm. */
  totalEdgeLength: number
  /** Surface area grouped by owning feature ID (mm²), when `owners` is provided. */
  featureAreas?: Record<string, number>
}

export interface FeatureMeasurement {
  featureId: string
  triangleCount: number
  surfaceArea: number
  bounds: BoundingBox
  surfaceCentroid: Vec3
}

export interface AssemblyMeasurement {
  bodyCount: number
  triangleCount: number
  edgeCount: number
  surfaceArea: number
  volume: number
  totalEdgeLength: number
  bounds: BoundingBox
  centroid: Vec3
  surfaceCentroid: Vec3
  bodies: SolidMeasurement[]
}

export interface SegmentHit {
  /** Shortest Euclidean distance from query point to the segment in mm. */
  distance: number
  /** Closest point on the segment in mm. */
  closest: Vec3
  /** Clamped parameter `t` in `[0, 1]` along `a -> b`. */
  t: number
  /** Length of the segment in mm. */
  segmentLength: number
  /** Segment start endpoint in mm. */
  a: Vec3
  /** Segment end endpoint in mm. */
  b: Vec3
}

export interface EdgeDistanceResult extends SegmentHit {
  /** Zero-based segment index (`edges` float offset is `segmentIndex * 6`). */
  segmentIndex: number
  /** Vector from query point to `closest` (`[closest - point]`) in mm. */
  delta: Vec3
}

export interface TriangleDistanceResult {
  /** Shortest Euclidean distance from query point to the triangle surface in mm. */
  distance: number
  /** Closest point on the triangle in mm. */
  closest: Vec3
  /** Vector from query point to `closest` in mm. */
  delta: Vec3
  /** Zero-based triangle index (`positions` float offset is `triangleIndex * 9`). */
  triangleIndex: number
  /** Unit face normal of the closest triangle (zero vector if degenerate). */
  normal: Vec3
  /** Owning feature ID if `owners` was provided. */
  owner?: string
}

export interface EdgePairDistance {
  /** Shortest Euclidean distance between the two 3D segments in mm. */
  distance: number
  /** Closest point on segment A in mm. */
  closestA: Vec3
  /** Closest point on segment B in mm. */
  closestB: Vec3
  /** Clamped parameter `s` in `[0, 1]` along segment A. */
  s: number
  /** Clamped parameter `t` in `[0, 1]` along segment B. */
  t: number
  /** Vector from `closestA` to `closestB` in mm. */
  delta: Vec3
  /** Directed angle between segment directions in degrees `[0, 180]`, or `0` if degenerate. */
  angle: number
  /** True when the two segments are parallel (or anti-parallel) within `1e-5` rad. */
  parallel: boolean
}

export interface PointPairDistance {
  distance: number
  delta: Vec3
  midpoint: Vec3
}

const EPS = 1e-12
const DEG = 180 / Math.PI

const cleanZero = (n: number): number => (Object.is(n, -0) || n === 0 ? 0 : n)
const cleanVec = (x: number, y: number, z: number): Vec3 => [cleanZero(x), cleanZero(y), cleanZero(z)]

interface NeumaierSum {
  sum: number
  comp: number
}

function makeSum(): NeumaierSum {
  return { sum: 0, comp: 0 }
}

function addSum(acc: NeumaierSum, value: number): void {
  const t = acc.sum + value
  if (Math.abs(acc.sum) >= Math.abs(value)) {
    acc.comp += (acc.sum - t) + value
  } else {
    acc.comp += (value - t) + acc.sum
  }
  acc.sum = t
}

function finishSum(acc: NeumaierSum): number {
  return cleanZero(acc.sum + acc.comp)
}

function emptyBoundingBox(): BoundingBox {
  return {
    min: [0, 0, 0],
    max: [0, 0, 0],
    size: [0, 0, 0],
    center: [0, 0, 0],
    diagonal: 0,
    empty: true,
  }
}

function buildBoundingBox(
  minX: number, minY: number, minZ: number,
  maxX: number, maxY: number, maxZ: number,
): BoundingBox {
  if (!Number.isFinite(minX)) return emptyBoundingBox()
  const sx = maxX - minX
  const sy = maxY - minY
  const sz = maxZ - minZ
  return {
    min: cleanVec(minX, minY, minZ),
    max: cleanVec(maxX, maxY, maxZ),
    size: cleanVec(sx, sy, sz),
    center: cleanVec((minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5),
    diagonal: Math.hypot(sx, sy, sz),
    empty: false,
  }
}

/**
 * Computes the axis-aligned 3D bounding box of packed xyz coordinates
 * (works on non-indexed triangle `positions`, `edges`, or any xyz `Float32Array`).
 */
export function boundingBox(coords: ArrayLike<number>): BoundingBox {
  const count = Math.floor(coords.length / 3)
  if (count === 0) return emptyBoundingBox()
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
  for (let i = 0; i < count * 3; i += 3) {
    const x = coords[i]
    const y = coords[i + 1]
    const z = coords[i + 2]
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (z < minZ) minZ = z
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
    if (z > maxZ) maxZ = z
  }
  return buildBoundingBox(minX, minY, minZ, maxX, maxY, maxZ)
}

/** Merges multiple bounding boxes, skipping empty ones. */
export function mergeBoundingBoxes(boxes: readonly BoundingBox[]): BoundingBox {
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
  for (const b of boxes) {
    if (b.empty) continue
    if (b.min[0] < minX) minX = b.min[0]
    if (b.min[1] < minY) minY = b.min[1]
    if (b.min[2] < minZ) minZ = b.min[2]
    if (b.max[0] > maxX) maxX = b.max[0]
    if (b.max[1] > maxY) maxY = b.max[1]
    if (b.max[2] > maxZ) maxZ = b.max[2]
  }
  return buildBoundingBox(minX, minY, minZ, maxX, maxY, maxZ)
}

/**
 * Computes exact solid geometry metrics (surface area, signed/unsigned volume,
 * bounding box, volume centroid, and surface centroid) from non-indexed triangle
 * xyz coordinates (9 numbers per triangle).
 *
 * Shifts coordinates to an internal reference vertex and uses Neumaier compensated
 * summation so solids positioned far from the origin preserve full precision.
 */
export function measureTriangles(positions: ArrayLike<number>): SolidMetrics {
  const triangleCount = Math.floor(positions.length / 9)
  if (triangleCount === 0) {
    return {
      triangleCount: 0,
      surfaceArea: 0,
      signedVolume: 0,
      volume: 0,
      bounds: emptyBoundingBox(),
      centroid: [0, 0, 0],
      surfaceCentroid: [0, 0, 0],
      hasVolume: false,
    }
  }

  let ox = 0, oy = 0, oz = 0
  let hasOrigin = false
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity

  const areaSum = makeSum()
  const vol6Sum = makeSum()
  const surfX = makeSum(), surfY = makeSum(), surfZ = makeSum()
  const volX = makeSum(), volY = makeSum(), volZ = makeSum()

  const limit = triangleCount * 9
  for (let i = 0; i < limit; i += 9) {
    const ax = positions[i], ay = positions[i + 1], az = positions[i + 2]
    const bx = positions[i + 3], by = positions[i + 4], bz = positions[i + 5]
    const cx = positions[i + 6], cy = positions[i + 7], cz = positions[i + 8]

    if (!hasOrigin && Number.isFinite(ax) && Number.isFinite(ay) && Number.isFinite(az)) {
      ox = ax; oy = ay; oz = az
      hasOrigin = true
    }

    if (ax < minX) minX = ax; if (ax > maxX) maxX = ax
    if (ay < minY) minY = ay; if (ay > maxY) maxY = ay
    if (az < minZ) minZ = az; if (az > maxZ) maxZ = az
    if (bx < minX) minX = bx; if (bx > maxX) maxX = bx
    if (by < minY) minY = by; if (by > maxY) maxY = by
    if (bz < minZ) minZ = bz; if (bz > maxZ) maxZ = bz
    if (cx < minX) minX = cx; if (cx > maxX) maxX = cx
    if (cy < minY) minY = cy; if (cy > maxY) maxY = cy
    if (cz < minZ) minZ = cz; if (cz > maxZ) maxZ = cz

    // Edge vectors for exact area: 0.5 * |(B - A) x (C - A)|
    const ux = bx - ax, uy = by - ay, uz = bz - az
    const vx = cx - ax, vy = cy - ay, vz = cz - az
    const nx = uy * vz - uz * vy
    const ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx
    const triArea = 0.5 * Math.hypot(nx, ny, nz)

    // Shifted coordinates relative to reference origin O
    const dax = ax - ox, day = ay - oy, daz = az - oz
    const dbx = bx - ox, dby = by - oy, dbz = bz - oz
    const dcx = cx - ox, dcy = cy - oy, dcz = cz - oz

    const sumX = dax + dbx + dcx
    const sumY = day + dby + dcy
    const sumZ = daz + dbz + dcz

    if (triArea > 0) {
      addSum(areaSum, triArea)
      addSum(surfX, triArea * sumX)
      addSum(surfY, triArea * sumY)
      addSum(surfZ, triArea * sumZ)
    }

    // Signed 6 * tetrahedron volume: da · (db × dc)
    const crossX = dby * dcz - dbz * dcy
    const crossY = dbz * dcx - dbx * dcz
    const crossZ = dbx * dcy - dby * dcx
    const v6 = dax * crossX + day * crossY + daz * crossZ

    if (v6 !== 0) {
      addSum(vol6Sum, v6)
      addSum(volX, v6 * sumX)
      addSum(volY, v6 * sumY)
      addSum(volZ, v6 * sumZ)
    }
  }

  const bounds = buildBoundingBox(minX, minY, minZ, maxX, maxY, maxZ)
  const area = finishSum(areaSum)
  const v6Total = finishSum(vol6Sum)
  const signedVol = cleanZero(v6Total / 6)
  const absVol = cleanZero(Math.abs(signedVol))

  const surfaceCentroid: Vec3 = area > EPS
    ? cleanVec(
        ox + finishSum(surfX) / (3 * area),
        oy + finishSum(surfY) / (3 * area),
        oz + finishSum(surfZ) / (3 * area),
      )
    : bounds.center

  const hasVolume = absVol > EPS
  const centroid: Vec3 = hasVolume
    ? cleanVec(
        ox + finishSum(volX) / (4 * v6Total),
        oy + finishSum(volY) / (4 * v6Total),
        oz + finishSum(volZ) / (4 * v6Total),
      )
    : surfaceCentroid

  return {
    triangleCount,
    surfaceArea: area,
    signedVolume: signedVol,
    volume: absVol,
    bounds,
    centroid,
    surfaceCentroid,
    hasVolume,
  }
}

/** Total surface area (mm²) of non-indexed triangle xyz coordinates. */
export function surfaceArea(positions: ArrayLike<number>): number {
  const limit = Math.floor(positions.length / 9) * 9
  const acc = makeSum()
  for (let i = 0; i < limit; i += 9) {
    const ax = positions[i], ay = positions[i + 1], az = positions[i + 2]
    const ux = positions[i + 3] - ax, uy = positions[i + 4] - ay, uz = positions[i + 5] - az
    const vx = positions[i + 6] - ax, vy = positions[i + 7] - ay, vz = positions[i + 8] - az
    const nx = uy * vz - uz * vy
    const ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx
    addSum(acc, 0.5 * Math.hypot(nx, ny, nz))
  }
  return finishSum(acc)
}

/** Signed volume (mm³) of a closed non-indexed triangle mesh. */
export function signedVolume(positions: ArrayLike<number>): number {
  const limit = Math.floor(positions.length / 9) * 9
  if (limit === 0) return 0
  const ox = positions[0], oy = positions[1], oz = positions[2]
  const acc = makeSum()
  for (let i = 0; i < limit; i += 9) {
    const dax = positions[i] - ox, day = positions[i + 1] - oy, daz = positions[i + 2] - oz
    const dbx = positions[i + 3] - ox, dby = positions[i + 4] - oy, dbz = positions[i + 5] - oz
    const dcx = positions[i + 6] - ox, dcy = positions[i + 7] - oy, dcz = positions[i + 8] - oz
    const v6 =
      dax * (dby * dcz - dbz * dcy) +
      day * (dbz * dcx - dbx * dcz) +
      daz * (dbx * dcy - dby * dcx)
    addSum(acc, v6)
  }
  return cleanZero(finishSum(acc) / 6)
}

/** Unsigned enclosed volume (mm³) of a closed non-indexed triangle mesh. */
export function volume(positions: ArrayLike<number>): number {
  return cleanZero(Math.abs(signedVolume(positions)))
}

/** Volume centroid (mm) of a closed non-indexed triangle mesh (falls back to surface centroid if zero-volume). */
export function centroid(positions: ArrayLike<number>): Vec3 {
  return measureTriangles(positions).centroid
}

/** Total length (mm) of packed edge segments (6 floats per segment: `ax,ay,az,bx,by,bz`). */
export function totalEdgeLength(edges: ArrayLike<number>): number {
  const limit = Math.floor(edges.length / 6) * 6
  const acc = makeSum()
  for (let i = 0; i < limit; i += 6) {
    addSum(acc, Math.hypot(edges[i + 3] - edges[i], edges[i + 4] - edges[i + 1], edges[i + 5] - edges[i + 2]))
  }
  return finishSum(acc)
}

/** Length (mm) of a single edge segment by 0-based `segmentIndex`, or `0` if out of range. */
export function edgeSegmentLength(edges: ArrayLike<number>, segmentIndex: number): number {
  const i = segmentIndex * 6
  if (segmentIndex < 0 || i + 5 >= edges.length) return 0
  return Math.hypot(edges[i + 3] - edges[i], edges[i + 4] - edges[i + 1], edges[i + 5] - edges[i + 2])
}

/**
 * Measures a `SolidMesh` (or partial mesh with `positions` and optional `edges`, `owners`, `id`),
 * returning surface area, volume, bounding box, centroid, edge totals, and per-feature areas.
 */
export function measureSolid(
  mesh: Pick<SolidMesh, 'positions'> & Partial<Pick<SolidMesh, 'id' | 'edges' | 'owners'>>,
): SolidMeasurement {
  const base = measureTriangles(mesh.positions)
  const edges = mesh.edges
  const edgeCount = edges ? Math.floor(edges.length / 6) : 0
  const edgeLen = edges ? totalEdgeLength(edges) : 0

  let featureAreas: Record<string, number> | undefined
  if (mesh.owners && mesh.owners.length > 0) {
    const sums = new Map<string, NeumaierSum>()
    const count = Math.min(base.triangleCount, mesh.owners.length)
    const p = mesh.positions
    for (let t = 0; t < count; t++) {
      const i = t * 9
      const ax = p[i], ay = p[i + 1], az = p[i + 2]
      const ux = p[i + 3] - ax, uy = p[i + 4] - ay, uz = p[i + 5] - az
      const vx = p[i + 6] - ax, vy = p[i + 7] - ay, vz = p[i + 8] - az
      const area = 0.5 * Math.hypot(
        uy * vz - uz * vy,
        uz * vx - ux * vz,
        ux * vy - uy * vx,
      )
      const owner = mesh.owners[t]
      let acc = sums.get(owner)
      if (!acc) {
        acc = makeSum()
        sums.set(owner, acc)
      }
      addSum(acc, area)
    }
    featureAreas = {}
    for (const [k, acc] of sums) featureAreas[k] = finishSum(acc)
  }

  return {
    ...base,
    id: mesh.id,
    edgeCount,
    totalEdgeLength: edgeLen,
    featureAreas,
  }
}

/** Measures only the triangles belonging to a specific `featureId` in a `SolidMesh`. */
export function measureFeature(mesh: Pick<SolidMesh, 'positions' | 'owners'>, featureId: string): FeatureMeasurement {
  const p = mesh.positions
  const count = Math.min(Math.floor(p.length / 9), mesh.owners.length)
  let triCount = 0
  let ox = 0, oy = 0, oz = 0
  let hasOrigin = false
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
  const areaSum = makeSum()
  const sx = makeSum(), sy = makeSum(), sz = makeSum()

  for (let t = 0; t < count; t++) {
    if (mesh.owners[t] !== featureId) continue
    triCount++
    const i = t * 9
    const ax = p[i], ay = p[i + 1], az = p[i + 2]
    const bx = p[i + 3], by = p[i + 4], bz = p[i + 5]
    const cx = p[i + 6], cy = p[i + 7], cz = p[i + 8]
    if (!hasOrigin) { ox = ax; oy = ay; oz = az; hasOrigin = true }

    if (ax < minX) minX = ax; if (ax > maxX) maxX = ax
    if (ay < minY) minY = ay; if (ay > maxY) maxY = ay
    if (az < minZ) minZ = az; if (az > maxZ) maxZ = az
    if (bx < minX) minX = bx; if (bx > maxX) maxX = bx
    if (by < minY) minY = by; if (by > maxY) maxY = by
    if (bz < minZ) minZ = bz; if (bz > maxZ) maxZ = bz
    if (cx < minX) minX = cx; if (cx > maxX) maxX = cx
    if (cy < minY) minY = cy; if (cy > maxY) maxY = cy
    if (cz < minZ) minZ = cz; if (cz > maxZ) maxZ = cz

    const ux = bx - ax, uy = by - ay, uz = bz - az
    const vx = cx - ax, vy = cy - ay, vz = cz - az
    const area = 0.5 * Math.hypot(
      uy * vz - uz * vy,
      uz * vx - ux * vz,
      ux * vy - uy * vx,
    )
    if (area > 0) {
      addSum(areaSum, area)
      addSum(sx, area * ((ax - ox) + (bx - ox) + (cx - ox)))
      addSum(sy, area * ((ay - oy) + (by - oy) + (cy - oy)))
      addSum(sz, area * ((az - oz) + (bz - oz) + (cz - oz)))
    }
  }

  const bounds = buildBoundingBox(minX, minY, minZ, maxX, maxY, maxZ)
  const area = finishSum(areaSum)
  const surfaceCentroid: Vec3 = area > EPS
    ? cleanVec(
        ox + finishSum(sx) / (3 * area),
        oy + finishSum(sy) / (3 * area),
        oz + finishSum(sz) / (3 * area),
      )
    : bounds.center

  return {
    featureId,
    triangleCount: triCount,
    surfaceArea: area,
    bounds,
    surfaceCentroid,
  }
}

/** Measures an assembly of multiple `SolidMesh` bodies (combined bounds, total volume/area, weighted centroid). */
export function measureAssembly(
  meshes: readonly (Pick<SolidMesh, 'positions'> & Partial<Pick<SolidMesh, 'id' | 'edges' | 'owners'>>)[],
): AssemblyMeasurement {
  const bodies = meshes.map(m => measureSolid(m))
  const bounds = mergeBoundingBoxes(bodies.map(b => b.bounds))
  let triangleCount = 0
  let edgeCount = 0
  const areaSum = makeSum()
  const volSum = makeSum()
  const edgeLenSum = makeSum()
  const vcx = makeSum(), vcy = makeSum(), vcz = makeSum()
  const scx = makeSum(), scy = makeSum(), scz = makeSum()
  const ox = bounds.center[0], oy = bounds.center[1], oz = bounds.center[2]

  for (const b of bodies) {
    triangleCount += b.triangleCount
    edgeCount += b.edgeCount
    addSum(areaSum, b.surfaceArea)
    addSum(volSum, b.volume)
    addSum(edgeLenSum, b.totalEdgeLength)
    if (b.volume > 0) {
      addSum(vcx, b.volume * (b.centroid[0] - ox))
      addSum(vcy, b.volume * (b.centroid[1] - oy))
      addSum(vcz, b.volume * (b.centroid[2] - oz))
    }
    if (b.surfaceArea > 0) {
      addSum(scx, b.surfaceArea * (b.surfaceCentroid[0] - ox))
      addSum(scy, b.surfaceArea * (b.surfaceCentroid[1] - oy))
      addSum(scz, b.surfaceArea * (b.surfaceCentroid[2] - oz))
    }
  }

  const totalArea = finishSum(areaSum)
  const totalVol = finishSum(volSum)
  const surfaceCentroid: Vec3 = totalArea > EPS
    ? cleanVec(
        ox + finishSum(scx) / totalArea,
        oy + finishSum(scy) / totalArea,
        oz + finishSum(scz) / totalArea,
      )
    : bounds.center
  const combinedCentroid: Vec3 = totalVol > EPS
    ? cleanVec(
        ox + finishSum(vcx) / totalVol,
        oy + finishSum(vcy) / totalVol,
        oz + finishSum(vcz) / totalVol,
      )
    : surfaceCentroid

  return {
    bodyCount: bodies.length,
    triangleCount,
    edgeCount,
    surfaceArea: totalArea,
    volume: totalVol,
    totalEdgeLength: finishSum(edgeLenSum),
    bounds,
    centroid: combinedCentroid,
    surfaceCentroid,
    bodies,
  }
}

/** Distance, delta vector, and midpoint between two 3D points. */
export function pointToPointDistance(a: Vec3, b: Vec3): PointPairDistance {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2]
  return {
    distance: Math.hypot(dx, dy, dz),
    delta: cleanVec(dx, dy, dz),
    midpoint: cleanVec((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5),
  }
}

/** Angle between two 3D direction vectors in degrees `[0, 180]`, or `0` if either vector is zero. */
export function angleBetweenVectors(u: Vec3, v: Vec3): number {
  const lu = Math.hypot(u[0], u[1], u[2])
  const lv = Math.hypot(v[0], v[1], v[2])
  if (lu <= EPS || lv <= EPS) return 0
  const dot = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (lu * lv)
  return Math.acos(Math.min(1, Math.max(-1, dot))) * DEG
}

/** Shortest distance and closest point from a 3D point `point` to line segment `a -> b`. */
export function pointToSegmentDistance(point: Vec3, a: Vec3, b: Vec3): SegmentHit {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2]
  const lenSq = abx * abx + aby * aby + abz * abz
  let t = 0
  if (lenSq > 1e-24) {
    const apx = point[0] - a[0], apy = point[1] - a[1], apz = point[2] - a[2]
    const raw = (apx * abx + apy * aby + apz * abz) / lenSq
    t = raw <= 0 ? 0 : raw >= 1 ? 1 : raw
  }
  const cx = a[0] + t * abx
  const cy = a[1] + t * aby
  const cz = a[2] + t * abz
  return {
    distance: Math.hypot(cx - point[0], cy - point[1], cz - point[2]),
    closest: cleanVec(cx, cy, cz),
    t: cleanZero(t),
    segmentLength: Math.sqrt(lenSq),
    a: cleanVec(a[0], a[1], a[2]),
    b: cleanVec(b[0], b[1], b[2]),
  }
}

/**
 * Finds the shortest distance and closest point from a 3D `point` to an array of
 * packed edge segments (6 floats per segment: `ax,ay,az,bx,by,bz`, e.g. `SolidMesh.edges`).
 * Returns `null` if `edges` contains no complete segments.
 */
export function pointToEdgesDistance(
  point: Vec3,
  edges: ArrayLike<number>,
): EdgeDistanceResult | null {
  const segCount = Math.floor(edges.length / 6)
  if (segCount === 0) return null

  const px = point[0], py = point[1], pz = point[2]
  let bestDistSq = Infinity
  let bestSeg = -1
  let bestT = 0
  let bestCx = 0, bestCy = 0, bestCz = 0
  let bestLenSq = 0

  for (let s = 0; s < segCount; s++) {
    const i = s * 6
    const ax = edges[i], ay = edges[i + 1], az = edges[i + 2]
    const bx = edges[i + 3], by = edges[i + 4], bz = edges[i + 5]
    const abx = bx - ax, aby = by - ay, abz = bz - az
    const lenSq = abx * abx + aby * aby + abz * abz
    let t = 0
    if (lenSq > 1e-24) {
      const raw = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq
      t = raw <= 0 ? 0 : raw >= 1 ? 1 : raw
    }
    const cx = ax + t * abx
    const cy = ay + t * aby
    const cz = az + t * abz
    const dx = cx - px, dy = cy - py, dz = cz - pz
    const distSq = dx * dx + dy * dy + dz * dz
    if (distSq < bestDistSq) {
      bestDistSq = distSq
      bestSeg = s
      bestT = t
      bestCx = cx; bestCy = cy; bestCz = cz
      bestLenSq = lenSq
    }
  }

  if (bestSeg < 0) return null
  const o = bestSeg * 6
  return {
    distance: Math.sqrt(bestDistSq),
    closest: cleanVec(bestCx, bestCy, bestCz),
    delta: cleanVec(bestCx - px, bestCy - py, bestCz - pz),
    t: cleanZero(bestT),
    segmentIndex: bestSeg,
    segmentLength: Math.sqrt(bestLenSq),
    a: cleanVec(edges[o], edges[o + 1], edges[o + 2]),
    b: cleanVec(edges[o + 3], edges[o + 4], edges[o + 5]),
  }
}

/**
 * The nearest point of a triangle. Drop the point straight onto the plane. Where it lands between
 * the three sides, that is the answer. Anywhere else, one of the sides is nearest.
 * A plane farther off than `reach` (squared, in mm²) cannot hold anything nearer and is left out.
 */
function closestOnTriangle(
  px: number, py: number, pz: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
  reach: number,
): Vec3 | undefined {
  // The normal is as long as twice the area. A triangle without an area has sides only.
  const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay)
  const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az)
  const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
  const size = nx * nx + ny * ny + nz * nz
  if (size > 1e-24) {
    const height = (px - ax) * nx + (py - ay) * ny + (pz - az) * nz
    if (height * height > reach * size) return
    // On the inner side of an edge the point turns the same way as the triangle.
    // How high it is above the plane makes no difference to that.
    const turn = (ux: number, uy: number, uz: number, vx: number, vy: number, vz: number) =>
      nx * ((vy - uy) * (pz - uz) - (vz - uz) * (py - uy)) +
      ny * ((vz - uz) * (px - ux) - (vx - ux) * (pz - uz)) +
      nz * ((vx - ux) * (py - uy) - (vy - uy) * (px - ux))
    if (turn(ax, ay, az, bx, by, bz) >= 0 && turn(bx, by, bz, cx, cy, cz) >= 0 && turn(cx, cy, cz, ax, ay, az) >= 0) {
      const drop = height / size
      return [px - drop * nx, py - drop * ny, pz - drop * nz]
    }
  }
  let nearest: Vec3 = [ax, ay, az]
  let gap = Infinity
  const side = (ux: number, uy: number, uz: number, vx: number, vy: number, vz: number) => {
    const dx = vx - ux, dy = vy - uy, dz = vz - uz
    const long = dx * dx + dy * dy + dz * dz
    const along = long > 1e-24 ? ((px - ux) * dx + (py - uy) * dy + (pz - uz) * dz) / long : 0
    // Past an end it is that corner itself, without rounding.
    const x = along <= 0 ? ux : along >= 1 ? vx : ux + along * dx
    const y = along <= 0 ? uy : along >= 1 ? vy : uy + along * dy
    const z = along <= 0 ? uz : along >= 1 ? vz : uz + along * dz
    const away = (x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2
    if (away < gap) {
      gap = away
      nearest = [x, y, z]
    }
  }
  side(ax, ay, az, bx, by, bz)
  side(bx, by, bz, cx, cy, cz)
  side(cx, cy, cz, ax, ay, az)
  return nearest
}

/**
 * Finds the shortest distance and closest point from a 3D `point` to a non-indexed
 * triangle mesh (`positions`, 9 floats per triangle).
 * Returns `null` if `positions` contains no complete triangles.
 */
export function pointToTrianglesDistance(
  point: Vec3,
  positions: ArrayLike<number>,
  owners?: readonly string[],
): TriangleDistanceResult | null {
  const triCount = Math.floor(positions.length / 9)
  if (triCount === 0) return null

  const px = point[0], py = point[1], pz = point[2]
  let bestDistSq = Infinity
  let bestTri = -1
  let bestClosest: Vec3 = [0, 0, 0]

  for (let t = 0; t < triCount; t++) {
    const i = t * 9
    const closest = closestOnTriangle(
      px, py, pz,
      positions[i], positions[i + 1], positions[i + 2],
      positions[i + 3], positions[i + 4], positions[i + 5],
      positions[i + 6], positions[i + 7], positions[i + 8],
      bestDistSq,
    )
    if (!closest) continue
    const dx = closest[0] - px, dy = closest[1] - py, dz = closest[2] - pz
    const distSq = dx * dx + dy * dy + dz * dz
    if (distSq < bestDistSq) {
      bestDistSq = distSq
      bestTri = t
      bestClosest = closest
    }
  }

  if (bestTri < 0) return null
  const o = bestTri * 9
  const ux = positions[o + 3] - positions[o]
  const uy = positions[o + 4] - positions[o + 1]
  const uz = positions[o + 5] - positions[o + 2]
  const vx = positions[o + 6] - positions[o]
  const vy = positions[o + 7] - positions[o + 1]
  const vz = positions[o + 8] - positions[o + 2]
  const nx = uy * vz - uz * vy
  const ny = uz * vx - ux * vz
  const nz = ux * vy - uy * vx
  const nLen = Math.hypot(nx, ny, nz)
  const normal: Vec3 = nLen > EPS ? cleanVec(nx / nLen, ny / nLen, nz / nLen) : [0, 0, 0]

  return {
    distance: Math.sqrt(bestDistSq),
    closest: cleanVec(bestClosest[0], bestClosest[1], bestClosest[2]),
    delta: cleanVec(bestClosest[0] - px, bestClosest[1] - py, bestClosest[2] - pz),
    triangleIndex: bestTri,
    normal,
    owner: owners && bestTri < owners.length ? owners[bestTri] : undefined,
  }
}

/**
 * Shortest distance, closest points and angle between the 3D segments `a0 -> a1` and `b0 -> b1`.
 * Two segments are nearest either at one of the four ends or where the full lines come closest,
 * if that place lies within both. Try all five and keep the best. Parallel lines have no such
 * place and need the ends only.
 */
export function edgeToEdgeDistance(a0: Vec3, a1: Vec3, b0: Vec3, b1: Vec3): EdgePairDistance {
  const less = (p: Vec3, q: Vec3): Vec3 => [p[0] - q[0], p[1] - q[1], p[2] - q[2]]
  const dot = (p: Vec3, q: Vec3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]
  const at = (p: Vec3, d: Vec3, k: number): Vec3 => [p[0] + k * d[0], p[1] + k * d[1], p[2] + k * d[2]]
  const alongA = less(a1, a0), alongB = less(b1, b0)
  const angle = angleBetweenVectors(alongA, alongB)

  let best = { s: 0, t: 0, onA: a0, onB: b0, distance: Infinity }
  const offer = (s: number, t: number, onA: Vec3, onB: Vec3) => {
    const distance = pointToPointDistance(onA, onB).distance
    if (distance < best.distance) best = { s, t, onA, onB, distance }
  }
  for (const [s, end] of [[0, a0], [1, a1]] as const) {
    const hit = pointToSegmentDistance(end, b0, b1)
    offer(s, hit.t, end, hit.closest)
  }
  for (const [t, end] of [[0, b0], [1, b1]] as const) {
    const hit = pointToSegmentDistance(end, a0, a1)
    offer(hit.t, t, hit.closest, end)
  }
  // The shortest link between two lines stands square on both of them.
  const across: Vec3 = [
    alongA[1] * alongB[2] - alongA[2] * alongB[1],
    alongA[2] * alongB[0] - alongA[0] * alongB[2],
    alongA[0] * alongB[1] - alongA[1] * alongB[0],
  ]
  const lean = dot(across, across)
  const longA = dot(alongA, alongA), longB = dot(alongB, alongB)
  const lines = longA > 1e-24 && longB > 1e-24
  if (lines && lean > 1e-24 * longA * longB) {
    const [x, y, z] = less(b0, a0)
    /** Solves for one line by leaving the other and the square direction out. */
    const reach = (d: Vec3) =>
      (x * (d[1] * across[2] - d[2] * across[1]) +
        y * (d[2] * across[0] - d[0] * across[2]) +
        z * (d[0] * across[1] - d[1] * across[0])) /
      lean
    const s = reach(alongB), t = reach(alongA)
    if (s >= 0 && s <= 1 && t >= 0 && t <= 1) offer(s, t, at(a0, alongA, s), at(b0, alongB, t))
  }

  const { onA, onB } = best
  return {
    distance: best.distance,
    closestA: cleanVec(...onA),
    closestB: cleanVec(...onB),
    s: cleanZero(best.s),
    t: cleanZero(best.t),
    delta: cleanVec(...less(onB, onA)),
    angle: cleanZero(angle),
    parallel: lines && (angle < 1e-3 || Math.abs(180 - angle) < 1e-3),
  }
}
