/**
 * Sketch construction and snapping.
 *
 * Pure geometry: no DOM, no three.js, no state. XY in millimetres, angles in
 * degrees, counterclockwise. Arcs stay true arcs until toPoints() is called.
 *
 *   Build   line circle arc arcThrough arcFrom arcAround arcBulge circleThrough
 *           rectangle rectangleFrom regularPolygon slot arcSlot roundCorner cutCorner
 *   Ask     pointAt tangentAt startOf endOf lengthOf boundsOf nearest intersect
 *   Snap    snap(cursor, curves, options)  ->  { p, kind, label, guides, refs }
 *   Draw    recognize(stroke, tolerance)   ->  clean curves from a freehand stroke
 *   Hand on toPoints(loop)  toShape(loop)  featureCurves(feature)
 *
 * A closed shape is a plain array of curves, each one starting where the
 * previous one ended. Builders return it counterclockwise, or [] when the
 * numbers cannot make a shape, so a live preview never has to catch an error.
 */
import { expand, validLoop, type Feature, type Profile } from './model.ts'
import { outlinesOf } from './profileOutlines.ts'

export type Pt = [number, number]
/** id names the thing a curve came from. It is carried through snapping and regions. */
export type Line = { kind: 'line'; a: Pt; b: Pt; id?: string }
/** sweep is signed: positive runs counterclockwise from start. */
export type Arc = { kind: 'arc'; c: Pt; r: number; start: number; sweep: number; id?: string }
export type Circle = { kind: 'circle'; c: Pt; r: number; id?: string }
export type Curve = Line | Arc | Circle
export type Box = [minX: number, minY: number, maxX: number, maxY: number]

const RAD = Math.PI / 180
const EPS = 1e-9

// ---------------------------------------------------------------- vectors

export const add = (a: Pt, b: Pt, k = 1): Pt => [a[0] + b[0] * k, a[1] + b[1] * k]
export const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]]
export const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1]
export const cross = (a: Pt, b: Pt) => a[0] * b[1] - a[1] * b[0]
export const distance = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])
export const between = (a: Pt, b: Pt, t = .5): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
/** Direction of v in degrees, 0 to 360. */
export const angleOf = (v: Pt) => turn(Math.atan2(v[1], v[0]) / RAD)
/** Any angle as 0 (included) to 360 (excluded). */
export const turn = (deg: number) => {
  const a = deg % 360
  return a < 0 ? (a + 360) % 360 : a + 0
}
const unit = (v: Pt): Pt => {
  const n = Math.hypot(v[0], v[1])
  return n > EPS ? [v[0] / n, v[1] / n] : [0, 0]
}
const left = (v: Pt): Pt => [-v[1], v[0]]

/** Unit vector at an angle. Exact at quarter turns, so square shapes stay square. */
export function heading(deg: number): Pt {
  const a = turn(deg)
  if (a % 90 === 0) return ([[1, 0], [0, 1], [-1, 0], [0, -1]] as Pt[])[a / 90]
  return [Math.cos(a * RAD), Math.sin(a * RAD)]
}
/** The point a typed length and angle away. */
export const polar = (from: Pt, length: number, deg: number): Pt => add(from, heading(deg), length)

// ---------------------------------------------------------------- builders

export const line = (a: Pt, b: Pt, id?: string): Line => ({ kind: 'line', a, b, id })
export const circle = (c: Pt, r: number, id?: string): Circle => ({ kind: 'circle', c, r, id })
export const arc = (c: Pt, r: number, start: number, sweep: number, id?: string): Arc =>
  ({ kind: 'arc', c, r, start: turn(start), sweep, id })

/** Circle through three points, or undefined when they are in line. */
export function circleThrough(a: Pt, b: Pt, c: Pt, id?: string): Circle | undefined {
  const u = sub(b, a), v = sub(c, a)
  const k = 2 * cross(u, v)
  const size = Math.hypot(...u) * Math.hypot(...v)
  if (Math.abs(k) <= 1e-7 * size || !size) return
  const uu = dot(u, u), vv = dot(v, v)
  const o: Pt = [(v[1] * uu - u[1] * vv) / k, (u[0] * vv - v[0] * uu) / k]
  return circle(add(a, o), Math.hypot(...o), id)
}
/** Circle with a and b at opposite sides. */
export const circleAcross = (a: Pt, b: Pt, id?: string) => circle(between(a, b), distance(a, b) / 2, id)

/** Arc from a to b that passes through m. A straight line when the three are in line. */
export function arcThrough(a: Pt, m: Pt, b: Pt, id?: string): Arc | Line {
  const o = circleThrough(a, m, b)
  if (!o) return line(a, b, id)
  const start = angleOf(sub(a, o.c)), end = angleOf(sub(b, o.c))
  const ccw = cross(sub(m, a), sub(b, m)) > 0
  return arc(o.c, o.r, start, ccw ? turn(end - start) : -turn(start - end), id)
}
/** Arc that leaves a in the given direction and ends at b, so it flows out of the previous curve. */
export function arcFrom(a: Pt, direction: Pt, b: Pt, id?: string): Arc | Line {
  const u = unit(direction), v = sub(b, a), side = cross(u, v)
  if (Math.abs(side) <= 1e-7 * Math.hypot(...v)) return line(a, b, id)
  const r = dot(v, v) / (2 * side)
  const c = add(a, left(u), r)
  const start = angleOf(sub(a, c)), end = angleOf(sub(b, c))
  return arc(c, Math.abs(r), start, r > 0 ? turn(end - start) : -turn(start - end), id)
}
/** Arc around c that begins at a and stops in the direction of b. */
export function arcAround(c: Pt, a: Pt, b: Pt, clockwise = false, id?: string): Arc {
  const start = angleOf(sub(a, c)), end = angleOf(sub(b, c))
  const sweep = clockwise ? -turn(start - end) : turn(end - start)
  return arc(c, distance(a, c), start, sweep, id)
}
/** Arc from a DXF style bulge, the tangent of a quarter of the sweep. */
export function arcBulge(a: Pt, b: Pt, bulge: number, id?: string): Arc | Line {
  if (Math.abs(bulge) < 1e-9) return line(a, b, id)
  const k = (1 - bulge * bulge) / (4 * bulge)
  const c: Pt = [(a[0] + b[0]) / 2 - (b[1] - a[1]) * k, (a[1] + b[1]) / 2 + (b[0] - a[0]) * k]
  return arc(c, distance(a, c), angleOf(sub(a, c)), 4 * Math.atan(bulge) / RAD, id)
}
export const bulgeOf = (c: Curve) => c.kind === 'arc' ? Math.tan(c.sweep * RAD / 4) : 0

