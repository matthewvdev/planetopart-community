/**
 * Constraints and driving dimensions for a 2D sketch.
 *
 *   solve(sketch)                    make every constraint true, moving as little as possible
 *   add(sketch, constraint)          add one, or explain why it cannot be
 *   edit(sketch, id, value)          type a new number into a dimension
 *   drag(sketch, point, to)          move a point as far as the constraints let it
 *   measure(sketch, constraint)      what a dimension reads right now
 *   status(sketch)                   what can still move, 0 = fully defined
 *   toCurves(sketch) / fromCurves(curves)
 *
 * A Sketch is plain data, safe to save as JSON. Functions never change the one
 * they are given; they return a new one. Curves refer to points by id, so two
 * lines that share a corner share the point and cannot come apart.
 * Millimetres and degrees.
 */
import { distance, line, arc, circle, angleOf, turn, sub, startOf, endOf, type Curve, type Pt } from './sketchTools.ts'
import { ellipseArcs, splineArcs, type Path } from './smooth.ts'
import { textCurves, type Text } from './lettering.ts'

export type SketchCurve =
  | { kind: 'line'; a: string; b: string }
  | { kind: 'circle'; c: string; r: number }
  /** Runs counterclockwise from a to b around c. */
  | { kind: 'arc'; c: string; a: string; b: string }
  /** a is a tip, at the end of one half axis. r is the length of the other one. With from and to, the part between them, counterclockwise. */
  | { kind: 'ellipse'; c: string; a: string; r: number; from?: string; to?: string }
  /**
   * Smooth through all its points, in this order. closed: from the last one on to the first. gaps: how far apart the
   * points are for the curve, as a share of the usual. It is there after a cut or a new point, so that the shape stays
   * what it was, and it still turns and stretches with its points.
   */
  | { kind: 'spline'; via: string[]; closed?: true; ends?: [SplineEnd | null, SplineEnd | null]; gaps?: number[] }
  /** Written words. at: the one point they hang on. Everything else about them is up to the text. */
  | { kind: 'text'; at: string; words: Text }
/**
 * How a spline starts or stops when nothing it is tied to decides that. turn: degrees from the straight line between its
 * first two points (at the end: its last two) to the curve. pull: how fast it goes there, as a share of the usual.
 */
export interface SplineEnd { turn: number; pull?: number }
/** Splines, ellipses and text: one thing each, but drawn with many curves. */
export const isSmooth = (c: SketchCurve) => c.kind === 'spline' || c.kind === 'ellipse' || c.kind === 'text'
/** The points a curve is made of. */
export const pointsOf = (c: SketchCurve): string[] =>
  c.kind === 'line' ? [c.a, c.b] : c.kind === 'circle' ? [c.c] : c.kind === 'arc' ? [c.a, c.b, c.c] : c.kind === 'ellipse' ? [c.c, c.a, ...endsOf(c)] : c.kind === 'text' ? [c.at] : c.via
/** Its two ends. Round shapes, closed splines and text have none. */
export const endsOf = (c: SketchCurve): string[] =>
  c.kind === 'circle' || c.kind === 'text' ? [] : c.kind === 'ellipse' ? c.from && c.to ? [c.from, c.to] : [] : c.kind === 'spline' ? c.closed ? [] : [c.via[0], c.via.at(-1)!] : [c.a, c.b]

/** Geometric rules. a and b are curve ids unless it says point. */
export type Rule =
  | { type: 'fixed'; point: string }
  | { type: 'coincident'; a: string; b: string }           // points
  | { type: 'horizontal' | 'vertical'; line: string }
  | { type: 'level' | 'upright'; a: string; b: string }    // two points side by side, or one above the other
  | { type: 'parallel' | 'perpendicular' | 'collinear'; a: string; b: string }
  | { type: 'equal'; a: string; b: string }                // two lines: length. Circles and arcs: radius
  | { type: 'tangent' | 'concentric'; a: string; b: string }
  | { type: 'midpoint'; point: string; line: string }
  | { type: 'on'; point: string; curve: string }
  | { type: 'symmetric'; a: string; b: string; line: string } // points
/** Driving dimensions. value is always positive; the side is kept as drawn. */
export type Dimension =
  | { type: 'length'; line: string; value: number }
  | { type: 'distance' | 'distanceX' | 'distanceY'; a: string; b: string; value: number } // points
  | { type: 'gap'; point: string; line: string; value: number }  // straight across to a line
  | { type: 'radius' | 'diameter'; curve: string; value: number }
  | { type: 'angle'; a: string; b: string; value: number }       // at the shared corner if there is one
export type Constraint = (Rule | Dimension) & {
  id: string
  /** Shown but not enforced, because the other dimensions already decide it. */
  reference?: boolean
}
export type NewConstraint = (Rule | Dimension) & { id?: string; reference?: boolean }

export interface Sketch {
  points: Record<string, Pt>
  curves: Record<string, SketchCurve>
  constraints: Constraint[]
}
export const emptySketch = (): Sketch => ({ points: {}, curves: {}, constraints: [] })
export const isDimension = (c: Rule | Dimension): c is Dimension => 'value' in c

export interface Result {
  ok: boolean
  /** The solved sketch, or the untouched input when ok is false. */
  sketch: Sketch
  /** When ok is false: the constraints that cannot all be true, the new one included. */
  conflicts: string[]
  /** One plain sentence for the user when something is worth saying. */
  message?: string
}
export interface SolveOptions {
  /** Points that stay exactly where they are if the rest can move instead, and as near as possible if not. */
  hold?: string[]
}

const RAD = Math.PI / 180
const SMALL = 1e-9

// ---------------------------------------------------------------- the equations

/** One equation: returns how far off it is, in mm, and reports its slope for every number it uses. */
type Equation = (q: Float64Array, slope: (index: number, d: number) => void) => number
interface System {
  q: Float64Array
  /** Which number each one shares its value with. Joined corners and level lines are one number, not an equation. */
  root: Int32Array
  fixed: Uint8Array
  cost: Float64Array
  rows: { f: Equation; from: string }[]
  /** Constraints already true through sharing: nothing left to solve, or two fixed numbers that disagree. */
  broken: string[]
}

