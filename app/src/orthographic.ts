import type { SolidMesh } from './model.ts'
import { fitCircle, distance, type Pt } from './sketchTools.ts'
import type { Vec3 } from './measurements.ts'

export type ViewName = 'top' | 'front' | 'right' | 'iso'
export type Stroke = [Pt, Pt]
// One projected circle may come from several rims at different depths.
// Keep only the clipped strokes that actually reach the viewer.
export type DrawingRing = { c: Pt; r: number; visible: Stroke[] }
export type ViewGeometry = {
  name: ViewName
  lines: Stroke[]
  hidden: Stroke[]
  rings: DrawingRing[]
  min: Pt
  max: Pt
  center: Pt
  size: Pt
}
type Vertex = { id: number; p: Vec3 }
type Face = {
  a: Vec3
  b: Vec3
  c: Vec3
  nx: number
  ny: number
  minX: number
  maxX: number
  minY: number
  maxY: number
  high: number
  stamp: number
}
const cross = (x: number, y: number, u: number, v: number) => x * v - y * u
const pair = (a: number, b: number) => (a < b ? a * 1000000 + b : b * 1000000 + a)
const project = (name: ViewName, x: number, y: number, z: number): Vec3 =>
  name === 'top'
    ? [x, y, z]
    : name === 'front'
      ? [x, z, -y]
      : name === 'right'
        ? [y, z, x]
        : [(x + y) / Math.SQRT2, (-x + y + 2 * z) / Math.sqrt(6), (x - y + z) / Math.sqrt(3)]

function circles(edges: Map<number, [Vertex, Vertex]>, byEdge: Map<number, DrawingRing>) {
  const neighbors = new Map<number, Vertex[]>()
  const add = (a: Vertex, b: Vertex) => {
    const list = neighbors.get(a.id) || []
    list.push(b)
    neighbors.set(a.id, list)
  }
  for (const [a, b] of edges.values()) {
    add(a, b)
    add(b, a)
  }
  const result: ViewGeometry['rings'] = []
  const seen = new Set<number>()
  const unique = new Map<string, DrawingRing>()
  for (const [a] of edges.values()) {
    if (seen.has(a.id)) continue
    const loop: Pt[] = [],
      keys: number[] = []
    let p = a,
      prev = -1
    while (!seen.has(p.id)) {
      seen.add(p.id)
      const next = neighbors.get(p.id)
      if (next?.length !== 2) break
      loop.push([p.p[0], p.p[1]])
      const n = next[0].id === prev ? next[1] : next[0]
      keys.push(pair(p.id, n.id))
      prev = p.id
      p = n
    }
    if (loop.length < 20 || p.id !== a.id) continue
    const f = fitCircle(loop)
    if (
      !f ||
      f.error > Math.max(f.r * 0.0001, 0.0001) ||
      loop.some((q, i) => distance(q, loop[(i + 1) % loop.length]) > 0.4 * f.r)
    )
      continue
    const key = [...f.c, f.r].map((n) => Math.round(n * 1000)).join(',')
    let ring = unique.get(key)
    if (!ring) {
      ring = { c: f.c, r: f.r, visible: [] }
      unique.set(key, ring)
      result.push(ring)
    }
    for (const k of keys) byEdge.set(k, ring)
  }
  return result
}

// Intersect the interval 0..1 along an edge with the triangle's three
// oriented half-planes and its depth plane. Only the nearer triangle hides it.
function blocked(a: Vec3, b: Vec3, f: Face, tol: number): [number, number] | undefined {
  let lo = 0,
    hi = 1
  const restrict = (p: number, q: number) => {
    if (p >= 0 && q >= 0) return true
    if (p < 0 && q < 0) return false
    const x = p / (p - q)
    if (p < 0) lo = Math.max(lo, x)
    else hi = Math.min(hi, x)
    return hi - lo > 1e-8
  }
  const gap = (v: Vec3) => f.a[2] - v[2] + f.nx * (v[0] - f.a[0]) + f.ny * (v[1] - f.a[1]) - tol
  if (!restrict(gap(a), gap(b))) return
  function cut(u: Vec3, v: Vec3) {
    const dx = v[0] - u[0],
      dy = v[1] - u[1]
    const slop = 1e-10 * (Math.abs(dx) + Math.abs(dy))
    return restrict(
      cross(dx, dy, a[0] - u[0], a[1] - u[1]) + slop,
      cross(dx, dy, b[0] - u[0], b[1] - u[1]) + slop,
    )
  }
  if (cut(f.a, f.b) && cut(f.b, f.c) && cut(f.c, f.a)) return [lo, hi]
}