/** Straight sides through the given corners. */
export function polygon(points: Pt[], id?: string): Line[] {
  if (points.length < 3) return []
  return points.map((p, i) => line(p, points[(i + 1) % points.length], id))
}
const ring = (points: Pt[], id?: string) => polygon(points, id).filter(l => distance(l.a, l.b) > EPS)

/** Rectangle from two opposite corners, sides along X and Y. */
export function rectangle(a: Pt, b: Pt, id?: string): Line[] {
  const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0])
  const y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1])
  if (x1 - x0 < EPS || y1 - y0 < EPS) return []
  return polygon([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], id)
}
/** Rectangle on one drawn side a to b, pulled out to reach p. Works at any angle. */
export function rectangleFrom(a: Pt, b: Pt, p: Pt, id?: string): Line[] {
  const n = left(unit(sub(b, a))), h = dot(sub(p, a), n)
  if (distance(a, b) < EPS || Math.abs(h) < EPS) return []
  const pts: Pt[] = [a, b, add(b, n, h), add(a, n, h)]
  return polygon(h > 0 ? pts : pts.reverse(), id)
}

/**
 * Regular polygon. radius reaches the corners, or the middle of the flats with
 * flats: true, which is how nuts and hex keys are measured (radius = size / 2).
 * rotation is the direction of the first corner, or of the first flat.
 */
export function regularPolygon(
  c: Pt, sides: number, radius: number,
  { rotation = 0, flats = false, id }: { rotation?: number; flats?: boolean; id?: string } = {}
): Line[] {
  const n = Math.round(sides)
  if (!(n >= 3 && n <= 360) || !(radius > EPS)) return []
  const r = flats ? radius / Math.cos(Math.PI / n) : radius
  const first = rotation + (flats ? 180 / n : 0)
  return polygon(Array.from({ length: n }, (_, i) => polar(c, r, first + 360 * i / n)), id)
}

/** Straight slot: a and b are the centers of its round ends. */
export function slot(a: Pt, b: Pt, width: number, id?: string): Curve[] {
  const r = width / 2
  if (!(r > EPS)) return []
  if (distance(a, b) < EPS) return [circle(a, r, id)]
  const along = angleOf(sub(b, a)), n = left(unit(sub(b, a)))
  return [
    line(add(a, n, -r), add(b, n, -r), id), arc(b, r, along - 90, 180, id),
    line(add(b, n, r), add(a, n, r), id), arc(a, r, along + 90, 180, id)
  ]
}
/** Curved slot along an arc. [] when it would close on itself or swallow its own center. */
export function arcSlot(path: Arc, width: number, id?: string): Curve[] {
  const r = width / 2, { c } = path
  const p = path.sweep < 0 ? reverse(path) as Arc : path
  if (!(r > EPS) || p.r - r < EPS || p.sweep < 1e-6) return []
  const cap = 2 * Math.asin(Math.min(1, r / p.r)) / RAD
  if (p.sweep + cap >= 360) return []
  const end = p.start + p.sweep
  return [
    arc(c, p.r + r, p.start, p.sweep, id), arc(polar(c, p.r, end), r, end, 180, id),
    arc(c, p.r - r, end, -p.sweep, id), arc(polar(c, p.r, p.start), r, p.start + 180, 180, id)
  ]
}

function corner(a: Line, b: Line, setback: (half: number) => number) {
  const u = unit(sub(a.b, a.a)), v = unit(sub(b.b, b.a))
  const half = Math.atan2(Math.abs(cross(u, v)), dot(u, v)) / 2
  if (distance(a.b, b.a) > 1e-6 || half < 1e-6 || half > Math.PI / 2 - 1e-6) return
  const s = setback(half)
  if (!(s > EPS) || s > distance(a.a, a.b) + 1e-9 || s > distance(b.a, b.b) + 1e-9) return
  return { u, v, p: add(a.b, u, -s), q: add(b.a, v, s) }
}
/** Round the corner where line a runs into line b. undefined when the radius does not fit. */
export function roundCorner(a: Line, b: Line, r: number): [Line, Arc, Line] | undefined {
  const k = corner(a, b, half => r * Math.tan(half))
  if (!k) return
  const side = Math.sign(cross(k.u, k.v))
  const c = add(k.p, left(k.u), r * side)
  const sweep = Math.atan2(cross(k.u, k.v), dot(k.u, k.v)) / RAD
  return [line(a.a, k.p, a.id), arc(c, r, angleOf(k.u) - 90 * side, sweep, a.id), line(k.q, b.b, b.id)]
}
/** Bevel the same corner, taking the same length off both lines. */
export function cutCorner(a: Line, b: Line, length: number): [Line, Line, Line] | undefined {
  const k = corner(a, b, () => length)
  return k && [line(a.a, k.p, a.id), line(k.p, k.q, a.id), line(k.q, b.b, b.id)]
}

// ---------------------------------------------------------------- questions