function compile(s: Sketch, skip?: string, hold: string[] = [], pin = false, keep: string[] = []): System {
  const pointIds = Object.keys(s.points), at = new Map(pointIds.map((id, i) => [id, 2 * i]))
  const circles = Object.entries(s.curves).filter(([, c]) => 'r' in c)
  const size = new Map(circles.map(([id], i) => [id, 2 * pointIds.length + i]))
  const n = 2 * pointIds.length + circles.length
  const q = new Float64Array(n), root = Int32Array.from({ length: n }, (_, i) => i), fixed = new Uint8Array(n), cost = new Float64Array(n).fill(1), weight = new Float64Array(n).fill(1)
  pointIds.forEach((id, i) => { q[2 * i] = s.points[id][0]; q[2 * i + 1] = s.points[id][1] })
  circles.forEach(([id, c]) => { q[size.get(id)!] = (c as { r: number }).r })
  for (const id of hold) { const i = at.get(id); if (i !== undefined) { cost[i] = cost[i + 1] = HELD; weight[i] = weight[i + 1] = HELD } }

  const active = s.constraints.filter(c => c.id !== skip && !c.reference), broken: string[] = []
  const P = (id: string) => { const i = at.get(id); if (i === undefined) throw new Error(`Sketch has no point ${id}`); return i }
  const K = (id: string) => { const c = s.curves[id]; if (!c) throw new Error(`Sketch has no curve ${id}`); return c }
  const ends = (id: string) => { const c = K(id); if (c.kind !== 'line') throw new Error(`${id} is not a line`); return [P(c.a), P(c.b)] }
  const find = (i: number): number => { while (root[i] !== i) i = root[i] = root[root[i]]; return i }
  const share = (i: number, j: number, id: string) => {
    i = find(i); j = find(j)
    if (i === j) return
    if (fixed[i] && fixed[j]) { if (Math.abs(q[i] - q[j]) > 1e-7) broken.push(id); return }
    if (fixed[j]) [i, j] = [j, i]
    // Meet in the middle, or at whichever side is being held.
    if (!fixed[i]) q[i] = (q[i] * weight[i] + q[j] * weight[j]) / (weight[i] + weight[j])
    weight[i] += weight[j]; cost[i] = Math.max(cost[i], cost[j]); root[j] = i
  }
  const still = [...active.flatMap(c => c.type === 'fixed' ? [c.point] : []), ...pin ? hold.filter(id => at.has(id)) : []]
  for (const id of still) { fixed[find(P(id))] = 1; fixed[find(P(id) + 1)] = 1 }
  for (const c of active) {
    if (c.type === 'coincident') { share(P(c.a), P(c.b), c.id); share(P(c.a) + 1, P(c.b) + 1, c.id) }
    if (c.type === 'concentric') { const [a, b] = [center(c.a), center(c.b)]; share(a, b, c.id); share(a + 1, b + 1, c.id) }
    if (c.type === 'horizontal') { const [a, b] = ends(c.line); share(a + 1, b + 1, c.id) }
    if (c.type === 'vertical') { const [a, b] = ends(c.line); share(a, b, c.id) }
    if (c.type === 'level') share(P(c.a) + 1, P(c.b) + 1, c.id)
    if (c.type === 'upright') share(P(c.a), P(c.b), c.id)
  }
  for (let i = 0; i < n; i++) q[i] = q[find(i)]
  function center(id: string) { const c = K(id); if (!('c' in c)) throw new Error(`${id} has no center`); return P(c.c) }

  const rows: System['rows'] = []
  // ---- building blocks. Each works on positions in q and reports exact slopes.
  const apart = (a: number, b: number, k = 1): Equation => (v, d) => {
    let x = v[b] - v[a], y = v[b + 1] - v[a + 1], l = Math.hypot(x, y)
    if (l < SMALL) { x = 1; y = 0; l = 0 } else { x /= l; y /= l }
    d(a, -x * k); d(a + 1, -y * k); d(b, x * k); d(b + 1, y * k)
    return l * k
  }
  const radius = (id: string, k = 1): Equation => {
    const c = K(id)
    if (!('c' in c)) throw new Error(`${id} has no radius`)
    if (c.kind === 'arc') return apart(P(c.c), P(c.a), k)
    const i = size.get(id)!
    return (v, d) => { d(i, k); return v[i] * k }
  }
  /** Signed distance of point p from the line a to b, positive on its left. */
  const across = (p: number, a: number, b: number, k = 1): Equation => (v, d) => {
    const x = v[b] - v[a], y = v[b + 1] - v[a + 1], l = Math.hypot(x, y) || SMALL, nx = -y / l * k, ny = x / l * k
    const wx = v[p] - v[a], wy = v[p + 1] - v[a + 1], t = (wx * x + wy * y) / (l * l)
    d(p, nx); d(p + 1, ny); d(a, nx * (t - 1)); d(a + 1, ny * (t - 1)); d(b, -nx * t); d(b + 1, -ny * t)
    return wx * nx + wy * ny
  }
  /** How far p is outside an ellipse, in mm as long as it is near. */
  const outside = (p: number, id: string): Equation => {
    const e = K(id) as Extract<SketchCurve, { kind: 'ellipse' }>, c = P(e.c), a = P(e.a), i = size.get(id)!
    const read = (v: Float64Array) => {
      const dx = v[a] - v[c], dy = v[a + 1] - v[c + 1], wx = v[p] - v[c], wy = v[p + 1] - v[c + 1], r = Math.max(v[i], SMALL)
      const l = Math.max(dx * dx + dy * dy, SMALL), s = wx * dx + wy * dy, k = dx * wy - dy * wx, m = 1 / (l * r * r), n = 1 / (l * l)
      const q = Math.max(s * s * n + k * k * m, SMALL * SMALL)
      return { q, w: [2 * s * n * dx - 2 * k * m * dy, 2 * s * n * dy + 2 * k * m * dx],
        d: [2 * s * n * wx - 4 * s * s * n / l * dx + 2 * k * m * wy - 2 * k * k * m / l * dx, 2 * s * n * wy - 4 * s * s * n / l * dy - 2 * k * m * wx - 2 * k * k * m / l * dy],
        r: -2 * k * k * m / r }
    }
    const start = read(q), scale = 2 * Math.sqrt(start.q) / Math.max(Math.hypot(...start.w), SMALL)
    return (v, d) => {
      const { q, w, d: t, r } = read(v), f = scale / (2 * Math.sqrt(q))
      for (const j of [0, 1]) { d(p + j, f * w[j]); d(a + j, f * t[j]); d(c + j, -f * (w[j] + t[j])) }
      d(i, f * r)
      return scale * (Math.sqrt(q) - 1)
    }
  }
  /** How far b lies ahead of a, measured along the line c to e. */
  const beside = (a: number, b: number, c: number, e: number): Equation => (v, d) => {
    const x = v[e] - v[c], y = v[e + 1] - v[c + 1], l = Math.hypot(x, y) || SMALL, ux = x / l, uy = y / l
    const wx = v[b] - v[a], wy = v[b + 1] - v[a + 1], f = wx * ux + wy * uy, tx = (wx - f * ux) / l, ty = (wy - f * uy) / l
    d(b, ux); d(b + 1, uy); d(a, -ux); d(a + 1, -uy); d(e, tx); d(e + 1, ty); d(c, -tx); d(c + 1, -ty)
    return f
  }
  /** Angle from direction a to b to direction c to d, in radians times k, less an offset that is chosen once. */
  const bend = (a: number, b: number, c: number, e: number, k: number, target: (now: number) => number, fold = 1): Equation => {
    const read = (v: Float64Array) => {
      const ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], wx = v[e] - v[c], wy = v[e + 1] - v[c + 1]
      return { ux, uy, wx, wy, angle: Math.atan2(ux * wy - uy * wx, ux * wx + uy * wy) }
    }
    const goal = target(read(q).angle)
    return (v, d) => {
      const { ux, uy, wx, wy, angle } = read(v), uu = Math.max(ux * ux + uy * uy, SMALL), ww = Math.max(wx * wx + wy * wy, SMALL)
      d(a, -uy / uu * k); d(a + 1, ux / uu * k); d(b, uy / uu * k); d(b + 1, -ux / uu * k)
      d(c, wy / ww * k); d(c + 1, -wx / ww * k); d(e, -wy / ww * k); d(e + 1, wx / ww * k)
      const off = angle - goal, whole = Math.PI * 2 / fold
      return (off - whole * Math.round(off / whole)) * k
    }
  }
  const sum = (...parts: Equation[]): Equation => (v, d) => parts.reduce((t, f) => t + f(v, d), 0)
  const minus = (f: Equation, value: number): Equation => (v, d) => f(v, d) - value
  const now = (f: Equation) => f(q, () => {})
  const span = (a: number, b: number) => Math.max(Math.hypot(q[b] - q[a], q[b + 1] - q[a + 1]), 1e-3)
  const push = (from: string, ...fs: Equation[]) => { for (const f of fs) rows.push({ f, from }) }
  const same = (a: number, b: number) => find(a) === find(b) && find(a + 1) === find(b + 1)

  for (const [id, c] of Object.entries(s.curves)) if (c.kind === 'ellipse') for (const p of endsOf(c)) push('ellipse ' + id, outside(P(p), id))
  for (const [id, c] of Object.entries(s.curves))
    if (c.kind === 'arc') push('arc ' + id, sum(apart(P(c.c), P(c.a)), apart(P(c.c), P(c.b), -1)))

  for (const id of keep) {
    const f = K(id).kind === 'line' ? apart(...ends(id) as [number, number]) : radius(id)
    push('keep ' + id, minus(f, now(f)))
  }

  for (const c of active) {
    switch (c.type) {
      case 'parallel': case 'perpendicular': {
        const [a, b] = ends(c.a), [d, e] = ends(c.b), k = Math.min(span(a, b), span(d, e))
        push(c.id, bend(a, b, d, e, k, () => c.type === 'parallel' ? 0 : Math.PI / 2, 2))
        break
      }
      case 'collinear': { const [a, b] = ends(c.a), [d, e] = ends(c.b); push(c.id, across(d, a, b), across(e, a, b)); break }
      case 'equal': {
        const lines = [c.a, c.b].map(i => K(i).kind === 'line')
        if (lines[0] !== lines[1]) throw new Error('Equal needs two lines, or two circles or arcs.')
        push(c.id, lines[0] ? sum(apart(...ends(c.a) as [number, number]), apart(...ends(c.b) as [number, number], -1)) : sum(radius(c.a), radius(c.b, -1)))
        break
      }
      // A spline takes its direction from the curve it is tied to when it is drawn. Nothing has to move for that.
      case 'tangent': if (!isSmooth(K(c.a)) && !isSmooth(K(c.b))) push(c.id, touch(c.a, c.b)); break
      case 'midpoint': {
        const p = P(c.point), [a, b] = ends(c.line)
        push(c.id, ...[0, 1].map((i): Equation => (v, d) => { d(p + i, 1); d(a + i, -.5); d(b + i, -.5); return v[p + i] - (v[a + i] + v[b + i]) / 2 }))
        break
      }
      case 'on': {
        const p = P(c.point), k = K(c.curve)
        if (k.kind === 'spline') throw new Error('A point can be part of a spline, but not rest on one yet.')
        if (k.kind === 'text') throw new Error('A point cannot rest on a letter. Use the point the text hangs on.')
        push(c.id, k.kind === 'ellipse' ? outside(p, c.curve) : k.kind === 'line' ? across(p, P(k.a), P(k.b)) : sum(apart(P(k.c), p), radius(c.curve, -1)))
        break
      }
      case 'symmetric': {
        const a = P(c.a), b = P(c.b), [d, e] = ends(c.line)
        push(c.id, sum(across(a, d, e), across(b, d, e)), beside(a, b, d, e))
        break
      }
      case 'length': push(c.id, minus(apart(...ends(c.line) as [number, number]), c.value)); break
      case 'distance': push(c.id, minus(apart(P(c.a), P(c.b)), c.value)); break
      case 'distanceX': case 'distanceY': {
        const i = c.type === 'distanceY' ? 1 : 0, a = P(c.a) + i, b = P(c.b) + i, k = q[b] < q[a] ? -1 : 1
        push(c.id, (v, d) => { d(a, -k); d(b, k); return (v[b] - v[a]) * k - c.value })
        break
      }
      case 'gap': {
        const p = P(c.point), [a, b] = ends(c.line), k = now(across(p, a, b)) < 0 ? -1 : 1
        push(c.id, minus(across(p, a, b, k), c.value))
        break
      }
      case 'radius': push(c.id, minus(radius(c.curve), c.value)); break
      case 'diameter': push(c.id, minus(radius(c.curve, 2), c.value)); break
      case 'angle': {
        const [a, b, d, e] = corner(s, c.a, c.b).map(P)
        push(c.id, bend(a, b, d, e, Math.min(span(a, b), span(d, e)), angle => (angle < 0 ? -1 : 1) * c.value * RAD))
      }
    }
  }
  /** Touching without crossing. Where the curves already share an end, that end is where they touch. */
  function touch(x: string, y: string): Equation {
    if (K(x).kind !== 'line' && K(y).kind === 'line') [x, y] = [y, x]
    const a = K(x), b = K(y)
    if (b.kind === 'line') throw new Error('Two lines cannot be tangent.')
    if (a.kind === 'text' || b.kind === 'text') throw new Error('Text cannot be tangent to anything.')
    if (a.kind === 'spline' || b.kind === 'spline' || a.kind === 'ellipse' || b.kind === 'ellipse') return () => 0
    const c = P(b.c), tips = (k: SketchCurve) => endsOf(k).map(P)
    const p = tips(a).find(i => tips(b).some(j => same(i, j)))
    if (a.kind === 'line') {
      const [d, e] = ends(x)
      if (p !== undefined) return bend(d, e, c, p, Math.min(span(d, e), span(c, p)), () => Math.PI / 2, 2)
      const k = now(across(c, d, e)) < 0 ? -1 : 1
      return sum(across(c, d, e, k), radius(y, -1))
    }
    const o = P(a.c)
    if (p !== undefined) return bend(o, p, c, p, Math.min(span(o, p), span(c, p)), () => 0, 2)
    const gap = now(apart(o, c)), [r, t] = [now(radius(x)), now(radius(y))]
    if (Math.abs(gap - r - t) <= Math.abs(gap - Math.abs(r - t))) return sum(apart(o, c), radius(x, -1), radius(y, -1))
    const k = r < t ? 1 : -1
    return sum(apart(o, c), radius(x, k), radius(y, -k))
  }
  for (let i = 0; i < n; i++) find(i)
  for (let i = 0; i < n; i++) root[i] = find(i)
  return { q, root, fixed, cost, rows, broken }
}
/** How much more it costs to move a held point than a free one. */
const HELD = 400

