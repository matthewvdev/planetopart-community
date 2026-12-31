/**
 * SPLINE and ELLIPSE of DXF files, and circles in blocks that are stretched, as the curves they are.
 *
 *   dxfCurve(entity, scale)    { parts, closed }, or a word that says why not. undefined for everything else
 *
 * A spline of the third degree or less without weights is cut into the cubic curves it consists of, which loses nothing.
 * Any other one is followed by cubics to 0.001 mm. piecesOf() in outlines.ts turns the parts into what a sketch holds.
 *
 * Pure functions, millimetres, in the coordinates of the entity: its place in the drawing is up to the caller.
 */
import { cubic, oval, straight, TAU, type Outline, type Part } from './outlines.ts'
import { add, cross, distance, dot, sub, type Pt } from './sketchTools.ts'
import { cubicAt, splineCubics, type Cubic } from './smooth.ts'
import type { Entity } from './dxfBlocks.ts'

/** mm. How closely cubics follow what is not made of cubics. */
const CLOSE = 0.001
/** x, y and the weight, both times the weight. */
type Pole = [number, number, number]
const mix = (a: Pole, b: Pole, t: number): Pole => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
]

/** The poles of the one polynomial that a spline is between knot i and the next one. */
function piece(poles: Pole[], knots: number[], degree: number, i: number): Pole[] {
  const [a, b] = [knots[i], knots[i + 1]]
  return Array.from({ length: degree + 1 }, (_, k) => {
    // De Boor's scheme with a different place in every round: its blossom.
    const d = poles.slice(i - degree, i + 1)
    for (let r = 1; r <= degree; r++)
      for (let j = degree; j >= r; j--) {
        const at = i - degree + j,
          [lo, hi] = [knots[at], knots[at + degree - r + 1]]
        d[j] = mix(d[j - 1], d[j], ((r <= degree - k ? a : b) - lo) / (hi - lo))
      }
    return d[degree]
  })
}
/** Where such a polynomial is at t, and how fast it goes there. */
function look(poles: Pole[], t: number): { p: Pt; v: Pt } {
  let list = poles
  while (list.length > 2) list = list.slice(1).map((q, i) => mix(list[i], q, t))
  const [a, b] = list,
    m = mix(a, b, t),
    n = poles.length - 1,
    p: Pt = [m[0] / m[2], m[1] / m[2]]
  return { p, v: [0, 1].map((k) => (n * (b[k] - a[k] - p[k] * (b[2] - a[2]))) / m[2]) as Pt }
}
/** Cubics along it, each of them setting off and arriving as fast as it does. */
function follow(poles: Pole[], s = 0, t = 1, depth = 0): Cubic[] {
  const [a, b] = [look(poles, s), look(poles, t)],
    c: Cubic = [a.p, add(a.p, a.v, (t - s) / 3), add(b.p, b.v, (s - t) / 3), b.p]
  const off = Math.max(
    ...[0.2, 0.4, 0.5, 0.6, 0.8].map((k) => {
      // Only the way across counts.
      const q = look(poles, s + (t - s) * k),
        w = sub(cubicAt(c, k), q.p),
        n = Math.hypot(...q.v)
      return n > 1e-12 ? Math.abs(cross(w, q.v)) / n + (dot(w, w) > 1 ? Math.hypot(...w) : 0) : Math.hypot(...w)
    }),
  )
  if (off <= CLOSE || depth > 9) return [c]
  const m = (s + t) / 2
  return [...follow(poles, s, m, depth + 1), ...follow(poles, m, t, depth + 1)]
}
function spline(e: Entity, scale: number): Outline | string {
  const all = (code: number) => e.tags.filter((t) => t[0] === code).map((t) => Number(t[1])),
    one = (code: number, other = 0) => all(code)[0] ?? other,
    places = (x: number, y: number): Pt[] => {
      const ys = all(y)
      return all(x).map((v, i) => [v * scale, ys[i] * scale])
    },
    flat = (code: number) => {
      const z = all(code)
      return !z.length || (Math.max(...z) - Math.min(...z)) * scale < 1e-5
    }
  const poles = places(10, 20),
    through = places(11, 21),
    knots = all(40),
    weights = all(41),
    degree = one(71, 3),
    flags = one(70)
  if (poles.length > 20_000 || through.length > 20_000) return 'Spline with too many points'
  if (!flat(30) || !flat(31)) return '3D spline'
  if (
    ![...poles, ...through].every((p) => p.every(Number.isFinite)) ||
    ![...knots, ...weights].every(Number.isFinite)
  )
    return 'Invalid spline'
  const outline = (parts: Part[]): Outline => {
    const [a, b] = [parts[0].a, parts.at(-1)!.b]
    return {
      parts,
      closed: distance(a, b) < 1e-5 * Math.max(1, scale) || !!(flags & 1 && distance(a, b) < 1e-2),
    }
  }
  const usable =
    Number.isInteger(degree) &&
    degree >= 1 &&
    degree <= 15 &&
    poles.length > degree &&
    knots.length === poles.length + degree + 1 &&
    knots.every((k, i) => !i || k >= knots[i - 1]) &&
    (!weights.length || (weights.length === poles.length && weights.every((w) => w > 0)))
  if (!usable) {
    // Some programs only say which points it goes through, and maybe how it sets off and arrives.
    if (through.length < 2) return 'Invalid spline'
    const ways = [places(12, 22)[0], places(13, 23)[0]].map((v) => (v && Math.hypot(...v) > 0 ? v : undefined)),
      closed = !!(flags & 1) || distance(through[0], through.at(-1)!) < 1e-6
    const list = splineCubics({ points: through, closed, start: ways[0], end: ways[1] })
    return list.length ? outline(list.map(cubic)) : 'Invalid spline'
  }
  const plain = !weights.length || weights.every((w) => Math.abs(w / weights[0] - 1) < 1e-12),
    rows = poles.map(([x, y], i): Pole => (plain ? [x, y, 1] : [x * weights[i], y * weights[i], weights[i]])),
    parts: Part[] = []
  for (let i = degree; i < poles.length; i++) {
    if (!(knots[i + 1] - knots[i] > 1e-12 * Math.max(1, Math.abs(knots[i])))) continue
    const own = piece(rows, knots, degree, i),
      [a, b, c, d] = own.map((q): Pt => [q[0] / q[2], q[1] / q[2]])
    if (!plain || degree > 3) parts.push(...follow(own).map(cubic))
    else if (degree === 1) parts.push(straight(a, b))
    else if (degree === 2) parts.push(cubic([a, add(a, sub(b, a), 2 / 3), add(c, sub(b, c), 2 / 3), c]))
    else parts.push(cubic([a, b, c, d]))
  }
  if (!parts.length || !parts.every((p) => [...p.a, ...p.b].every(Number.isFinite))) return 'Invalid spline'
  return outline(parts)
}
/** round: also circles and arcs, for blocks that are not as wide as they are high. */
export function dxfCurve(e: Entity, scale: number, round = false): Outline | string | undefined {
  const get = (code: number, other = 0) => Number(e.tags.find((t) => t[0] === code)?.[1] ?? other),
    c: Pt = [get(10) * scale, get(20) * scale]
  if (e.kind === 'SPLINE') return spline(e, scale)
  if (e.kind === 'ELLIPSE') {
    const u: Pt = [get(11) * scale, get(21) * scale],
      // Seen from below it turns the other way.
      ratio = get(40) * (get(230, 1) < 0 ? -1 : 1),
      [from, to] = [get(41), get(42, TAU)],
      full = Math.abs(Math.abs(to - from) - TAU) < 1e-6,
      sweep = full ? TAU : (((to - from) % TAU) + TAU) % TAU
    if (![...c, ...u, ratio, from, to].every(Number.isFinite) || !(Math.hypot(...u) > 0) || !ratio || !sweep)
      return 'Invalid ellipse'
    return { parts: [oval(c, u, [-u[1] * ratio, u[0] * ratio], from, from + sweep)], closed: full }
  }
  if (!round || (e.kind !== 'CIRCLE' && e.kind !== 'ARC')) return
  const r = get(40) * scale,
    // Circles and arcs seen from below are written down from there.
    side = get(230, 1) < 0 ? -1 : 1,
    from = (get(50) * TAU) / 360,
    sweep = e.kind === 'CIRCLE' ? TAU : ((((get(51) - get(50)) % 360) + 360) % 360) * (TAU / 360)
  if (![...c, r, from, sweep].every(Number.isFinite) || !(r > 0) || !sweep)
    return e.kind === 'ARC' ? 'Empty arc' : 'Invalid circle'
  return {
    parts: [
      oval(
        [side * c[0], c[1]],
        [side * r, 0],
        [0, r],
        e.kind === 'CIRCLE' ? 0 : from,
        (e.kind === 'CIRCLE' ? 0 : from) + sweep,
      ),
    ],
    closed: e.kind === 'CIRCLE',
  }
}