/** Point at t, 0 at the start and 1 at the end. A circle starts on its right side. */
export function pointAt(c: Curve, t: number): Pt {
  if (c.kind === 'line') return t === 0 ? c.a : t === 1 ? c.b : between(c.a, c.b, t)
  return polar(c.c, c.r, c.kind === 'arc' ? c.start + c.sweep * t : 360 * t)
}
export const startOf = (c: Curve) => pointAt(c, 0)
export const endOf = (c: Curve) => pointAt(c, 1)
/** Unit direction of travel at t. */
export function tangentAt(c: Curve, t: number): Pt {
  if (c.kind === 'line') return unit(sub(c.b, c.a))
  if (c.kind === 'circle') return heading(360 * t + 90)
  return heading(c.start + c.sweep * t + (c.sweep < 0 ? -90 : 90))
}
export function lengthOf(c: Curve): number {
  if (c.kind === 'line') return distance(c.a, c.b)
  return c.r * RAD * (c.kind === 'arc' ? Math.abs(c.sweep) : 360)
}
/** The same curve, travelled the other way. */
export function reverse<C extends Curve>(c: C): C {
  if (c.kind === 'line') return { ...c, a: c.b, b: c.a }
  if (c.kind === 'arc') return { ...c, start: turn(c.start + c.sweep), sweep: -c.sweep }
  return c
}
/** Where an angle falls on an arc, as t. Below 0 or above 1 when it is off the arc. */
function along(c: Arc | Circle, deg: number): number {
  if (c.kind === 'circle') return turn(deg) / 360
  const span = Math.abs(c.sweep) || EPS
  const a = c.sweep < 0 ? turn(c.start - deg) : turn(deg - c.start)
  // Past the end, choose the nearer end so rounding just before the start stays near 0.
  return (a > span && a - span > 360 - a ? a - 360 : a) / span
}
/** Closest point on a curve. */
export function nearest(c: Curve, p: Pt): { p: Pt; t: number; d: number } {
  let t = 0
  if (c.kind === 'line') {
    const v = sub(c.b, c.a), n = dot(v, v)
    t = n > 0 ? dot(sub(p, c.a), v) / n : 0
  } else if (distance(p, c.c) > EPS) t = along(c, angleOf(sub(p, c.c)))
  if (c.kind !== 'circle') t = Math.max(0, Math.min(1, t))
  const q = pointAt(c, t)
  return { p: q, t, d: distance(p, q) }
}
export function boundsOf(curves: Curve | Curve[]): Box {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity]
  const put = (x: number, y: number) => {
    if (x < box[0]) box[0] = x
    if (y < box[1]) box[1] = y
    if (x > box[2]) box[2] = x
    if (y > box[3]) box[3] = y
  }
  for (const c of Array.isArray(curves) ? curves : [curves]) {
    if (c.kind === 'circle') { put(c.c[0] - c.r, c.c[1] - c.r); put(c.c[0] + c.r, c.c[1] + c.r); continue }
    put(...startOf(c)); put(...endOf(c))
    if (c.kind === 'arc') for (const q of quadrants(c)) put(...q)
  }
  return box
}
/** Right, top, left and bottom points that are really on the curve. */
export function quadrants(c: Arc | Circle): Pt[] {
  return [0, 90, 180, 270].filter(a => {
    const t = along(c, a)
    return c.kind === 'circle' || (t >= 0 && t <= 1)
  }).map(a => polar(c.c, c.r, a))
}

export type Crossing = { p: Pt; ta: number; tb: number }
/**
 * Every point where two curves meet, touching included. ta and tb say where on
 * each curve. Lines or arcs that lie on top of each other have no single
 * crossing and return []; regions.ts deals with those.
 */
export function intersect(a: Curve, b: Curve, tol = 1e-7): Crossing[] {
  if (a.kind !== 'line' && b.kind === 'line')
    return intersect(b, a, tol).map(({ p, ta, tb }) => ({ p, ta: tb, tb: ta }))
  const found: Crossing[] = []
  // Accept a hair past an end, then settle exactly on it, so shared ends stay shared.
  const settle = (c: Curve, t: number) => {
    if (c.kind === 'circle') return t
    const slack = tol / Math.max(lengthOf(c), tol)
    if (t < -slack || t > 1 + slack) return NaN
    return t < slack ? 0 : t > 1 - slack ? 1 : t
  }
  const put = (p: Pt, ta: number, tb: number) => {
    ta = settle(a, ta); tb = settle(b, tb)
    if (Number.isNaN(ta) || Number.isNaN(tb)) return
    if (a.kind !== 'circle' && (ta === 0 || ta === 1)) p = pointAt(a, ta)
    else if (b.kind !== 'circle' && (tb === 0 || tb === 1)) p = pointAt(b, tb)
    if (!found.some(f => distance(f.p, p) <= tol)) found.push({ p, ta, tb })
  }
  if (a.kind === 'line' && b.kind === 'line') {
    const u = sub(a.b, a.a), v = sub(b.b, b.a), w = sub(b.a, a.a), k = cross(u, v)
    if (Math.abs(k) <= 1e-12 * Math.hypot(...u) * Math.hypot(...v)) return found
    const ta = cross(w, v) / k
    put(between(a.a, a.b, ta), ta, cross(w, u) / k)
    return found
  }
  if (a.kind === 'line') {
    const o = b as Arc | Circle, v = sub(a.b, a.a), n = Math.hypot(...v)
    if (n < EPS) return found
    const u: Pt = [v[0] / n, v[1] / n], s = dot(sub(o.c, a.a), u)
    const foot = add(a.a, u, s), h = distance(foot, o.c)
    if (h > o.r + tol) return found
    const half = Math.abs(h - o.r) <= tol ? 0 : Math.sqrt(o.r * o.r - h * h)
    for (const k of half ? [s - half, s + half] : [s]) {
      const p = add(a.a, u, k)
      put(p, k / n, along(o, angleOf(sub(p, o.c))))
    }
    return found
  }
  const c = a as Arc | Circle, o = b as Arc | Circle
  const v = sub(o.c, c.c), n = Math.hypot(...v)
  if (n < tol || n > c.r + o.r + tol || n < Math.abs(c.r - o.r) - tol) return found
  const u: Pt = [v[0] / n, v[1] / n]
  const s = (n * n + c.r * c.r - o.r * o.r) / (2 * n)
  const touching = Math.abs(n - c.r - o.r) <= tol || Math.abs(n - Math.abs(c.r - o.r)) <= tol
  const half = touching ? 0 : Math.sqrt(Math.max(0, c.r * c.r - s * s))
  const mid = add(c.c, u, touching ? Math.sign(s) * c.r : s)
  for (const k of half ? [-half, half] : [0]) {
    const p = add(mid, left(u), k)
    put(p, along(c, angleOf(sub(p, c.c))), along(o, angleOf(sub(p, o.c))))
  }
  return found
}

// ---------------------------------------------------------------- snapping

export type SnapKind =
  | 'close' | 'endpoint' | 'origin' | 'center' | 'midpoint' | 'quadrant' | 'intersection'
  | 'perpendicular' | 'tangent' | 'on' | 'horizontal' | 'vertical' | 'extension' | 'square'
  | 'aligned' | 'angle' | 'grid' | 'free'

const LABEL: Record<SnapKind, string> = {
  close: 'Close shape', endpoint: 'Endpoint', origin: 'Origin', center: 'Center', midpoint: 'Midpoint',
  quadrant: 'Quadrant', intersection: 'Intersection', perpendicular: 'Perpendicular', tangent: 'Tangent',
  on: 'On edge', horizontal: 'Horizontal', vertical: 'Vertical', extension: 'In line', square: 'Square',
  aligned: 'Aligned', angle: 'Angle', grid: 'Grid', free: ''
}
export interface Snap {
  /** An active numbered tutorial target can specify an off-grid dimension. */
  practiceTarget?: number
  /** Where the point goes. Points shared with other curves are exactly equal, not just close. */
  p: Pt
  kind: SnapKind
  /** Short text for a hint next to the cursor. */
  label: string
  /** Dashed helper lines worth drawing. */
  guides: [Pt, Pt][]
  /** ids of the curves the point sits on, for highlighting. */
  refs: string[]
}
export interface SnapOptions {
  /** How near counts, in mm: pixels / scale. About 10 px suits a mouse, 18 px a finger. */
  radius: number
  /** Grid step in mm. Leave out for no grid. */
  grid?: number
  /** Points already placed in the shape being drawn. The last one is where the next line starts. */
  chain?: Pt[]
  /** Direction the last curve arrived in, for flowing or square continuations. */
  heading?: Pt
  /** Hold the line to multiples of this many degrees, for example 15 while Shift is down. */
  angleStep?: number
  /** Extra points to catch, such as the origin or the middle of a rectangle. */
  marks?: { p: Pt; kind?: SnapKind; id?: string }[]
  /** The previous result. Pass it back and the cursor stops flickering between two close snaps. */
  last?: Snap
  skip?: SnapKind[]
}
type Candidate = Snap & { score: number }