/** The four points of an angle, both directions leaving the shared corner if there is one. */
function corner(s: Sketch, a: string, b: string): [string, string, string, string] {
  const u = s.curves[a], v = s.curves[b]
  if (u?.kind !== 'line' || v?.kind !== 'line') throw new Error('An angle needs two lines.')
  const joined = (p: string, q: string) => p === q || distance(s.points[p], s.points[q]) < 1e-6
  if (joined(u.a, v.a)) return [u.a, u.b, v.a, v.b]
  if (joined(u.b, v.a)) return [u.b, u.a, v.a, v.b]
  if (joined(u.a, v.b)) return [u.a, u.b, v.b, v.a]
  if (joined(u.b, v.b)) return [u.b, u.a, v.b, v.a]
  return [u.a, u.b, v.a, v.b]
}

// ---------------------------------------------------------------- the solver

type Entry = [index: number, d: number]
function slopes(sys: System, rows: System['rows'], q: Float64Array) {
  return rows.map(({ f }) => {
    const m = new Map<number, number>()
    const off = f(q, (i, d) => { i = sys.root[i]; if (!sys.fixed[i]) m.set(i, (m.get(i) ?? 0) + d) })
    return { off, row: [...m] as Entry[] }
  })
}
/** Equations that share no moving number are solved apart, which keeps every step small. */
function groups(sys: System): System['rows'][] {
  const parent = new Map<number, number>(), find = (i: number): number => {
    while (parent.get(i) !== i) { parent.set(i, parent.get(parent.get(i)!)!); i = parent.get(i)! }
    return i
  }
  const rows = slopes(sys, sys.rows, sys.q)
  rows.forEach(({ row }) => row.forEach(([i]) => { if (!parent.has(i)) parent.set(i, i); parent.set(find(i), find(row[0][0])) }))
  const out = new Map<number, System['rows']>()
  rows.forEach(({ row }, k) => {
    const key = row.length ? find(row[0][0]) : -1
    out.set(key, [...out.get(key) ?? [], sys.rows[k]])
  })
  return [...out.values()]
}
/**
 * Damped Newton steps. Each one is the smallest move that satisfies the
 * equations to first order, so nothing drifts that does not have to.
 */
