import {
  angleBetweenVectors,
  edgeToEdgeDistance,
  pointToPointDistance,
  pointToSegmentDistance,
  type Vec3,
} from './measurements.ts'
import type { SolidMesh } from './model.ts'

export type Inspection = FacePick | EdgePick
export type MeasureMode = 'points' | 'angle' | 'faces' | 'edges'
export type FacePick = {
  kind: 'face'
  id: string
  triangles: number[]
  normal: Vec3
  at: Vec3
  area: number
  perimeter: number
}
export type EdgePick = {
  kind: 'edge'
  id: string
  chain: Vec3[]
  length: number
  center?: Vec3
  diameter?: number
}
const xyz = (v: Float32Array, i: number): Vec3 => [v[i], v[i + 1], v[i + 2]]
const sum = (a: Vec3, b: Vec3, s = 1): Vec3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s]
const sub = (a: Vec3, b: Vec3): Vec3 => sum(a, b, -1)
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const mag = (p: Vec3) => Math.hypot(...p)
const unit = (p: Vec3): Vec3 => {
  const d = mag(p) || 1
  return [p[0] / d, p[1] / d, p[2] / d]
}
const key = (p: Vec3) => p.join(',')
const tilt = (degrees: number) => Math.min(degrees, 180 - degrees)

// Flood across shared edges only. Separate coplanar islands and vertex-only contacts
// must not contribute to the touched patch. No sharp-edge display threshold is used.
export function pickPatch(
  { id, positions: p }: Pick<SolidMesh, 'id' | 'positions'>,
  tri: number,
): FacePick | undefined {
  if (!Number.isInteger(tri) || tri < 0 || tri * 9 + 8 >= p.length) return
  const offset = tri * 9,
    at = xyz(p, offset)
  const normal = unit(cross(sub(xyz(p, offset + 3), at), sub(xyz(p, offset + 6), at)))
  if (!mag(normal)) return
  const gap = Math.max(0.0001, mag(at) * 3e-7)
  const shared = new Map<string, number>()
  const next = new Map<number, number[]>()
  const area = new Map<number, number>()
  const on = (i: number) =>
    Math.abs(normal[0] * (p[i] - at[0]) + normal[1] * (p[i + 1] - at[1]) + normal[2] * (p[i + 2] - at[2])) < gap
  for (let i = 0; i + 8 < p.length; i += 9) {
    if (!on(i) || !on(i + 3) || !on(i + 6)) continue
    const a = xyz(p, i),
      b = xyz(p, i + 3),
      c = xyz(p, i + 6)
    const n = cross(sub(b, a), sub(c, a)),
      size = mag(n)
    if (!size || dot(n, normal) < 0.999999 * size) continue
    area.set(i / 9, size / 2)
    const keys = [key(a), key(b), key(c)]
    const contacts: number[] = []
    next.set(i / 9, contacts)
    for (let j = 0; j < 3; j++) {
      const u = keys[j],
        v = keys[(j + 1) % 3],
        k = u < v ? u + '|' + v : v + '|' + u
      const neighbor = shared.get(k)
      if (neighbor !== undefined) {
        shared.delete(k)
        const t = Math.floor(neighbor / 3)
        contacts.push(t)
        next.get(t)!.push(i / 9)
      } else shared.set(k, i / 3 + j)
    }
  }
  const found = new Set([tri])
  let total = 0,
    perimeter = 0
  for (const t of found) {
    total += area.get(t) || 0
    for (const a of next.get(t) || []) found.add(a)
  }
  for (const k of shared.values()) {
    if (!found.has(Math.floor(k / 3))) continue
    perimeter += mag(sub(xyz(p, 3 * k), xyz(p, 3 * (k % 3 === 2 ? k - 2 : k + 1))))
  }
  if (total > 0) return { kind: 'face', id, triangles: [...found], normal, at, area: total, perimeter }
}