/**
 * Best place for the cursor among curves, the shape being drawn, and the grid.
 * Points win over edges, edges over directions, directions over the grid. With a
 * grid on, positions along an edge or a direction come in whole steps as well.
 */
export function snap(cursor: Pt, curves: Curve[], o: SnapOptions): Snap {
  const R = Math.max(o.radius, EPS), chain = o.chain ?? [], from = chain.at(-1)
  const step = o.grid && o.grid > 0 ? o.grid : 0
  const skip = new Set(o.skip)
  const found: Candidate[] = []
  // Lower is better: distance as a share of the radius, plus how weak the reason is.
  const offer = (kind: SnapKind, p: Pt, weak: number, refs: (string | undefined)[] = [], guides: [Pt, Pt][] = [], d = distance(cursor, p)) => {
    if (d > R || skip.has(kind)) return
    let score = d / R + weak
    if (o.last?.kind === kind && distance(o.last.p, p) < 1e-9) score -= .15
    found.push({ p, kind, label: LABEL[kind], guides, refs: [...new Set(refs.filter((r): r is string => !!r))], score })
  }

  const near: Curve[] = []
  // The arcs of a spline or an ellipse are only how it is drawn. Their ends, middles and centers mean nothing.
  const part = (c: Curve) => c.id?.includes('~') ?? false
  for (const c of curves) {
    if (c.kind !== 'line' && !part(c)) offer('center', c.c, .1, [c.id])
    const slack = c.kind === 'line' ? 0 : c.r
    const [x0, y0, x1, y1] = c.kind === 'line'
      ? [Math.min(c.a[0], c.b[0]), Math.min(c.a[1], c.b[1]), Math.max(c.a[0], c.b[0]), Math.max(c.a[1], c.b[1])]
      : [c.c[0] - slack, c.c[1] - slack, c.c[0] + slack, c.c[1] + slack]
    if (cursor[0] < x0 - R || cursor[0] > x1 + R || cursor[1] < y0 - R || cursor[1] > y1 + R) continue
    if (nearest(c, cursor).d <= R) near.push(c)
  }

  for (const m of o.marks ?? []) offer(m.kind ?? 'endpoint', m.p, 0, [m.id])
  if (chain.length > 2) offer('close', chain[0], -.3)
  else if (chain.length > 1) offer('endpoint', chain[0], 0)
  for (const p of chain.slice(1, -1)) offer('endpoint', p, 0)

  for (const c of near) {
    // On a short curve the middle is no easier to hit than the ends, so leave it out.
    const roomy = lengthOf(c) > 4 * R && !part(c)
    if (c.kind !== 'circle' && !part(c)) {
      offer('endpoint', startOf(c), 0, [c.id]); offer('endpoint', endOf(c), 0, [c.id])
      if (roomy) offer('midpoint', pointAt(c, .5), .15, [c.id])
    }
    if (c.kind !== 'line' && roomy) for (const q of quadrants(c)) offer('quadrant', q, .2, [c.id])
    if (from && distance(from, cursor) > R) {
      if (c.kind === 'line') {
        const foot = nearest(c, from)
        if (foot.t > 0 && foot.t < 1 && foot.d > R) offer('perpendicular', foot.p, .2, [c.id])
      } else for (const q of tangentPoints(from, c)) offer('tangent', q, .2, [c.id])
    }
  }
  const whole = (c: Curve) => c.id?.split('~')[0]
  for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) if (!part(near[i]) || whole(near[i]) !== whole(near[j]))
    for (const { p } of intersect(near[i], near[j])) offer('intersection', p, .05, [near[i].id, near[j].id])

  // Directions out of the last point.
  const rays: { kind: SnapKind; u: Pt; weak: number }[] = []
  if (from && distance(from, cursor) > R) {
    if (o.angleStep && o.angleStep > 0) {
      const a = Math.round(angleOf(sub(cursor, from)) / o.angleStep) * o.angleStep
      return held(from, heading(a), turn(a))
    }
    rays.push({ kind: 'horizontal', u: [1, 0], weak: 0 }, { kind: 'vertical', u: [0, 1], weak: 0 })
    if (o.heading) {
      const u = unit(o.heading)
      if (Math.min(Math.abs(u[0]), Math.abs(u[1])) > 1e-6)
        rays.push({ kind: 'extension', u, weak: .05 }, { kind: 'square', u: left(u), weak: .05 })
    }
  }
  const reach = 4 * (distance(from ?? cursor, cursor) + R)
  for (const { kind, u, weak } of rays) {
    const s = dot(sub(cursor, from!), u), foot = add(from!, u, s)
    if (distance(foot, cursor) > .7 * R) continue
    const probe = line(add(from!, u, -reach), add(from!, u, reach))
    for (const c of near) for (const { p } of intersect(probe, c)) offer(kind, p, .3 + weak, [c.id], [[from!, p]])
    for (const p of chain.slice(0, -1)) for (const v of [[1, 0], [0, 1]] as Pt[]) {
      const k = cross(u, v)
      if (Math.abs(k) > .2) {
        const q = add(from!, u, cross(sub(p, from!), v) / k)
        if (distance(q, p) > R) offer(kind, q, .45 + weak, [], [[from!, q], [p, q]])
      }
    }
    // With a grid the length comes in whole steps. What counts as near is the distance to the
    // direction, not to the step, or a coarse grid would switch the direction off.
    const p = step ? add(from!, u, (Math.round(s / step) || Math.sign(s)) * step) : foot
    offer(kind, p, .72 + weak, [], [[from!, p]], distance(foot, cursor))
  }
  for (const c of near) {
    const at = nearest(c, cursor)
    if (c.kind === 'line' && step) {
      const n = lengthOf(c), t = Math.min(1, Math.round(at.t * n / step) * step / n)
      offer(t === 0 || t === 1 ? 'endpoint' : 'on', pointAt(c, t), .6, [c.id], [], at.d)
    } else offer('on', at.p, .6, [c.id])
  }
  // In line with a point placed earlier, with nothing else to hold on to.
  for (const p of chain.slice(0, -1)) for (const i of [0, 1]) {
    if (Math.abs(cursor[i] - p[i]) > .5 * R || Math.abs(cursor[1 - i] - p[1 - i]) < R) continue
    const q: Pt = [...cursor]
    q[i] = p[i]
    if (step) q[1 - i] = Math.round(q[1 - i] / step) * step
    offer('aligned', q, .85, [], [[p, q]])
  }

  let best: Candidate | undefined
  for (const f of found) if (!best || f.score < best.score) best = f
  if (best) {
    const { score: _, ...result } = best
    return result
  }
  const kind = step && !skip.has('grid') ? 'grid' : 'free'
  return {
    p: kind === 'grid' ? [Math.round(cursor[0] / step) * step + 0, Math.round(cursor[1] / step) * step + 0] : cursor,
    kind, label: LABEL[kind], guides: [], refs: []
  }

  // With the angle held, only the length is free: to a curve in the way, else to the grid.
  function held(a: Pt, u: Pt, deg: number): Snap {
    const s = Math.max(0, dot(sub(cursor, a), u))
    const probe = line(a, add(a, u, s + 2 * R + EPS))
    let p = add(a, u, step ? Math.max(step, Math.round(s / step) * step) : s), gap = R
    let refs: string[] = []
    for (const c of curves) for (const hit of intersect(probe, c)) {
      const d = Math.abs(distance(hit.p, a) - s)
      if (d < gap && distance(hit.p, a) > R) { gap = d; p = hit.p; refs = c.id ? [c.id] : [] }
    }
    return { p, kind: 'angle', label: `${+deg.toFixed(1)}°`, guides: [[a, p]], refs }
  }
}