function relax(sys: System, rows: System['rows'], limit = 60): boolean {
  const { q, root, cost } = sys
  const spread = (v: Float64Array) => { for (let i = 0; i < v.length; i++) v[i] = v[root[i]] }
  const worst = (s: ReturnType<typeof slopes>) => s.reduce((m, r) => Math.max(m, Math.abs(r.off)), 0)
  const energy = (s: ReturnType<typeof slopes>) => s.reduce((m, r) => m + r.off * r.off, 0)
  spread(q)
  let state = slopes(sys, rows, q), damping = 1e-9
  for (let step = 0; step < limit; step++) {
    if (worst(state) < 1e-11) break
    const m = rows.length, A = Array.from({ length: m }, () => new Float64Array(m)), users = new Map<number, Entry[]>()
    state.forEach(({ row }, k) => row.forEach(([i, d]) => { const u = users.get(i); if (u) u.push([k, d]); else users.set(i, [[k, d]]) }))
    for (const [i, u] of users) for (const [k, d] of u) for (const [l, e] of u) if (l <= k) A[k][l] += d * e / cost[i]
    const scale = A.reduce((t, r, k) => Math.max(t, r[k]), SMALL)
    let better = false
    for (let tries = 0; tries < 9 && !better; tries++) {
      const y = cholesky(A, state.map(r => r.off), damping * scale)
      if (y) {
        const next = Float64Array.from(q)
        for (const [i, u] of users) next[i] -= u.reduce((t, [k, d]) => t + d * y[k], 0) / cost[i]
        spread(next)
        const after = slopes(sys, rows, next)
        if (energy(after) < energy(state) * (1 - 1e-12)) {
          q.set(next); state = after; better = true
          damping = Math.max(damping / 20, 1e-12)
          break
        }
      }
      damping = Math.max(damping * 30, 1e-9)
    }
    if (!better) break
  }
  return worst(state) < 1e-7
}
function cholesky(A: Float64Array[], b: number[], damping: number): Float64Array | undefined {
  const n = b.length, L = A.map(r => r.slice()), y = Float64Array.from(b)
  for (let i = 0; i < n; i++) {
    L[i][i] += damping
    for (let j = 0; j <= i; j++) {
      let t = L[i][j]
      for (let k = 0; k < j; k++) t -= L[i][k] * L[j][k]
      if (i === j) { if (t <= 0) return; L[i][i] = Math.sqrt(t) } else L[i][j] = t / L[j][j]
    }
  }
  for (let i = 0; i < n; i++) { for (let k = 0; k < i; k++) y[i] -= L[i][k] * y[k]; y[i] /= L[i][i] }
  for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < n; k++) y[i] -= L[k][i] * y[k]; y[i] /= L[i][i] }
  return y
}

