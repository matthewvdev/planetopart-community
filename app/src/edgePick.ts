import type { Adjacency } from './edgeGroups.ts'
import type { SolidMesh, Finish } from './model.ts'
import { pickEdge } from './inspect.ts'
import type { Vec3 } from './measurements.ts'

/** Edge polylines are pairs of world-space endpoints, in mm. */
export type EdgeTrace = Adjacency & { key: string; points: ArrayLike<number> }
export type EdgeSeed = {
  exactKey?: string
  id: string
  index: number
  point: Vec3
  tangent: Vec3
  points: Float32Array
  length: number
  diameter?: number
  tolerance: number
}
export type Projection = { x: Vec3; y: Vec3; z: Vec3; cx: number; cy: number }
export type ProjectedHit = {
  mesh: SolidMesh
  index: number
  t: number
  distance: number
  depth: number
  x: number
  y: number
}

const seg = (p: ArrayLike<number>, i: number): Vec3 => [p[i], p[i + 1], p[i + 2]]
function along(p: ArrayLike<number>, i: number, axis: Vec3) {
  return p[i] * axis[0] + p[i + 1] * axis[1] + p[i + 2] * axis[2]
}
// The orthographic viewer has a constant world-to-screen basis. Avoid creating
// 3D vectors for each edge on every pointer move. Rank in screen space and
// test occlusion on the actual edge projection, including just outside rims.
export function nearestVisible(
  meshes: SolidMesh[],
  projection: Projection,
  x: number,
  y: number,
  radius: number,
  visible: (hit: ProjectedHit) => boolean,
) {
  const { x: ax, y: ay, z, cx, cy } = projection
  const near: ProjectedHit[] = []
  for (const mesh of meshes) {
    const a = mesh.edges
    for (let i = 0; i + 5 < a.length; i += 6) {
      const u = along(a, i, ax) + cx,
        v = along(a, i, ay) + cy
      const dx = along(a, i + 3, ax) + cx - u,
        dy = along(a, i + 3, ay) + cy - v
      const span = dx * dx + dy * dy
      if (span < 0.02) continue
      const t = Math.min(1, Math.max(0, ((x - u) * dx + (y - v) * dy) / span))
      const d = (x - u - t * dx) ** 2 + (y - v - t * dy) ** 2
      if (d > radius * radius) continue
      const depth = (1 - t) * along(a, i, z) + t * along(a, i + 3, z)
      near.push({ mesh, index: i / 6, t, distance: Math.sqrt(d), depth, x: u + t * dx, y: v + t * dy })
    }
  }
  // Resolve projected ties in favour of the visible foreground edge.
  near.sort((a, b) => (Math.abs(a.distance - b.distance) < 0.03 ? a.depth - b.depth : a.distance - b.distance))
  return near.find(visible)
}
export function edgeSeed(hit: ProjectedHit): EdgeSeed | undefined {
  const { mesh, index, t } = hit,
    i = 6 * index,
    a = seg(mesh.edges, i),
    b = seg(mesh.edges, i + 3)
  const tangent = b.map((n, k) => n - a[k]) as Vec3
  const chord = Math.hypot(...tangent)
  if (chord < 1e-6) return
  const point = a.map((n, k) => n + t * tangent[k]) as Vec3
  const edge = pickEdge(mesh, index)
  if (!edge) return
  const points = Float32Array.from(edge.chain.slice(1).flatMap((v, j) => [...edge.chain[j], ...v]))
  const tolerance = Math.min(0.25, Math.max(0.045, chord * 0.007, Math.hypot(...point) * 3e-7))
  return {
    id: mesh.id,
    index,
    point,
    tangent: tangent.map((n) => n / chord) as Vec3,
    points,
    length: edge.length,
    diameter: edge.diameter,
    tolerance,
  }
}
function segmentScore(seed: EdgeSeed, p: ArrayLike<number>, i: number) {
  const [x, y, z] = seed.point,
    [tx, ty, tz] = seed.tangent
  const a = p[i],
    b = p[i + 1],
    c = p[i + 2],
    u = p[i + 3] - a,
    v = p[i + 4] - b,
    w = p[i + 5] - c
  const l = u * u + v * v + w * w
  if (l < 1e-16) return Infinity
  const same = Math.min(1, Math.abs(tx * u + ty * v + tz * w) / Math.sqrt(l))
  if (same < 0.94) return Infinity
  const t = Math.max(0, Math.min(1, ((x - a) * u + (y - b) * v + (z - c) * w) / l))
  const d = Math.hypot(x - a - t * u, y - b - t * v, z - c - t * w)
  if (d > seed.tolerance) return Infinity
  return d + seed.tolerance * (1 - same) * 2
}
// A display segment index and OpenCascade edge ID are never interchangeable.
// Match in 3D by position AND tangent so close parallel cuts stay distinct.
export function matchEdge<T extends EdgeTrace>(seed: EdgeSeed, edges: T[]): T | undefined {
  if (seed.exactKey) return edges.find((e) => e.key === seed.exactKey)
  let best = Infinity,
    result: T | undefined
  for (const e of edges) {
    for (let i = 0; i + 5 < e.points.length; i += 6) {
      const score = segmentScore(seed, e.points, i)
      if (score < best) {
        result = e
        best = score
      }
    }
  }
  return result
}
export function edgeLength(e: EdgeTrace) {
  const measured = Number(e.key.split(':')[1]) / 1e5
  if (measured > 0) return measured
  let total = 0
  for (let i = 0; i + 5 < e.points.length; i += 6) {
    const p = e.points
    total += Math.hypot(p[i] - p[i + 3], p[i + 1] - p[i + 4], p[i + 2] - p[i + 5])
  }
  return total
}
export function finishKind(amount: number): Finish {
  return amount < 0 ? 'chamfer' : 'fillet'
}
export function dragAmount(initial: number, pixels: number, scale: number, fine = false) {
  const speed = 1 / Math.max(11, scale * 2.5)
  const step = fine ? 0.01 : scale > 16 ? 0.02 : 0.1
  const raw = initial + pixels * speed * (fine ? 0.1 : 1)
  const result = Math.round(raw / step) * step
  return Math.abs(result) < 0.009 ? 0 : Math.max(-10000, Math.min(10000, Math.round(result * 1000) / 1000))
}