export function orthographic(meshes: SolidMesh[], name: ViewName): ViewGeometry {
  if (!meshes.length) throw Error('Show a solid before creating a sheet.')
  if (meshes.reduce((s, m) => s + m.positions.length / 9, 0) > 180000)
    throw Error('Choose a single part or simplify this assembly to 180,000 triangles for a sheet.')
  const sharp = new Map<number, [Vertex, Vertex]>(),
    silhouette = new Map<number, [Vertex, Vertex]>()
  const faces: Face[] = []
  const min: Pt = [Infinity, Infinity],
    max: Pt = [-Infinity, -Infinity]
  let serial = 0
  for (const mesh of meshes) {
    const vertices = new Map<string, Vertex>()
    const vertex = (p: Float32Array, i: number) => {
      const key = p[i] + ',' + p[i + 1] + ',' + p[i + 2]
      let v = vertices.get(key)
      if (!v) {
        const q = project(name, p[i], p[i + 1], p[i + 2])
        v = { id: serial++, p: q }
        for (let k = 0; k < 2; k++) {
          min[k] = Math.min(q[k], min[k])
          max[k] = Math.max(q[k], max[k])
        }
        vertices.set(key, v)
      }
      return v
    }
    for (let i = 0; i < mesh.edges.length; i += 6) {
      const a = vertex(mesh.edges, i),
        b = vertex(mesh.edges, i + 3)
      sharp.set(pair(a.id, b.id), [a, b])
    }
    const walk = (a: Vertex, b: Vertex) => {
      const k = pair(a.id, b.id)
      if (!silhouette.delete(k)) silhouette.set(k, [a, b])
    }
    // Adjacent front triangles cancel every interior edge, leaving
    // silhouette edges even on a smooth face with no explicit outline.
    const p = mesh.positions
    for (let i = 0; i < p.length; i += 9) {
      const A = vertex(p, i),
        B = vertex(p, i + 3),
        C = vertex(p, i + 6)
      const a = A.p,
        b = B.p,
        c = C.p
      const x = b[0] - a[0],
        y = b[1] - a[1],
        u = c[0] - a[0],
        v = c[1] - a[1]
      const det = cross(x, y, u, v)
      if (det <= 1e-12) continue
      walk(A, B)
      walk(B, C)
      walk(C, A)
      const s = b[2] - a[2],
        t = c[2] - a[2]
      faces.push({
        a,
        b,
        c,
        nx: (s * v - t * y) / det,
        ny: (x * t - u * s) / det,
        minX: Math.min(a[0], b[0], c[0]),
        maxX: Math.max(a[0], b[0], c[0]),
        minY: Math.min(a[1], b[1], c[1]),
        maxY: Math.max(a[1], b[1], c[1]),
        high: Math.max(a[2], b[2], c[2]),
        stamp: -1,
      })
    }
  }
  const size: Pt = [max[0] - min[0], max[1] - min[1]]
  if (!(size[0] > 0 && size[1] > 0 && faces.length)) throw Error('This projection has no visible surfaces.')
  const center: Pt = [min[0] + size[0] / 2, min[1] + size[1] / 2]
  const tol = Math.max(1e-5, Math.max(...size) * 1e-8)
  const lines: Stroke[] = [],
    hidden: Stroke[] = []
  const byEdge = new Map<number, DrawingRing>()
  const rings = name === 'iso' ? [] : circles(sharp, byEdge)
  for (const [k, e] of silhouette) sharp.set(k, e)
  if (sharp.size > 60000) throw Error('Too many edges for one drawing. Choose a smaller part.')
  const count = Math.min(112, Math.max(6, Math.ceil(Math.sqrt(faces.length / 4))))
  const tiles = Array.from({ length: count * count }, () => [] as Face[])
  const cell = (n: number, i: 0 | 1) =>
    Math.max(0, Math.min(count - 1, Math.floor(((n - min[i]) * count) / size[i])))
  let cells = 0
  for (const f of faces) {
    const x0 = cell(f.minX, 0),
      y0 = cell(f.minY, 1),
      x1 = cell(f.maxX, 0),
      y1 = cell(f.maxY, 1)
    if ((cells += (x1 - x0 + 1) * (y1 - y0 + 1)) > 5000000) throw Error('Choose a simpler part for a sheet.')
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) tiles[x + y * count].push(f)
  }
  let stamp = 0,
    tests = 0
  const visible = new Set<string>(),
    dashed = new Set<string>()
  for (const [edgeKey, [A, B]] of sharp) {
    const a = A.p,
      b = B.p
    const x0 = Math.min(a[0], b[0]),
      y0 = Math.min(a[1], b[1]),
      x1 = Math.max(a[0], b[0]),
      y1 = Math.max(a[1], b[1])
    if (Math.max(x1 - x0, y1 - y0) < tol) continue
    const t0 = cell(x0, 0),
      t1 = cell(x1, 0),
      s0 = cell(y0, 1),
      s1 = cell(y1, 1),
      depth = Math.min(a[2], b[2])
    const spans: [number, number][] = []
    stamp++
    scan: for (let j = s0; j <= s1; j++)
      for (let i = t0; i <= t1; i++) {
        for (const f of tiles[j * count + i]) {
          if (++tests > 60000000) throw Error('This view is too complex. Choose a smaller part.')
          if (stamp === f.stamp) continue
          f.stamp = stamp
          if (f.high <= depth + tol || x0 > f.maxX || x1 < f.minX || y0 > f.maxY || y1 < f.minY) continue
          const hit = blocked(a, b, f, tol)
          if (hit) {
            spans.push(hit)
            if (hit[0] === 0 && hit[1] === 1) break scan
          }
        }
      }
    const at = (t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
    const add = (u: number, v: number, back: boolean) => {
      if (v - u < 1e-7 || (back && name === 'iso')) return
      const l = at(u),
        r = at(v)
      if (distance(l, r) < tol) return
      if (!back) byEdge.get(edgeKey)?.visible.push([l, r])
      const k = l.map((x) => x.toFixed(5)).join(','),
        m = r.map((x) => x.toFixed(5)).join(',')
      const id = k < m ? k + '|' + m : m + '|' + k
      const used = back ? dashed : visible
      if (used.has(id)) return
      used.add(id)
      ;(back ? hidden : lines).push([l, r])
    }
    let end = 0,
      start = 0
    for (const [u, v] of spans.sort((p, q) => p[0] - q[0])) {
      if (u > end + 1e-8) {
        add(start, end, true)
        add(end, u, false)
        start = u
      }
      end = Math.max(end, v)
    }
    add(start, end, true)
    add(end, 1, false)
  }
  return { name, ...cleanStrokes(lines, hidden), rings, min, max, center, size }
}
export function allViews(meshes: SolidMesh[]) {
  return (['top', 'front', 'right', 'iso'] as const).map((n) => orthographic(meshes, n))
}