function run(s: Sketch, { hold = [] }: SolveOptions = {}, skip?: string, quick = false): Sketch | undefined {
  // First with the held points nailed down. If that leaves no answer they may give way.
  return (hold.length ? attempt(s, hold, true, skip, true) : undefined) ?? attempt(s, hold, false, skip, quick)
}
function attempt(s: Sketch, hold: string[], pin: boolean, skip?: string, quick = false, keep: string[] = []): Sketch | undefined {
  const sys = compile(s, skip, hold, pin, keep)
  if (sys.broken.length) return
  const start = Float64Array.from(sys.q)
  for (const rows of groups(sys)) {
    if (relax(sys, rows)) continue
    if (quick) return
    // Stuck on a flat spot, such as three points in line. A small nudge gets it off. Only the
    // numbers these equations use: the rest is solved already or was never asked to move.
    const own = [...new Set(slopes(sys, rows, start).flatMap(({ row }) => row.map(([i]) => i)))]
    const reach = Math.max(1, ...own.map(i => Math.abs(start[i]))) * .02
    let done = false
    for (let k = 1; k <= 4 && !done; k++) {
      for (const i of own) sys.q[i] = start[i] + reach * k * Math.sin(i * 12.9898 + k * 78.233)
      done = relax(sys, rows)
    }
    if (!done) return
  }
  const next = write(s, sys)
  // Shrinking a short side to nothing satisfies almost anything and costs little, but it is no
  // answer. Ask again with the vanished sides held to their length.
  const size = (k: Sketch, c: SketchCurve) => c.kind === 'text' ? c.words.size : c.kind === 'circle' ? c.r : c.kind === 'line' ? distance(k.points[c.a], k.points[c.b])
    : c.kind === 'spline' ? Math.max(...c.via.map((p, i) => distance(k.points[p], k.points[c.via[i ? i - 1 : 1]]))) : distance(k.points[c.a], k.points[c.c])
  const gone = Object.keys(next.curves).filter(id => size(next, next.curves[id]) < 1e-6 && size(s, s.curves[id]) > 1e-6)
  if (!gone.length) return next
  return keep.length < 12 && !gone.some(id => keep.includes(id)) ? attempt(s, hold, pin, skip, quick, [...keep, ...gone]) : undefined
}
function write(s: Sketch, { q }: System): Sketch {
  const points: Sketch['points'] = {}, curves = { ...s.curves }
  let i = 0
  for (const id of Object.keys(s.points)) { points[id] = [q[i], q[i + 1]]; i += 2 }
  for (const [id, c] of Object.entries(s.curves)) if ('r' in c) curves[id] = { ...c, r: q[i++] }
  return { ...s, points, curves }
}

// ---------------------------------------------------------------- what the editor calls

/** Make every constraint true, moving as little as possible. */
export function solve(sketch: Sketch, options: SolveOptions = {}): Result {
  const solved = run(sketch, options)
  if (solved) return { ok: true, sketch: solved, conflicts: [] }
  const conflicts = blame(sketch)
  return { ok: false, sketch, conflicts, message: clash(sketch, conflicts) }
}
/** The constraints that take part in a conflict: leaving any one of them out makes the rest work. */
function blame(s: Sketch): string[] {
  const active = s.constraints.filter(c => !c.reference)
  let alone = active.filter(c => run(s, {}, c.id, true)).map(c => c.id)
  if (!alone.length && active.length < 40) alone = active.filter(c => run(s, {}, c.id)).map(c => c.id)
  if (alone.length || active.length > 80) return alone
  // Two separate conflicts at once. Add them back one by one and name the ones that fail.
  let kept: Sketch = { ...s, constraints: [] }
  const failed: string[] = []
  for (const c of active) {
    const next = { ...kept, constraints: [...kept.constraints, c] }
    if (run(next)) kept = next
    else failed.push(c.id)
  }
  return failed
}
const NAME: Record<string, string> = {
  fixed: 'a fixed point', coincident: 'a shared point', horizontal: 'a level line', vertical: 'an upright line', level: 'two level points',
  upright: 'two points in line', parallel: 'parallel lines', perpendicular: 'a square corner', collinear: 'lines in line', equal: 'an equal size',
  tangent: 'a smooth join', concentric: 'a shared center', midpoint: 'a midpoint', on: 'a point on a curve', symmetric: 'a mirror line'
}
/** Short text for one constraint, such as "length 20 mm" or "a square corner". */
export function describe(c: Rule | Dimension): string {
  if (!isDimension(c)) return NAME[c.type]
  const name = { length: 'length', distance: 'distance', distanceX: 'width', distanceY: 'height', gap: 'distance', radius: 'radius', diameter: 'diameter', angle: 'angle' }[c.type]
  return `${name} ${+c.value.toFixed(3)}${c.type === 'angle' ? '°' : ' mm'}`
}
function clash(s: Sketch, ids: string[], except?: string) {
  const others = ids.filter(id => id !== except).map(id => s.constraints.find(c => c.id === id)!)
  // A number is what people can go and change, so name numbers first and rules only without any.
  const numbers = others.filter(isDimension), names = [...new Set((numbers.length ? numbers : others).map(describe))]
  if (!names.length) return 'That does not fit this shape.'
  const list = names.slice(0, 3).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '')
  return except ? `That does not fit with ${list}.` : `These cannot all be true: ${list}.`
}

/**
 * Add a constraint and solve. ok is false when it contradicts the others; the
 * sketch is then unchanged. A dimension that the others already decide is kept
 * as a reference: it shows the number but cannot be typed into.
 */