/** Points where a line from p touches a circle or arc without crossing it. */
export function tangentPoints(p: Pt, c: Arc | Circle): Pt[] {
  const d = distance(p, c.c)
  if (d <= c.r + EPS) return []
  const base = angleOf(sub(p, c.c)), open = Math.acos(c.r / d) / RAD
  return [base - open, base + open].filter(a => {
    const t = along(c, a)
    return c.kind === 'circle' || (t >= 0 && t <= 1)
  }).map(a => polar(c.c, c.r, a))
}

// ---------------------------------------------------------------- freehand

export interface Recognized { kind: 'line' | 'arc' | 'circle' | 'rectangle' | 'polygon' | 'path'; curves: Curve[]; closed: boolean }

/**
 * Turn a freehand stroke into the shape it was meant to be. tolerance is how
 * shaky a hand may be, in mm (about 6 px / scale). Nearly level or upright
 * sides become exactly so. undefined for a tap or a scribble too small to read.
 */
export function recognize(stroke: Pt[], tolerance: number, id?: string): Recognized | undefined {
  const raw = stroke.filter((p, i) => !i || distance(p, stroke[i - 1]) > EPS)
  const total = raw.reduce((n, p, i) => i ? n + distance(p, raw[i - 1]) : 0, 0)
  if (raw.length < 2 || total < 3 * tolerance) return
  const pts = even(raw, total, Math.min(160, Math.max(24, Math.ceil(total / tolerance))))
  const [x0, y0, x1, y1] = boundsOf(pts.slice(1).map((p, i) => line(pts[i], p)))
  const size = Math.hypot(x1 - x0, y1 - y0)
  const gap = distance(pts[0], pts.at(-1)!)
  const closed = gap < Math.max(2.5 * tolerance, .16 * size) && total > 1.8 * size

  if (closed) {
    const o = fitCircle(pts)
    const round = o && o.error < Math.max(tolerance * .8, .06 * o.r) && Math.abs(Math.abs(winding(pts, o.c)) - 360) < 70
    const kept = cornersOf([...pts, pts[0]], Math.max(tolerance, .055 * size)).slice(0, -1)
    // The pen rarely starts on a corner. Drop points that lie on a straight side, weakest
    // first and one at a time, or a start right beside a corner would take the corner with it.
    while (kept.length > 3) {
      const height = kept.map((p, i) => nearest(line(kept.at(i - 1)!, kept[(i + 1) % kept.length]), p).d)
      const weakest = height.indexOf(Math.min(...height))
      if (height[weakest] > Math.max(tolerance, .07 * size)) break
      kept.splice(weakest, 1)
    }
    let sides: Line[] = [], kind: 'rectangle' | 'polygon' = 'polygon'
    if (kept.length === 4) {
      const box = squareUp(kept, id)
      if (box) { sides = box; kind = 'rectangle' }
    }
    if (!sides.length && kept.length >= 3 && kept.length <= 12) {
      const flat = level(kept, true)
      sides = ring(area(flat) < 0 ? flat.reverse() : flat, id)
    }
    // Both readings can be possible on a small shape. Take whichever the pen stayed closer to.
    const miss = sides.length ? Math.sqrt(pts.reduce((s, p) => s + Math.min(...sides.map(l => nearest(l, p).d)) ** 2, 0) / pts.length) : Infinity
    if (round && o.error < miss * (sides.length > 5 ? 1.6 : 1)) return { kind: 'circle', curves: [circle(o.c, o.r, id)], closed }
    return sides.length ? { kind, curves: sides, closed } : undefined
  }
  const one = piece(pts, tolerance, id)
  if (one?.c.kind === 'line') return { kind: 'line', curves: [levelLine(one.c)], closed }

  const corners = cornersOf(pts, Math.max(tolerance, .05 * size))
  if (corners.length > 16) return
  // A shaky corner can sit a point or two off, and a line that flows into a bend has no corner
  // at all. So offer the neighbours of each corner and a few places in between as well.
  const last = pts.length - 1, places = new Set(Array.from({ length: 17 }, (_, i) => Math.round(i * last / 16)))
  for (const c of corners) for (const k of [-2, -1, 0, 1, 2]) places.add(Math.max(0, Math.min(last, pts.indexOf(c) + k)))
  const cuts = [...places].sort((a, b) => a - b)
  // Try every way to split the stroke at its corners and keep the cheapest: few pieces that
  // stay close to the pen, a line before an arc. So a drawn bend is one arc and an L is two lines.
  const best: { cost: number; back: number; c?: Line | Arc }[] = [{ cost: 0, back: 0 }]
  for (let j = 1; j < cuts.length; j++) {
    best[j] = { cost: Infinity, back: j - 1 }
    for (let i = 0; i < j; i++) {
      const run = pts.slice(cuts[i], cuts[j] + 1)
      const part = piece(run, tolerance, id) ?? (i === j - 1 ? { c: line(run[0], run.at(-1)!, id), miss: 2 } : undefined)
      if (!part) continue
      const cost = best[i].cost + 2 * part.miss + (part.c.kind === 'arc' ? 2.3 : 1)
      if (cost < best[j].cost) best[j] = { cost, back: i, c: part.c }
    }
  }
  const ends = [cuts.length - 1]
  while (ends[0] > 0) ends.unshift(best[ends[0]].back)
  if (ends.length === 2) return { kind: 'arc', curves: [best[ends[1]].c!], closed }
  // Put a corner where the two sides really cross, not at whichever shaky point was nearest.
  const joints = level(ends.map((at, i) => {
    const p = pts[cuts[at]], a = best[at], b = best[ends[i + 1]]
    if (!i || !b || a.c!.kind !== 'line' || b.c!.kind !== 'line') return p
    const f = straight(pts.slice(cuts[a.back], cuts[at] + 1)), g = straight(pts.slice(cuts[at], cuts[ends[i + 1]] + 1))
    const k = cross(f.u, g.u)
    const q = add(f.c, f.u, cross(sub(g.c, f.c), g.u) / k)
    return Math.abs(k) > .2 && distance(p, q) < 3 * tolerance ? q : p
  }), false)
  const curves = ends.slice(1).map((end, i) => {
    const part = best[end].c!
    return part.kind === 'arc' ? arcThrough(joints[i], pointAt(part, .5), joints[i + 1], id) : line(joints[i], joints[i + 1], id)
  })
  return { kind: 'path', curves, closed }
}