// Detect a complete, isolated ring by fitting three spaced points and then
// validating every vertex, turn and the accumulated perimeter against the fit.
function fitRing(chain: Vec3[]) {
  const count = chain.length - 1
  if (count < 20 || key(chain[0]) !== key(chain[count])) return
  const a = chain[0],
    b = sub(chain[Math.floor(count / 3)], a),
    c = sub(chain[Math.floor((2 * count) / 3)], a)
  const n = cross(b, c),
    den = 2 * dot(n, n)
  if (den < 1e-16) return
  const center = sum(sum(a, cross(c, n), dot(b, b) / den), cross(n, b), dot(c, c) / den)
  const r = mag(sub(center, a)),
    normal = unit(n)
  const tol = Math.max(0.00002, r * 0.0001, mag(center) * 2e-7)
  let length = 0
  for (let i = 1; i <= count; i++) {
    const d = sub(chain[i], center),
      u = sub(chain[i - 1], center)
    if (
      Math.abs(mag(d) - r) > tol ||
      Math.abs(dot(normal, d)) > tol ||
      dot(cross(u, d), normal) < 0 ||
      dot(u, d) < 0.92 * r * r
    )
      return
    length += mag(sub(u, d))
  }
  if (Math.abs(length - 2 * Math.PI * r) > 0.05 * r) return
  return { center, diameter: 2 * r, length: 2 * Math.PI * r }
}

// Indexed once for every immutable display edge buffer. Hovering no longer
// rebuilds the whole connectivity graph for each segment beneath the cursor.
const cachedLinks = new WeakMap<Float32Array, Map<string, number[]>>()
export function pickEdge(
  { id, edges: e }: Pick<SolidMesh, 'id' | 'edges'>,
  index: number,
): EdgePick | undefined {
  const o = index * 6
  if (o < 0 || o + 5 >= e.length || !Number.isInteger(index)) return
  const a = xyz(e, o),
    b = xyz(e, o + 3)
  const direction = unit(sub(b, a))
  if (!mag(direction)) return
  const cached = cachedLinks.get(e)
  const links = cached ?? new Map<string, number[]>()
  if (!cached)
    for (let j = 0; j < e.length; j += 3) {
      const k = key(xyz(e, j))
      const list = links.get(k) || []
      list.push(j % 6 === 0 ? j + 3 : j - 3)
      links.set(k, list)
    }
  if (!cached) cachedLinks.set(e, links)
  const trace = (p: Vec3, last: Vec3, line: boolean) => {
    const trail = [p],
      seen = new Set([key(p)])
    while (trail.length <= (line ? e.length / 6 : 4096)) {
      const options = links.get(key(p)) || []
      if (!line && options.length !== 2) break
      const q = options
        .map((i) => xyz(e, i))
        .find(
          (x) =>
            key(x) !== key(last) &&
            (!line ||
              (Math.abs(dot(unit(sub(x, p)), direction)) > 0.999999 &&
                mag(cross(sub(x, a), direction)) < Math.max(0.0001, mag(x) * 5e-7))),
        )
      if (!q) break
      trail.push(q)
      if (seen.has(key(q))) break
      seen.add(key(q))
      last = p
      p = q
    }
    return trail
  }
  const ring = trace(a, b, false)
  const circle = fitRing(ring)
  if (circle) return { kind: 'edge', id, chain: ring, ...circle }
  const ends = [trace(a, b, true).at(-1)!, trace(b, a, true).at(-1)!]
  return { kind: 'edge', id, chain: ends, length: mag(sub(ends[1], ends[0])) }
}

export function comparePicks(a: Inspection, b: Inspection) {
  if (a.kind === 'face' && b.kind === 'face') {
    const angle = tilt(angleBetweenVectors(a.normal, b.normal))
    if (angle < 0.001) {
      const d = dot(sub(b.at, a.at), a.normal)
      return { distance: Math.abs(d), label: 'Plane gap', angle: 0 }
    }
    return { angle }
  }
  if (a.kind === 'edge' && b.kind === 'edge') {
    if (a.center && b.center)
      return { ...pointToPointDistance(a.center, b.center), label: 'Centers', link: [a.center, b.center] }
    if (a.center || b.center) {
      const center = (a.center || b.center)!
      const line = a.center ? b : a
      const { distance, closest } = pointToSegmentDistance(center, line.chain[0], line.chain[1])
      return { distance, label: 'Center to edge', link: [center, closest] }
    }
    const x = edgeToEdgeDistance(a.chain[0], a.chain[1], b.chain[0], b.chain[1])
    return { angle: tilt(x.angle), distance: x.distance, label: 'Nearest', link: [x.closestA, x.closestB] }
  }
}
export function angleAt(points: number[][]) {
  const [a, b, c] = points as Vec3[]
  if (!c || !mag(sub(a, b)) || !mag(sub(c, b))) return
  return angleBetweenVectors(sub(a, b), sub(c, b))
}