export function add(sketch: Sketch, constraint: NewConstraint, options: SolveOptions = {}): Result {
  const { constraints } = sketch
  let id = constraint.id
  for (let i = constraints.length + 1; !id || constraints.some(c => c.id === id); i++) id = 'k' + i
  const c = { ...constraint, id } as Constraint
  if (isDimension(c) && !(c.value > 0 || c.value === 0 && c.type !== 'length' && c.type !== 'radius' && c.type !== 'diameter' && c.type !== 'angle') || isDimension(c) && !Number.isFinite(c.value))
    return { ok: false, sketch, conflicts: [], message: 'Type a number above zero.' }
  const next = { ...sketch, constraints: [...constraints, c] }
  let known: boolean
  try { known = decided(sketch, c) } catch (error) { return { ok: false, sketch, conflicts: [], message: (error as Error).message } }
  if (known && isDimension(c)) {
    const reads = measure(sketch, c)
    const fits = Math.abs(reads - c.value) < 1e-5
    if (fits) return { ok: true, sketch: { ...next, constraints: [...constraints, { ...c, value: reads, reference: true }] }, conflicts: [], message: 'Other dimensions already set this, so it is shown for reference.' }
  }
  const solved = run(next, { hold: options.hold ?? anchor(next, c) })
  if (solved) return { ok: true, sketch: refresh(solved), conflicts: [], message: known ? 'That was already true.' : undefined }
  const conflicts = blame(next)
  return { ok: false, sketch, conflicts, message: clash(next, conflicts, id) }
}
/** Type a new value into a dimension. The end that was drawn first stays put and the rest moves, unless that is impossible. */
export function edit(sketch: Sketch, id: string, value: number, options: SolveOptions = {}): Result {
  const c = sketch.constraints.find(k => k.id === id)
  if (!c || !isDimension(c)) return { ok: false, sketch, conflicts: [], message: 'That is not a dimension.' }
  if (c.reference) return { ok: false, sketch, conflicts: [], message: 'Other dimensions decide this one. Change those instead.' }
  if (!(value > 0) || !Number.isFinite(value)) return { ok: false, sketch, conflicts: [], message: 'Type a number above zero.' }
  const put = (s: Sketch, v: number): Sketch => ({ ...s, constraints: s.constraints.map(k => k.id === id ? { ...k, value: v } as Constraint : k) })
  const hold = options.hold ?? anchor(sketch, c), from = measure(sketch, c)
  // A big jump could flip the shape over. Walk there in stages, each close to the last.
  const ratio = Math.abs(Math.log(value / Math.max(from, 1e-3))), stages = Math.min(12, Math.ceil(ratio / .25) || 1)
  let current: Sketch | undefined = sketch
  for (let i = 1; i <= stages && current; i++) current = run(put(current, i === stages ? value : from + (value - from) * i / stages), { hold })
  current ??= run(put(sketch, value), { hold })
  if (current) return { ok: true, sketch: refresh(current), conflicts: [] }
  const next = put(sketch, value), conflicts = blame(next)
  return { ok: false, sketch, conflicts, message: clash(next, conflicts, id) }
}
/** Take a constraint away. Dimensions that were only for reference can become real again. */
export function remove(sketch: Sketch, id: string): Sketch {
  return refresh({ ...sketch, constraints: sketch.constraints.filter(c => c.id !== id) })
}
const refresh = (s: Sketch): Sketch => s.constraints.some(c => c.reference)
  ? { ...s, constraints: s.constraints.map(c => c.reference && isDimension(c) ? { ...c, value: measure(s, c) } : c) } : s

/** Which end of a dimension should stay: the one already tied down, else the one that was drawn first. */
function anchor(s: Sketch, c: Rule | Dimension): string[] {
  if (!isDimension(c)) return []
  if ('curve' in c) return [(s.curves[c.curve] as { c: string }).c].filter(Boolean)
  if (c.type === 'gap') return Object.values(ends(s, c.line))
  if (c.type === 'angle') return [corner(s, c.a, c.b)[0], corner(s, c.a, c.b)[1]]
  const pair = c.type === 'length' ? ends(s, c.line) : [c.a, c.b], order = Object.keys(s.points)
  const pinned = (p: string) => s.constraints.some(k => k.type === 'fixed' && k.point === p) ? 0 : 1
  return [pair.sort((a, b) => pinned(a) - pinned(b) || order.indexOf(a) - order.indexOf(b))[0]]
}
const ends = (s: Sketch, id: string): [string, string] => { const c = s.curves[id] as { a: string; b: string }; return [c.a, c.b] }

/** Move a point towards a place. It gets as close as the constraints allow and everything else follows. */
export function drag(sketch: Sketch, point: string, to: Pt): Sketch {
  if (!sketch.points[point]) return sketch
  // Follow the hand in short stretches, so a linkage swings round instead of jumping to its mirror image.
  const from = sketch.points[point], used = Object.values(sketch.curves).filter(c => c.kind !== 'circle' && pointsOf(c).includes(point))
  const reach = Math.min(Infinity, ...used.map(c => {
    if (c.kind === 'line' || c.kind === 'arc') return distance(sketch.points[c.a], sketch.points[c.kind === 'arc' && c.c !== point ? c.c : c.b])
    return Math.min(...pointsOf(c).filter(k => k !== point).map(k => distance(from, sketch.points[k])))
  }))
  const steps = Math.min(16, Math.max(1, Math.ceil(distance(from, to) / Math.max(reach * .3, 1e-3))))
  let s = sketch
  for (let i = 1; i <= steps; i++) {
    const at: Pt = [from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps]
    const next = run({ ...s, points: { ...s.points, [point]: at } }, { hold: [point] })
    if (!next) break
    s = next
  }
  return refresh(s)
}
/** Drag the edge of a circle, or the bow of an arc, to a new radius. */
export function resize(sketch: Sketch, curve: string, r: number): Sketch {
  const c = sketch.curves[curve]
  if (!c || c.kind === 'line' || c.kind === 'spline' || c.kind === 'text' || !(r > 0)) return sketch
  if (c.kind === 'arc') {
    const o = sketch.points[c.c], k = r / Math.max(distance(o, sketch.points[c.a]), SMALL), out = (p: Pt): Pt => [o[0] + (p[0] - o[0]) * k, o[1] + (p[1] - o[1]) * k]
    return run({ ...sketch, points: { ...sketch.points, [c.a]: out(sketch.points[c.a]), [c.b]: out(sketch.points[c.b]) } }, { hold: [c.a, c.b] }) ?? sketch
  }
  return run({ ...sketch, curves: { ...sketch.curves, [curve]: { ...c, r } } }) ?? sketch
}

/** What a dimension reads on the sketch as it is now. */
export function measure(s: Sketch, c: Dimension): number {
  const p = (id: string) => s.points[id]
  switch (c.type) {
    case 'length': { const [a, b] = ends(s, c.line); return distance(p(a), p(b)) }
    case 'distance': return distance(p(c.a), p(c.b))
    case 'distanceX': return Math.abs(p(c.b)[0] - p(c.a)[0])
    case 'distanceY': return Math.abs(p(c.b)[1] - p(c.a)[1])
    case 'gap': {
      const [a, b] = ends(s, c.line).map(p), u = sub(b, a), w = sub(p(c.point), a)
      return Math.abs(u[0] * w[1] - u[1] * w[0]) / (Math.hypot(...u) || SMALL)
    }
    case 'radius': case 'diameter': {
      const k = s.curves[c.curve]
      if (!k || !('c' in k)) return NaN
      return ('r' in k ? k.r : distance(p(k.c), p(k.a))) * (c.type === 'diameter' ? 2 : 1)
    }
    case 'angle': {
      const [a, b, d, e] = corner(s, c.a, c.b).map(p), u = sub(b, a), v = sub(e, d)
      return Math.abs(Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1])) / RAD
    }
  }
}