// Seen edge-on, the segments of a circular rim overlap on a straight line.
// Merge those intervals so dashes stay evenly spaced and visible lines win.
export function cleanStrokes(lines: Stroke[], hidden: Stroke[]) {
  type Interval = [number, number]
  const rows = new Map<string, { x: number; y: number; d: number; front: Interval[]; back: Interval[] }>()
  function collect(s: Stroke[], back: boolean) {
    for (const [p, q] of s) {
      const len = distance(p, q)
      if (len < 1e-6) continue
      let x = (q[0] - p[0]) / len,
        y = (q[1] - p[1]) / len
      if (Math.abs(x) < 1e-7 ? y < 0 : x < 0) {
        x = -x
        y = -y
      }
      const d = x * p[1] - y * p[0]
      const key = [Math.round(x * 1e6), Math.round(y * 1e6), Math.round(d * 1e4)].join(',')
      const row = rows.get(key) || { x, y, d, front: [], back: [] }
      const a = p[0] * row.x + p[1] * row.y,
        b = q[0] * row.x + q[1] * row.y
      ;(back ? row.back : row.front).push([Math.min(a, b), Math.max(a, b)])
      rows.set(key, row)
    }
  }
  function merged(intervals: Interval[]) {
    const out: Interval[] = []
    for (const i of intervals.sort((a, b) => a[0] - b[0])) {
      const prev = out.at(-1)
      if (prev && prev[1] >= i[0] - 0.0001) prev[1] = Math.max(prev[1], i[1])
      else out.push(i)
    }
    return out
  }
  collect(lines, false)
  collect(hidden, true)
  const front: Stroke[] = [],
    back: Stroke[] = []
  for (const row of rows.values()) {
    const { x, y, d } = row
    const point = (u: number): Pt => [u * x - d * y, u * y + d * x]
    const shown = merged(row.front)
    for (const [a, b] of shown) front.push([point(a), point(b)])
    let index = 0
    for (const [a, b] of merged(row.back)) {
      let pos = a
      while (index < shown.length && shown[index][1] < a) index++
      for (let j = index; j < shown.length && shown[j][0] < b; j++) {
        const [s, t] = shown[j]
        if (s > pos + 0.0001) back.push([point(pos), point(s)])
        pos = Math.max(pos, t)
      }
      if (b > pos + 0.0001) back.push([point(pos), point(b)])
    }
  }
  return { lines: front, hidden: back }
}