function even(pts: Pt[], total: number, count: number): Pt[] {
  const out: Pt[] = [pts[0]], gap = total / (count - 1)
  let need = gap
  for (let i = 1; i < pts.length; i++) {
    let a = pts[i - 1], d = distance(a, pts[i])
    while (d >= need && out.length < count - 1) {
      a = between(a, pts[i], need / d)
      out.push(a); d = distance(a, pts[i]); need = gap
    }
    need -= d
  }
  out.push(pts.at(-1)!)
  return out
}
/** Least squares circle (Kasa), with the typical miss in mm. */
export function fitCircle(pts: Pt[]): { c: Pt; r: number; error: number } | undefined {
  const n = pts.length
  if (n < 3) return
  const m: Pt = [pts.reduce((s, p) => s + p[0], 0) / n, pts.reduce((s, p) => s + p[1], 0) / n]
  let uu = 0, vv = 0, uv = 0, uz = 0, vz = 0, zz = 0
  for (const p of pts) {
    const u = p[0] - m[0], v = p[1] - m[1], z = u * u + v * v
    uu += u * u; vv += v * v; uv += u * v; uz += u * z; vz += v * z; zz += z
  }
  const k = 2 * (uu * vv - uv * uv)
  if (k <= 1e-9 * zz * zz) return
  const o: Pt = [(uz * vv - vz * uv) / k, (vz * uu - uz * uv) / k]
  const c = add(m, o), r = Math.sqrt(dot(o, o) + zz / n)
  return { c, r, error: Math.sqrt(pts.reduce((s, p) => s + (distance(p, c) - r) ** 2, 0) / n) }
}
function winding(pts: Pt[], c: Pt) {
  let sum = 0
  for (let i = 1; i < pts.length; i++) {
    const a = sub(pts[i - 1], c), b = sub(pts[i], c)
    sum += Math.atan2(cross(a, b), dot(a, b))
  }
  return sum / RAD
}
const area = (pts: Pt[]) => pts.reduce((s, p, i) => s + cross(p, pts[(i + 1) % pts.length]), 0) / 2