export interface Status {
  /** Independent ways the sketch can still move. 0 means fully defined. */
  freedom: number
  /** Points, and circles whose size is open, that can still move. Draw them in another colour. */
  free: string[]
}
/** What is not decided yet. Call it after an edit, not on every move of a drag. */
export function status(sketch: Sketch): Status {
  const sys = compile(sketch), { root, fixed } = sys
  const columns = [...new Set(root)].filter(i => !fixed[i]), place = new Map(columns.map((c, i) => [c, i]))
  const M = slopes(sys, sys.rows, sys.q).map(({ row }) => {
    const r = new Float64Array(columns.length), n = Math.hypot(...row.map(e => e[1])) || 1
    for (const [i, d] of row) r[place.get(i)!] = d / n
    return r
  })
  // Reduce to steps. A number is settled when its row depends on no open one.
  const pivots: number[] = []
  let rank = 0
  for (; rank < M.length; rank++) {
    let best = 1e-7, at = [-1, -1]
    for (let r = rank; r < M.length; r++) for (let c = 0; c < columns.length; c++) if (Math.abs(M[r][c]) > best) { best = Math.abs(M[r][c]); at = [r, c] }
    if (at[0] < 0) break
    ;[M[rank], M[at[0]]] = [M[at[0]], M[rank]]
    const c = at[1], k = M[rank][c]
    for (let j = 0; j < columns.length; j++) M[rank][j] /= k
    for (let r = 0; r < M.length; r++) if (r !== rank && Math.abs(M[r][c]) > 1e-14) { const f = M[r][c]; for (let j = 0; j < columns.length; j++) M[r][j] -= f * M[rank][j] }
    pivots.push(c)
  }
  const open = columns.map((_, c) => !pivots.includes(c)), loose = new Set<number>()
  columns.forEach((v, c) => { if (open[c]) loose.add(v) })
  pivots.forEach((c, r) => { if (M[r].some((d, j) => open[j] && Math.abs(d) > 1e-6)) loose.add(columns[c]) })
  const free = Object.keys(sketch.points).filter((_, i) => loose.has(root[2 * i]) || loose.has(root[2 * i + 1]))
  let i = 2 * Object.keys(sketch.points).length
  for (const [id, c] of Object.entries(sketch.curves)) if ('r' in c && loose.has(root[i++])) free.push(id)
  return { freedom: columns.length - rank, free }
}
/** Whether the other constraints already force this one: it stays true, or fixed, however the sketch is shaken. */
function decided(s: Sketch, c: Constraint): boolean {
  const off = (k: Sketch) => {
    const sys = compile({ ...k, constraints: [c] })
    // Shared numbers show up as a difference between before and after sharing.
    const moved = Object.keys(k.points).reduce((m, id, i) => Math.max(m, Math.hypot(sys.q[2 * i] - k.points[id][0], sys.q[2 * i + 1] - k.points[id][1])), 0)
    return [moved, ...sys.rows.filter(r => r.from === c.id).map(r => r.f(sys.q, () => {}))]
  }
  const base = run(s)
  if (!base) return false
  const first = off(base), reach = Math.max(1, ...Object.values(base.points).flat().map(Math.abs))
  for (let k = 1; k <= 3; k++) {
    const points = Object.fromEntries(Object.entries(base.points).map(([id, p], i): [string, Pt] => [id, [p[0] + reach * .03 * Math.sin(i * 7.13 + k * 2.7), p[1] + reach * .03 * Math.cos(i * 5.77 + k * 4.1)]]))
    const curves = Object.fromEntries(Object.entries(base.curves).map(([id, v], i) => [id, 'r' in v ? { ...v, r: v.r * (1 + .05 * Math.sin(i * 3.3 + k)) } : v]))
    const shaken = run({ ...base, points, curves })
    if (!shaken || off(shaken).some((d, i) => Math.abs(d - first[i]) > 1e-5)) return false
  }
  return isDimension(c) || first.every(d => Math.abs(d) < 1e-5)
}

// ---------------------------------------------------------------- to and from plain curves

/** Which way a curve sets off from one of its ends. */
export function leaving(s: Sketch, c: SketchCurve, p: string): Pt {
  if (c.kind === 'line') return sub(s.points[c.a === p ? c.b : c.a], s.points[p])
  if (c.kind === 'text') return [1, 0]
  // A spline: towards its next point. That is the only thing two splines can ask of each other.
  if (c.kind === 'spline') return sub(s.points[c.via.at(c.via[0] === p ? 1 : -2)!], s.points[p])
  if (c.kind === 'ellipse') {
    const o = s.points[c.c], u = sub(s.points[c.a], o), w = sub(s.points[p], o), l = u[0] ** 2 + u[1] ** 2, x = (w[0] * u[0] + w[1] * u[1]) / l, y = (u[0] * w[1] - u[1] * w[0]) / l
    // Across the direction to the center as the ellipse sees it: x and y change places, each by its own axis.
    const k = c.r / Math.sqrt(l), v: Pt = [-u[0] * y / k - u[1] * x * k, -u[1] * y / k + u[0] * x * k]
    return c.to === p ? [-v[0], -v[1]] : v
  }
  const [x, y] = sub(s.points[p], s.points[c.c])
  return c.kind === 'arc' && c.b === p ? [y, -x] : [-y, x]
}
const turned = ([x, y]: Pt, deg: number): Pt => { const c = Math.cos(deg * RAD), k = Math.sin(deg * RAD); return [x * c - y * k, x * k + y * c] }
/** A spline of the sketch with everything that decides its shape. */
export function pathOf(s: Sketch, id: string): Path {
  const c = s.curves[id] as Extract<SketchCurve, { kind: 'spline' }>, points = c.via.map(k => s.points[k])
  const path: Path = { points }
  // How far apart two points are for the curve: the square root of their distance, unless something else is said.
  if (c.gaps) path.long = c.gaps.map((g, i) => g * Math.sqrt(distance(points[i], points[(i + 1) % points.length])))
  if (c.closed) return { ...path, closed: true }
  const way = (i: 0 | 1): Pt | undefined => {
    const p = c.via.at(-i)!, chord = i ? sub(points.at(-1)!, points.at(-2)!) : sub(points[1], points[0])
    // Tied to a curve that ends here: go on the way it comes in.
    for (const r of s.constraints) if (r.type === 'tangent' && !r.reference && (r.a === id || r.b === id)) {
      const o = s.curves[r.a === id ? r.b : r.a]
      if (!o || !endsOf(o).includes(p)) continue
      const [x, y] = leaving(s, o, p), back: Pt = [-x, -y]
      if (o.kind !== 'spline') return i ? [x, y] : back
      // Two splines meet halfway between where each of them would go.
      const u = i ? chord : back, v = i ? [x, y] as Pt : chord, n = Math.hypot(...u) || 1, m = Math.hypot(...v) || 1
      return [u[0] / n + v[0] / m, u[1] / n + v[1] / m]
    }
    return c.ends?.[i] ? turned(chord, c.ends[i].turn) : undefined
  }
  const [a, b] = c.ends ?? []
  if (a?.pull || b?.pull) path.pull = [a?.pull ?? 1, b?.pull ?? 1]
  return { ...path, start: way(0), end: way(1) }
}
// While a point is dragged only one spline changes. The others need not be worked out again.
const chains = new Map<string, Curve[]>()
function chain(id: string, about: unknown, make: () => Curve[]): Curve[] {
  const key = id + JSON.stringify(about), known = chains.get(key)
  if (known) return known
  if (chains.size > 400) chains.clear()
  const made = make()
  chains.set(key, made)
  return made
}
/**
 * The sketch as curves with ids, for drawing, snapping and findRegions(). Splines and ellipses become chains of arcs, see
 * smooth.ts, and text the curves of its letters, see lettering.ts.
 */