/** Ramer, Douglas and Peucker: the few points that carry the shape. Keeps the originals. */
function cornersOf(pts: Pt[], tol: number): Pt[] {
  const keep = new Set([0, pts.length - 1]), work = [[0, pts.length - 1]]
  while (work.length) {
    const [i, j] = work.pop()!
    const chord = line(pts[i], pts[j])
    let worst = tol, at = 0
    for (let k = i + 1; k < j; k++) {
      const d = nearest(chord, pts[k]).d
      if (d > worst) { worst = d; at = k }
    }
    if (at) { keep.add(at); work.push([i, at], [at, j]) }
  }
  return [...keep].sort((a, b) => a - b).map(i => pts[i])
}
/** One line or one arc, if a single one explains all the points. miss is the typical distance to it, in tolerances. */
function piece(pts: Pt[], tol: number, id?: string): { c: Line | Arc; miss: number } | undefined {
  const a = pts[0], b = pts.at(-1)!, side = straight(pts)
  // Measured from the best line, not from end to end: the two end points shake as well.
  const bow = Math.max(...pts.map(p => Math.abs(cross(side.u, sub(p, side.c)))))
  if (bow <= Math.max(.9 * tol, .022 * distance(a, b))) return { c: line(a, b, id), miss: side.miss / tol }
  const o = fitCircle(pts)
  if (!o) return
  const swept = winding(pts, o.c)
  if (o.error > Math.max(.7 * tol, .02 * o.r) || Math.abs(swept) > 350) return
  // Keep the drawn ends exactly and take only the bow from the fit.
  const bent = arcThrough(a, polar(o.c, o.r, angleOf(sub(a, o.c)) + swept / 2), b, id)
  if (bent.kind === 'line') return
  return { c: bent, miss: Math.sqrt(pts.reduce((s, p) => s + nearest(bent, p).d ** 2, 0) / pts.length) / tol }
}
/** Best straight line through points: center, direction, and the typical miss in mm. */
function straight(pts: Pt[]) {
  const n = pts.length, c: Pt = [0, 0]
  for (const p of pts) { c[0] += p[0] / n; c[1] += p[1] / n }
  let xx = 0, yy = 0, xy = 0
  for (const p of pts) { const [x, y] = sub(p, c); xx += x * x; yy += y * y; xy += x * y }
  const deg = Math.atan2(2 * xy, xx - yy) / 2 / RAD
  const spread = (xx + yy) / 2 - Math.hypot((xx - yy) / 2, xy)
  return { c, u: heading(deg), miss: Math.sqrt(Math.max(0, spread) / n) }
}
/** Pull sides that are within 7 degrees of level or upright exactly onto it. */
function level(pts: Pt[], closed: boolean): Pt[] {
  const out = pts.map((p): Pt => [...p]), n = pts.length
  const flat = (i: number) => {
    const v = sub(pts[(i + 1) % n], pts[i]), a = angleOf(v) % 90
    return Math.min(a, 90 - a) > 7 ? -1 : Math.abs(v[0]) > Math.abs(v[1]) ? 1 : 0
  }
  for (const axis of [0, 1]) {
    // Corners joined by sides along the other axis share one coordinate: their average.
    const seen = new Set<number>()
    for (let i = 0; i < n; i++) {
      if (seen.has(i)) continue
      const group = [i]
      seen.add(i)
      for (let k = i; (closed || k < n - 1) && flat(k) === axis && !seen.has((k + 1) % n); k = (k + 1) % n) {
        group.push((k + 1) % n); seen.add((k + 1) % n)
      }
      for (let k = i; (closed || k > 0) && flat((k - 1 + n) % n) === axis && !seen.has((k - 1 + n) % n); k = (k - 1 + n) % n) {
        group.push((k - 1 + n) % n); seen.add((k - 1 + n) % n)
      }
      const mean = group.reduce((s, g) => s + pts[g][axis], 0) / group.length
      for (const g of group) out[g][axis] = mean
    }
  }
  return out
}
function levelLine(l: Line): Line {
  const v = sub(l.b, l.a), a = angleOf(v) % 90
  if (Math.min(a, 90 - a) > 5) return l
  return { ...l, b: Math.abs(v[0]) > Math.abs(v[1]) ? [l.b[0], l.a[1]] : [l.a[0], l.b[1]] }
}
function squareUp(pts: Pt[], id?: string): Line[] | undefined {
  const q = area(pts) < 0 ? [...pts].reverse() : pts
  // Average the four side directions as if every side were turned onto the first.
  let x = 0, y = 0
  for (let i = 0; i < 4; i++) {
    const v = sub(q[(i + 1) % 4], q[i]), next = sub(q[(i + 2) % 4], q[(i + 1) % 4])
    if (Math.abs(90 - Math.atan2(cross(v, next), dot(v, next)) / RAD) > 20) return
    const [c, s] = heading(-90 * i)
    x += v[0] * c - v[1] * s; y += v[0] * s + v[1] * c
  }
  let deg = angleOf([x, y])
  if (Math.min(deg % 90, 90 - deg % 90) < 9) deg = Math.round(deg / 90) * 90
  const u = heading(deg), n = left(u), c: Pt = [0, 0]
  for (const p of q) { c[0] += p[0] / 4; c[1] += p[1] / 4 }
  const w = (distance(q[0], q[1]) + distance(q[2], q[3])) / 4
  const d = (distance(q[1], q[2]) + distance(q[3], q[0])) / 4
  const at = (i: number, j: number) => add(add(c, u, i * w), n, j * d)
  return polygon([at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], id)
}

// ---------------------------------------------------------------- handing over

/**
 * Closed loop as straight segments: at most 0.02 mm off and 5 degrees per step, as in the
 * DXF import. Finer where that would make a very narrow part cross itself.
 */
export function toPoints(loop: Curve[], tol = .02, degrees = 5): Pt[] {
  let points = segments(loop, tol, degrees)
  if (loop.some(c => c.kind === 'arc'))
    for (let i = 0, t = tol, d = degrees; i < 4 && points.length <= 2048 && !validLoop(points); i++) points = segments(loop, t /= 5, d = Math.min(d, 5))
  return points
}
function segments(loop: Curve[], tol: number, degrees: number): Pt[] {
  const out: Pt[] = [], sharp = loop.map((c, i) => tip(c, loop[(i + 1) % loop.length]))
  loop.forEach((c, i) => {
    if (c.kind === 'line') { out.push(c.a); return }
    const sweep = c.kind === 'arc' ? Math.abs(c.sweep) : 360
    const step = Math.min(degrees, 2 * Math.acos(Math.max(-1, 1 - tol / c.r)) / RAD)
    // Beside a line an arc needs a point in the middle, or the two collapse into one.
    const n = Math.max(c.kind === 'circle' ? 3 : loop.length < 3 ? 2 : 1, Math.ceil(sweep / step - 1e-9))
    const cut = new Set(Array.from({ length: n }, (_, k) => k / n))
    // In a thin tip two rough curves would cross each other. Start both sides with the same
    // short step and double it until the normal step is reached.
    const grade = (first: number, at: (t: number) => number) => {
      for (let t = first / lengthOf(c), sum = t; first && sum < 1.5 / n && sum < .5; t *= 2, sum += t) cut.add(at(sum))
    }
    if (c.kind === 'arc') { grade(sharp.at(i - 1)!, t => t); grade(sharp[i], t => 1 - t) }
    for (const t of [...cut].sort((a, b) => a - b)) out.push(pointAt(c, t))
  })
  return out.filter((p, i) => distance(p, out[(i + 1) % out.length]) > 1e-7)
}
/** Length of the first step where two curves meet in a tip under 20 degrees, 0 elsewhere. */
function tip(a: Curve, b: Curve): number {
  if (a.kind === 'circle' || b.kind === 'circle' || a.kind === 'line' && b.kind === 'line') return 0
  const u = tangentAt(a, 1), v = tangentAt(b, 0), open = Math.PI - Math.abs(Math.atan2(cross(u, v), dot(u, v)))
  const r = Math.min(...[a, b].map(c => c.kind === 'arc' ? c.r : Infinity))
  return open > 20 * RAD ? 0 : r * Math.max(.01, Math.min(open, .1))
}

export type Shape = Pick<Feature, 'x' | 'y' | 'w' | 'd' | 'rotation' | 'radius'> & { shape: Profile; points?: Pt[] }

/**
 * A closed loop as Feature fields. Circles, rectangles, rounded rectangles and
 * slots are recognised at any angle, so they keep exact curves in STEP and can
 * still be chamfered. Everything else becomes a polygon.
 */
export function toShape(loop: Curve[]): Shape | undefined {
  if (!loop.length) return
  const round = loop[0]
  if (round.kind !== 'line' && loop.every(c => c.kind !== 'line' && distance(c.c, round.c) < 1e-6 && Math.abs(c.r - round.r) < 1e-6)
    && loop.reduce((s, c) => s + (c.kind === 'arc' ? Math.abs(c.sweep) : 360), 0) > 359.999)
    return { shape: 'circle', x: round.c[0], y: round.c[1], w: 2 * round.r, d: 2 * round.r, rotation: 0, radius: 0 }
  const box = asRectangle(loop)
  if (box) return box

  let pts = toPoints(loop)
  for (let tol = .04; pts.length > 2048 && tol < 2; tol *= 2) pts = toPoints(loop, tol)
  if (pts.length < 3 || pts.length > 2048) return
  // The model keeps x, y, w and d to 0.001 mm. Rounding here first, and measuring the
  // points from the rounded box, keeps every corner exactly where it was drawn.
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1])
  const fit = (v: number[]) => {
    const lo = Math.min(...v), hi = Math.max(...v), mid = Math.round((lo + hi) * 500) / 1000
    return [mid, Math.ceil(2000 * Math.max(hi - mid, mid - lo) - 1e-6) / 1000]
  }
  const [x, w] = fit(xs), [y, d] = fit(ys)
  if (!w || !d) return
  return { shape: 'polygon', x, y, w, d, rotation: 0, radius: 0, points: pts.map(p => [(p[0] - x) / w, (p[1] - y) / d]) }
}

function asRectangle(loop: Curve[]): Shape | undefined {
  const lines = loop.filter(c => c.kind === 'line'), arcs = loop.filter(c => c.kind === 'arc')
  if (!lines.length || lines.length + arcs.length !== loop.length) return
  // The longest side sets the angle, which is the most precise one to measure.
  const main = lines.reduce((a, b) => lengthOf(b) > lengthOf(a) + 1e-9 ? b : a)
  let deg = angleOf(sub(main.b, main.a)) % 180
  if (deg > 90) deg -= 180
  // Along the axes there is nothing to rotate: w is the width and d the depth.
  if (Math.min(Math.abs(deg), 90 - Math.abs(deg)) < 1e-7) deg = 0
  const back = (p: Pt): Pt => { const [c, s] = heading(-deg); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c] }
  const local = loop.map((c): Curve => c.kind === 'line' ? line(back(c.a), back(c.b))
    : { ...c, c: back(c.c), start: turn((c as Arc).start - deg) } as Arc)
  const [x0, y0, x1, y1] = boundsOf(local), w = x1 - x0, d = y1 - y0
  const r = arcs.length ? arcs[0].r : 0
  if (w < 1e-6 || d < 1e-6 || r > Math.min(w, d) / 2 + 1e-6) return
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-5
  for (const c of local) {
    if (c.kind === 'line') {
      const upright = near(c.a[0], c.b[0]) && (near(c.a[0], x0) || near(c.a[0], x1))
      const flat = near(c.a[1], c.b[1]) && (near(c.a[1], y0) || near(c.a[1], y1))
      if (!upright && !flat) return
    } else if (!near(c.r, r) || !(near(c.c[0], x0 + r) || near(c.c[0], x1 - r)) || !(near(c.c[1], y0 + r) || near(c.c[1], y1 - r))) return
  }
  // Same outline length and same area as the ideal shape: nothing missing, nothing doubled.
  const outline = loop.reduce((s, c) => s + lengthOf(c), 0)
  if (Math.abs(outline - 2 * (w + d) - (2 * Math.PI - 8) * r) > 1e-4) return
  if (Math.abs(Math.abs(loopArea(loop)) - w * d + (4 - Math.PI) * r * r) > 1e-4 * (w + d)) return
  const [c, s] = heading(deg), mx = (x0 + x1) / 2, my = (y0 + y1) / 2
  return { shape: 'rect', x: mx * c - my * s, y: mx * s + my * c, w, d, rotation: deg, radius: Math.min(r, w / 2, d / 2) }
}

/** Exact signed area of a closed loop, arcs included. Positive when it runs counterclockwise. */
export function loopArea(loop: Curve[]): number {
  let twice = 0
  for (const c of loop) {
    if (c.kind === 'line') twice += cross(c.a, c.b)
    else if (c.kind === 'circle') twice += 2 * Math.PI * c.r * c.r
    else {
      const a = heading(c.start), b = heading(c.start + c.sweep)
      twice += c.r * c.r * c.sweep * RAD + c.r * (c.c[0] * (b[1] - a[1]) - c.c[1] * (b[0] - a[0]))
    }
  }
  return twice / 2
}

/** The true outline of a feature, patterns included, so new sketches can snap to what is there. */
export function featureCurves(feature: Feature): Curve[] {
  return expand([feature]).flatMap(f => {
    const id = feature.id, at: Pt = [f.x, f.y], [c, s] = heading(f.rotation)
    const put = (x: number, y: number): Pt => [f.x + x * c - y * s, f.y + x * s + y * c]
    if (f.shape === 'circle') return [circle(at, f.w / 2, id)]
    if (f.shape === 'polygon') return outlinesOf(f).flatMap(({ points, curveLoop }) => {
      if (!curveLoop?.length) return ring(points.map(([x, y]) => put(x * f.w, y * f.d)), id)
      return curveLoop.map((k): Curve => {
        // The arcs of a spline keep saying that they belong together.
        const own = k.id?.includes('~') ? id + '.' + k.id : id
        if (k.kind === 'line') return line(put(...k.a), put(...k.b), own)
        if (k.kind === 'arc') return arc(put(...k.c), k.r, k.start + f.rotation, k.sweep, own)
        return circle(put(...k.c), k.r, own)
      })
    })
    const w = f.w / 2, d = f.d / 2, r = Math.max(0, Math.min(f.radius, w, d))
    if (r && Math.abs(w - r) < EPS && Math.abs(d - r) < EPS) return [circle(at, r, id)]
    const curves: Curve[] = []
    const side = (x0: number, y0: number, x1: number, y1: number) => {
      if (Math.hypot(x1 - x0, y1 - y0) > EPS) curves.push(line(put(x0, y0), put(x1, y1), id))
    }
    const bend = (x: number, y: number, start: number) => {
      const prev = curves.at(-1)
      if (!r) return
      // Two quarter turns with no side between them are one half turn: the end of a slot.
      if (prev?.kind === 'arc' && distance(prev.c, put(x, y)) < EPS) prev.sweep += 90
      else curves.push(arc(put(x, y), r, start + f.rotation, 90, id))
    }
    side(-w + r, -d, w - r, -d); bend(w - r, -d + r, -90)
    side(w, -d + r, w, d - r); bend(w - r, d - r, 0)
    side(w - r, d, -w + r, d); bend(-w + r, d - r, 90)
    side(-w, d - r, -w, -d + r); bend(-w + r, -d + r, 180)
    // On a wide slot the last bend and the first one never meet; on a tall one they do.
    const a = curves[0], z = curves.at(-1)!
    if (a.kind === 'arc' && z.kind === 'arc' && distance(a.c, z.c) < EPS && a !== z) { z.sweep += a.sweep; curves.shift() }
    return curves
  })
}