export function toCurves(s: Sketch): Curve[] {
  return Object.entries(s.curves).flatMap(([id, c]) => {
    if (c.kind === 'line') return line(s.points[c.a], s.points[c.b], id)
    if (c.kind === 'text') return textCurves(id, c.words, s.points[c.at])
    if (c.kind === 'spline') { const path = pathOf(s, id); return chain(id, path, () => splineArcs(path, id)) }
    if (c.kind === 'ellipse') {
      const [o, tip, ...ends] = pointsOf(c).map(k => s.points[k])
      return chain(id, [o, tip, c.r, ends], () => ellipseArcs(o, tip, c.r, id, ends[1] && [ends[0], ends[1]]))
    }
    const o = s.points[c.c]
    if (c.kind === 'circle') return circle(o, c.r, id)
    const a = sub(s.points[c.a], o), start = angleOf(a)
    return arc(o, Math.hypot(...a), start, turn(angleOf(sub(s.points[c.b], o)) - start) || 360, id)
  })
}
/**
 * Drawn curves as a sketch. Ends that touch become one shared point. With
 * rules, what was drawn exactly level, upright, square or smooth stays so.
 */
export function fromCurves(curves: Curve[], { rules = true, tolerance = 1e-6 }: { rules?: boolean; tolerance?: number } = {}): Sketch {
  const s = emptySketch(), used = new Set<string>()
  const point = (p: Pt) => {
    for (const [id, q] of Object.entries(s.points)) if (distance(p, q) <= tolerance) return id
    const id = 'p' + (Object.keys(s.points).length + 1)
    s.points[id] = [p[0], p[1]]
    return id
  }
  const name = (c: Curve) => {
    let id = c.id && !used.has(c.id) ? c.id : ''
    for (let i = used.size + 1; !id || used.has(id); i++) id = c.kind[0] + i
    used.add(id)
    return id
  }
  for (const c of curves) {
    if (c.kind === 'line') { const a = point(c.a), b = point(c.b); if (a !== b) s.curves[name(c)] = { kind: 'line', a, b } }
    else if (c.kind === 'circle') s.curves[name(c)] = { kind: 'circle', c: point(c.c), r: c.r }
    else {
      const [a, b] = c.sweep < 0 ? [endOf(c), startOf(c)] : [startOf(c), endOf(c)]
      s.curves[name(c)] = { kind: 'arc', c: point(c.c), a: point(a), b: point(b) }
    }
  }
  return rules ? infer(s) : s
}
/** Write down what is already exactly true at the joints, so later edits keep it. */
export function infer(sketch: Sketch): Sketch {
  let s: Sketch = { ...sketch, constraints: [...sketch.constraints] }
  const put = (c: NewConstraint) => { s.constraints.push({ ...c, id: 'k' + (s.constraints.length + 1) } as Constraint) }
  const list = Object.entries(s.curves), flat = new Map<string, string>()
  const has = (type: string, id: string) => s.constraints.some(c => c.type === type && 'line' in c && c.line === id)
  for (const [id, c] of list) {
    if (c.kind !== 'line') continue
    const [x, y] = sub(s.points[c.b], s.points[c.a])
    const type = Math.abs(y) < 1e-6 ? 'horizontal' : Math.abs(x) < 1e-6 ? 'vertical' : ''
    if (!type) continue
    flat.set(id, type)
    if (!has(type, id)) put({ type: type as 'horizontal', line: id })
  }
  const way = (c: SketchCurve, p: string): Pt => {
    // Direction along the curve at one of its ends.
    if (c.kind === 'line') return sub(s.points[c.b], s.points[c.a])
    const r = sub(s.points[p], s.points[(c as { c: string }).c])
    return [-r[1], r[0]]
  }
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const [a, c] = list[i], [b, d] = list[j]
    if (c.kind !== 'line' && c.kind !== 'arc' || d.kind !== 'line' && d.kind !== 'arc') continue
    const p = [c.a, c.b].find(k => k === d.a || k === d.b)
    if (!p) continue
    const u = way(c, p), v = way(d, p), n = Math.hypot(...u) * Math.hypot(...v)
    const smooth = Math.abs(u[0] * v[1] - u[1] * v[0]) < 1e-7 * n, square = Math.abs(u[0] * v[0] + u[1] * v[1]) < 1e-7 * n
    if (c.kind === 'line' && d.kind === 'line') { if (square && !(flat.has(a) && flat.has(b))) put({ type: 'perpendicular', a, b }) }
    else if (smooth) put({ type: 'tangent', a, b })
  }
  // The round ends of a slot and the corners of a rounded box were drawn with one radius. Keep it one.
  const bends = list.filter(([, c]) => c.kind === 'arc') as [string, { c: string; a: string }][], done = new Set<string>()
  const size = (c: { c: string; a: string }) => distance(s.points[c.c], s.points[c.a])
  const joined = (x: string) => s.constraints.flatMap(k => k.type === 'tangent' ? k.a === x ? [k.b] : k.b === x ? [k.a] : [] : [])
  for (const [a, c] of bends) {
    if (done.has(a)) continue
    done.add(a)
    const work = [a]
    while (work.length) for (const side of joined(work.pop()!)) for (const next of joined(side)) {
      const d = bends.find(([id]) => id === next)
      if (!d || done.has(next) || Math.abs(size(d[1]) - size(c)) > 1e-7) continue
      done.add(next); work.push(next); put({ type: 'equal', a, b: next })
    }
  }
  return s
}

/** Only for the tests: checks every reported slope against a numeric one and returns the largest difference. */
export function slopeError(sketch: Sketch): number {
  const { q, rows } = compile(sketch)
  let worst = 0
  for (const { f } of rows) {
    const d = new Float64Array(q.length)
    f(q, (i, v) => { d[i] += v })
    q.forEach((v, i) => {
      const h = 1e-6 * Math.max(1, Math.abs(v)), probe = (x: number) => { const p = q.slice(); p[i] = x; return f(p, () => {}) }
      worst = Math.max(worst, Math.abs((probe(v + h) - probe(v - h)) / (2 * h) - d[i]))
    })
  }
  return worst
}
