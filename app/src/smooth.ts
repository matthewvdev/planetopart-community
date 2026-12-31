/**
 * Curves that are neither straight nor round: splines through points, ellipses, and the Bézier curves of SVG files.
 *
 * The sketch keeps the few points a person placed. Everything that works with curves gets a chain of arcs that run
 * smoothly into each other and are never more than 0.005 mm off. So areas, snapping, offsets, crossings, DXF and the
 * display need to know nothing about splines. The arcs of a chain carry the name of their curve: 's4~0a', 's4~0b',
 * 's4~1a' and so on. a and b are the two halves of one step. Where one step ends and the next begins, the chain lies
 * exactly on the true curve, and STEP builds the one smooth curve again from those points.
 *
 *   splineArcs({ points, closed }, 's4')      a spline through points, as a chain
 *   ellipseArcs(center, tip, other, 'e2')     an ellipse
 *   bezierArcs(cubics, 'b1')                  Bézier curves that follow each other
 *   ownerOf('s4~3a')                          's4'
 *   runs(loop)                                a loop with its chains gathered: what STEP and an editor want
 *   refit(run)                                the few points that give the same curve again
 *   polesOf(path)                             the same spline as poles and knots, for OpenCascade
 *
 * Pure functions, millimetres and degrees.
 */
import {
  add,
  angleOf,
  arcFrom,
  circle,
  cross,
  distance,
  dot,
  endOf,
  heading,
  lengthOf,
  line,
  nearest,
  pointAt,
  reverse,
  startOf,
  sub,
  tangentAt,
  type Curve,
  type Pt,
} from './sketchTools.ts'

/** mm. No arc of a chain is further than this from the true curve. */
export const FINE = 0.005
export type Cubic = [Pt, Pt, Pt, Pt]
/** A spline through points. start and end say which way it goes there. Left out, it ends without a bend. */
export interface Path {
  points: Pt[]
  closed?: boolean
  start?: Pt
  end?: Pt
  /**
   * How far the parameter runs from each point to the next. Left out, by the square root of their distance: the curve
   * stays close to its points and makes no small loops, which suits points placed by hand. The true length of the
   * curve between them gives a curve back from points that were taken from it.
   */
  long?: number[]
  /** How fast it goes at the start and at the end, as a share of the usual: straight to the next point in time. */
  pull?: [number, number]
}
/** A stretch of a curve: where it is at t from 0 to 1, and which way it goes there. */
interface Span {
  at: (t: number) => Pt
  way: (t: number) => Pt
}

const unit = (v: Pt): Pt => {
  const n = Math.hypot(v[0], v[1]) || 1
  return [v[0] / n, v[1] / n]
}
const back = (v: Pt): Pt => [-v[0], -v[1]]

// ---------------------------------------------------------------- names

/** The curve a piece of a chain belongs to. Other names stay what they are. */
export const ownerOf = (id = '') => {
  const k = id.indexOf('~')
  return k < 0 ? id : id.slice(0, k)
}
export const inChain = (id = '') => id.includes('~')
/** Which step of the chain it is, and which half. */
const stepOf = (id = '') => {
  const m = /~(\d+)([ab]?)$/.exec(id)
  return m && { n: +m[1], half: m[2] }
}

// ---------------------------------------------------------------- splines

/** The slopes at all points of a cubic spline whose curvature runs on without a jump. */
function slopes({ points: p, closed, start, end, long, pull }: Path): { h: number[]; m: Pt[] } {
  const n = closed ? p.length : p.length - 1,
    at = (i: number) => p[i % p.length],
    h = long ?? Array.from({ length: n }, (_, i) => Math.sqrt(distance(at(i), at(i + 1)))),
    rise = (i: number): Pt => [(at(i + 1)[0] - at(i)[0]) / h[i], (at(i + 1)[1] - at(i)[1]) / h[i]],
    size = closed ? n : n + 1
  // Rows of a band matrix: below, on and above the diagonal, and what they have to add up to.
  const lo = new Float64Array(size),
    di = new Float64Array(size),
    up = new Float64Array(size),
    to: Pt[] = []
  for (let i = 0; i < size; i++) {
    if (!closed && (i === 0 || i === n)) {
      const way = i ? end : start,
        r = rise(i ? n - 1 : 0)
      di[i] = way ? 1 : 2
      if (!way) i ? (lo[i] = 1) : (up[i] = 1)
      const k = Math.hypot(...r) * (pull?.[i ? 1 : 0] ?? 1)
      to.push(way ? [unit(way)[0] * k, unit(way)[1] * k] : [3 * r[0], 3 * r[1]])
      continue
    }
    const a = h[(i + n - 1) % n],
      b = h[i],
      r = rise((i + n - 1) % n),
      s = rise(i)
    lo[i] = b
    di[i] = 2 * (a + b)
    up[i] = a
    to.push([3 * (b * r[0] + a * s[0]), 3 * (b * r[1] + a * s[1])])
  }
  const solve = (di: Float64Array, right: Pt[]): Pt[] => {
    const u = new Float64Array(size),
      v: Pt[] = []
    for (let i = 0; i < size; i++) {
      const w = di[i] - (i ? lo[i] * u[i - 1] : 0)
      u[i] = i < size - 1 ? up[i] / w : 0
      v.push([0, 1].map((k) => (right[i][k] - (i ? lo[i] * v[i - 1][k] : 0)) / w) as Pt)
    }
    for (let i = size - 2; i >= 0; i--) v[i] = [v[i][0] - u[i] * v[i + 1][0], v[i][1] - u[i] * v[i + 1][1]]
    return v
  }
  if (!closed) return { h, m: solve(di, to) }
  // A closed curve ties the last row to the first one. Solve without that tie, then correct for it.
  const g = -di[0],
    [corner, other] = [lo[0], up[size - 1]],
    d = Float64Array.from(di)
  d[0] -= g
  d[size - 1] -= (corner * other) / g
  const x = solve(d, to),
    z = solve(
      d,
      Array.from({ length: size }, (_, i): Pt => [i === 0 ? g : i === size - 1 ? other : 0, 0]),
    )
  const k = (i: 0 | 1) =>
    (x[0][i] + (corner * x[size - 1][i]) / g) / (1 + z[0][0] + (corner * z[size - 1][0]) / g)
  const [kx, ky] = [k(0), k(1)]
  return { h, m: x.map((v, i): Pt => [v[0] - kx * z[i][0], v[1] - ky * z[i][0]]) }
}
/** Points that lie on each other say nothing about the curve between them. */
export function distinct(points: Pt[], closed = false, gap = 1e-6): Pt[] {
  const out = points.filter((p, i) => !i || distance(p, points[i - 1]) > gap)
  while (closed && out.length > 1 && distance(out[0], out.at(-1)!) <= gap) out.pop()
  return out
}
const tidy = (path: Path): Path => {
  const points = distinct(path.points, path.closed),
    closed = !!path.closed && points.length > 2,
    fits = path.long?.length === points.length - (closed ? 0 : 1)
  return { ...path, points, closed, long: fits ? path.long : undefined }
}
export function splineCubics(path: Path): Cubic[] {
  const s = tidy(path),
    p = s.points
  if (p.length < 2) return []
  const { h, m } = slopes(s)
  return h.map((k, i): Cubic => {
    const a = p[i],
      b = p[(i + 1) % p.length]
    return [a, add(a, m[i], k / 3), add(b, m[(i + 1) % m.length], -k / 3), b]
  })
}
/** The same curve as poles and knots of a cubic B-spline, clamped at both ends. */
export function polesOf(path: Path): { poles: Pt[]; knots: number[]; mults: number[] } | undefined {
  const s = tidy(path),
    list = splineCubics(s)
  if (!list.length) return
  const { h } = slopes(s),
    knots = [0]
  for (const k of h) knots.push(knots.at(-1)! + k)
  const poles: Pt[] = [list[0][0]]
  // Carry the first leg of every stretch back by its neighbour's share. That is where the pole lies.
  list.forEach((c, i) => poles.push(add(c[1], sub(c[1], c[2]), i ? h[i - 1] / h[i] : 0)))
  poles.push(list.at(-1)![2], list.at(-1)![3])
  return { poles, knots, mults: knots.map((_, i) => (i === 0 || i === knots.length - 1 ? 4 : 1)) }
}

// ---------------------------------------------------------------- from curves to arcs

const cubicSpan = ([a, b, c, d]: Cubic): Span => ({
  at: (t) => {
    const s = 1 - t
    return [0, 1].map(
      (k) => s * s * s * a[k] + 3 * s * s * t * b[k] + 3 * s * t * t * c[k] + t * t * t * d[k],
    ) as Pt
  },
  way: (t) => {
    const s = 1 - t,
      v = [0, 1].map((k) => s * s * (b[k] - a[k]) + 2 * s * t * (c[k] - b[k]) + t * t * (d[k] - c[k])) as Pt,
      size = Math.max(distance(a, b), distance(b, c), distance(c, d))
    if (Math.hypot(...v) > 1e-9 * size) return unit(v)
    // Handles that sit on their point: the curve sets off towards the next one.
    const next = t < 0.5 ? [b, c, d].find((p) => distance(p, a) > 1e-9 * size) : undefined
    const last = [c, b, a].find((p) => distance(p, d) > 1e-9 * size)
    return next ? unit(sub(next, a)) : last ? unit(sub(d, last)) : [1, 0]
  },
})
/** Two arcs that leave a along u, arrive at b along v, and run smoothly into each other. */
function twoArcs(a: Pt, u: Pt, b: Pt, v: Pt): Curve[] {
  const w = sub(b, a),
    along = dot(w, add(u, v)),
    room = along + Math.sqrt(Math.max(0, along * along + 2 * (1 - dot(u, v)) * dot(w, w)))
  if (!(room > 1e-9 * Math.hypot(...w))) return [line(a, b)]
  const d = dot(w, w) / room,
    joint: Pt = [(a[0] + b[0] + d * (u[0] - v[0])) / 2, (a[1] + b[1] + d * (u[1] - v[1])) / 2]
  if (distance(a, joint) < 1e-9 || distance(joint, b) < 1e-9) return [arcFrom(a, u, b)]
  const pair = [arcFrom(a, u, joint), reverse(arcFrom(b, back(v), joint))]
  // Where a curve turns on its heel there is no arc to draw.
  if (pair.some((c) => c.kind === 'arc' && c.r < 5e-6) || pair.every((c) => c.kind === 'line'))
    return [line(a, b)]
  // And one with its center kilometers away is a line for all anyone can tell.
  return pair.map((c) => (c.kind === 'arc' && c.r > 5e6 ? line(startOf(c), endOf(c)) : c))
}
/**
 * How long a step may be, turned around: steps per millimetre. Two arcs miss a curve by its change of curvature times
 * their length cubed, over about 300. A smooth curve through the ends and middles of the steps misses it by 5/384 of the
 * curvature cubed times half the length to the fourth. Both have to stay small.
 */
const pace = (bend: number, change: number, tol: number) =>
  Math.max(Math.cbrt(change / (200 * tol)), Math.abs(bend) ** 0.75 / (700 * tol) ** 0.25)
const TESTS = [0.13, 0.27, 0.41, 0.5, 0.59, 0.73, 0.87]
/** Steps of about the same error, as few as the tolerance allows. */
function steps(span: Span, tol: number): Curve[][] {
  const N = 48,
    at = Array.from({ length: N + 1 }, (_, i) => span.at(i / N)),
    way = Array.from({ length: N + 1 }, (_, i) => span.way(i / N)),
    long = Array.from({ length: N }, (_, i) => Math.max(distance(at[i], at[i + 1]), 1e-12)),
    bend = long.map((l, i) => Math.atan2(cross(way[i], way[i + 1]), dot(way[i], way[i + 1])) / l)
  if (long.reduce((s, l) => s + l, 0) < 1e-6) return []
  const sum = [0]
  for (let i = 0; i < N; i++) {
    const [p, q] = [Math.max(0, i - 1), Math.min(N - 1, i + 1)]
    let l = 0
    for (let k = p; k < q; k++) l += (long[k] + long[k + 1]) / 2
    sum.push(sum[i] + (pace(bend[i], Math.abs(bend[q] - bend[p]) / l, tol) + 1e-9) * long[i])
  }
  const total = sum[N],
    n = Math.min(256, Math.max(1, Math.ceil(total - 1e-3)))
  const where = (w: number) => {
    let i = 0
    while (i < N - 1 && sum[i + 1] < w) i++
    return (i + (w - sum[i]) / (sum[i + 1] - sum[i])) / N
  }
  const step = (s: number, t: number, depth = 0): Curve[][] => {
    const arcs = twoArcs(span.at(s), span.way(s), span.at(t), span.way(t))
    const fits = TESTS.every((k) => {
      const p = span.at(s + (t - s) * k)
      return arcs.some((c) => nearest(c, p).d <= tol)
    })
    return fits || depth > 7 ? [arcs] : [...step(s, (s + t) / 2, depth + 1), ...step((s + t) / 2, t, depth + 1)]
  }
  const cuts = Array.from({ length: n + 1 }, (_, i) => (i === 0 ? 0 : i === n ? 1 : where((total * i) / n)))
  return cuts.slice(1).flatMap((t, i) => step(cuts[i], t))
}
function chain(spans: Span[], name: string, tol: number): Curve[] {
  return spans
    .flatMap((s) => steps(s, tol))
    .flatMap((arcs, i) => arcs.map((c, k) => ({ ...c, id: name + '~' + i + (arcs.length > 1 ? 'ab'[k] : '') })))
}
export const bezierArcs = (list: Cubic[], name: string, tol = FINE) => chain(list.map(cubicSpan), name, tol)
export const splineArcs = (path: Path, name: string, tol = FINE) => bezierArcs(splineCubics(path), name, tol)
/** How far around an ellipse a point is, as its drawing in a circle has it: 0 at the tip, 90 across. Degrees, 0 to 360. */
export function aroundEllipse(c: Pt, tip: Pt, other: number, p: Pt): number {
  const u = sub(tip, c),
    n = Math.hypot(...u),
    w = sub(p, c)
  return ((Math.atan2(cross(u, w) / n / other, dot(u, w) / n / n) * 180) / Math.PI + 360) % 360
}
/** And back: the point there, and which way the ellipse goes on. */
export function onEllipse(c: Pt, tip: Pt, other: number, deg: number): { p: Pt; way: Pt } {
  const u = sub(tip, c),
    n = Math.hypot(...u),
    v: Pt = [(-u[1] / n) * other, (u[0] / n) * other],
    [x, y] = heading(deg)
  return {
    p: [c[0] + u[0] * x + v[0] * y, c[1] + u[1] * x + v[1] * y],
    way: unit([v[0] * x - u[0] * y, v[1] * x - u[1] * y]),
  }
}
/** Counterclockwise from tip, or between two points on it. other: half the width across. */
export function ellipseArcs(c: Pt, tip: Pt, other: number, name: string, ends?: [Pt, Pt], tol = FINE): Curve[] {
  const n = distance(tip, c)
  if (!(n > 0) || !(other > 0)) return []
  if (Math.abs(n - other) < 1e-9 && !ends) return [circle(c, n, name + '~0')]
  const from = ends ? aroundEllipse(c, tip, other, ends[0]) : 0,
    sweep = ends ? (aroundEllipse(c, tip, other, ends[1]) - from + 720) % 360 || 360 : 360,
    // Cut at the four tips, where the bend is strongest and weakest, unless one is right beside an end.
    cuts = [
      from,
      ...[90, 180, 270, 360, 450, 540, 630].filter((d) => d > from + 2 && d < from + sweep - 2),
      from + sweep,
    ]
  const spans = cuts.slice(1).map((to, i): Span => {
    const at = (t: number) => onEllipse(c, tip, other, cuts[i] + (to - cuts[i]) * t)
    return { at: (t) => at(t).p, way: (t) => at(t).way }
  })
  return chain(spans, name, tol)
}

/** A curve as a drawing file has it. other: half the width of an ellipse. ends: from the first counterclockwise to the second. */
export type Piece =
  Curve | { kind: 'bezier'; p: Cubic } | { kind: 'ellipse'; c: Pt; tip: Pt; other: number; ends?: [Pt, Pt] }
/** The spline that is this Bézier curve: through its two ends, with the way and the speed its handles give. */
export function bezierPath([a, b, c, d]: Cubic): Path {
  const n = distance(a, d),
    // A handle that sits on its point leaves no speed there. It points to the next one, a hair long.
    way = (v: Pt, w: Pt): Pt => (Math.hypot(...v) > 1e-9 * n ? v : w),
    pull = (v: Pt) => Math.max(1e-5, (3 * Math.hypot(...v)) / n)
  return {
    points: [a, d],
    start: way(sub(b, a), sub(c, a)),
    end: way(sub(d, c), sub(d, b)),
    pull: [pull(sub(b, a)), pull(sub(d, c))],
  }
}
/** A piece as arcs, for a preview or to find areas without a sketch. */
export const pieceCurves = (c: Piece, name: string): Curve[] =>
  c.kind === 'bezier'
    ? bezierArcs([c.p], name)
    : c.kind === 'ellipse'
      ? ellipseArcs(c.c, c.tip, c.other, name, c.ends)
      : [{ ...c, id: name }]

// ---------------------------------------------------------------- and back

/** A stretch of a loop that is one smooth curve. */
export interface Run {
  name: string
  curves: Curve[]
  /** Points that lie on the true curve, from the first to the last, and the length of the curve from each to the next. */
  points: Pt[]
  long: number[]
  start: Pt
  end: Pt
  closed: boolean
}
export const isRun = (c: Curve | Run): c is Run => 'curves' in c
/** Whether b goes on where a stops, on the same curve. */
function goesOn(a: Curve, b: Curve): boolean {
  if (!inChain(a.id) || a.kind === 'circle' || b.kind === 'circle' || ownerOf(a.id) !== ownerOf(b.id))
    return false
  const [u, v] = [tangentAt(a, 1), tangentAt(b, 0)]
  return distance(endOf(a), startOf(b)) < 2e-3 && dot(u, v) > 0 && Math.abs(cross(u, v)) < 5e-3
}
/** A loop that does not begin in the middle of a smooth curve. */
export function whole(loop: Curve[]): Curve[] {
  const i = loop.findIndex((c, i) => !goesOn(loop.at(i - 1)!, c))
  return i > 0 ? [...loop.slice(i), ...loop.slice(0, i)] : loop
}
/** Gather the chains of a loop or of an open path. What is alone, or straight, or round, stays as it is. */
export function runs(list: Curve[], closed = true): (Curve | Run)[] {
  if (!list.length) return []
  const next = (i: number) => (i + 1) % list.length
  let first = closed ? list.findIndex((c, i) => !goesOn(list.at(i - 1)!, c)) : 0
  const whole = first < 0
  if (whole)
    // One curve all around. Begin where it is exact.
    first = Math.max(
      0,
      list.findIndex((c, i) => !halves(list.at(i - 1)!, c)),
    )
  const out: (Curve | Run)[] = []
  for (let k = 0; k < list.length;) {
    const group = [list[(first + k) % list.length]]
    let i = (first + k) % list.length
    while (k + group.length < list.length && goesOn(list[i], list[next(i)])) {
      i = next(i)
      group.push(list[i])
    }
    k += group.length
    if (group.length < 2) {
      out.push(group[0])
      continue
    }
    const points = [startOf(group[0])],
      long: number[] = []
    let l = 0
    group.forEach((c, j) => {
      l += lengthOf(c)
      if (j < group.length - 1 && halves(c, group[j + 1])) return
      points.push(endOf(c))
      long.push(l)
      l = 0
    })
    out.push({
      name: ownerOf(group[0].id),
      curves: group,
      points: whole ? points.slice(0, -1) : points,
      long,
      start: tangentAt(group[0], 0),
      end: tangentAt(group.at(-1)!, 1),
      closed: whole,
    })
  }
  return out
}
/** The two halves of one step. Where they meet, the chain can be off by its tolerance. */
function halves(a: Curve, b: Curve): boolean {
  const [p, q] = [stepOf(a.id), stepOf(b.id)]
  return !!p && !!q && p.n === q.n && p.half !== q.half
}
/** The run as a spline through all the points that are known to be on it. */
export const pathOf = ({ points, long, start, end, closed }: Run): Path =>
  closed ? { points, long, closed } : { points, long, start, end, pull: evenly(points, long) }
/** The true length as the parameter means that the curve goes everywhere at speed one, also at its ends. */
const evenly = (p: Pt[], long: number[]): [number, number] => [
  long[0] / distance(p[0], p[1]),
  long.at(-1)! / distance(p.at(-2)!, p.at(-1)!),
]
/**
 * The same with a point in the middle of every step. The directions at both ends of a step say where it is. For curves
 * that are only known by their arcs, such as an outline moved outwards.
 */
export function densePath(run: Run): Path {
  const { points, long, start, end, closed } = run,
    n = long.length,
    ways = [start]
  run.curves.forEach((c, i) => {
    const next = run.curves[i + 1]
    if (next && !halves(c, next)) ways.push(tangentAt(c, 1))
  })
  ways.push(end)
  const p: Pt[] = [],
    l: number[] = []
  for (let i = 0; i < n; i++) {
    const [a, b] = [points[i], points[(i + 1) % points.length]],
      [u, v] = [ways[i], ways[i + 1]],
      // The handles that make a circle out of this turn.
      reach = distance(a, b) / 3 / Math.cos((turnBetween(u, v) * Math.PI) / 720) ** 2
    p.push(a, [
      (a[0] + b[0]) / 2 + (3 / 8) * reach * (u[0] - v[0]),
      (a[1] + b[1]) / 2 + (3 / 8) * reach * (u[1] - v[1]),
    ])
    l.push(long[i] / 2, long[i] / 2)
  }
  if (!closed) p.push(points.at(-1)!)
  return closed ? { points: p, long: l, closed } : { points: p, long: l, start, end, pull: evenly(p, l) }
}
/** Where a cubic is at t, and how fast it goes there. */
export const cubicAt = (c: Cubic, t: number): Pt => cubicSpan(c).at(t)
export function speedAt([a, b, c, d]: Cubic, t: number): Pt {
  const s = 1 - t
  return [0, 1].map(
    (k) => 3 * (s * s * (b[k] - a[k]) + 2 * s * t * (c[k] - b[k]) + t * t * (d[k] - c[k])),
  ) as Pt
}
/** Few points that give the same curve again, no more than tol off, for what an offset or a cut leaves of a curve. */
export function refit(run: Run, tol = 2 * FINE): Path {
  const all = densePath(run),
    n = all.long!.length,
    ends = [0]
  for (const l of all.long!) ends.push(ends.at(-1)! + l)
  // Places along the run to compare: how far along, and where.
  const tests: { l: number; p: Pt }[] = []
  let gone = 0
  for (const c of run.curves) {
    const l = lengthOf(c)
    for (const t of [0.3, 0.7, 1]) tests.push({ l: gone + l * t, p: pointAt(c, t) })
    gone += l
  }
  // One stretch to begin with, or four when it comes back to where it began.
  const first = Math.min(n, run.closed || distance(all.points[0], all.points.at(-1)!) < 0.01 ? 4 : 1)
  let picks = Array.from({ length: first + 1 }, (_, i) => Math.round((i * n) / first))
  for (;;) {
    const points = (run.closed ? picks.slice(0, -1) : picks).map((i) => all.points[i]),
      long = picks.slice(1).map((e, i) => ends[e] - ends[picks[i]]),
      path: Path = run.closed
        ? { points, long, closed: true }
        : { points, long, start: run.start, end: run.end, pull: evenly(points, long) },
      list = splineCubics(path),
      wrong = new Set<number>()
    for (const { l, p } of tests) {
      let i = 0
      while (i < long.length - 1 && ends[picks[i + 1]] < l) i++
      if (wrong.has(i)) continue
      // The parameter is the length, so the place to look at is known. Only the way across counts.
      const t = (l - ends[picks[i]]) / long[i],
        v = speedAt(list[i], t),
        w = sub(p, cubicAt(list[i], t))
      if (Math.abs(cross(v, w)) / Math.hypot(...v) > tol) wrong.add(i)
    }
    const more = [...wrong].flatMap((i) =>
      picks[i + 1] - picks[i] > 1 ? [(picks[i] + picks[i + 1]) >> 1] : [],
    )
    if (!more.length) return path
    picks = [...picks, ...more].sort((a, b) => a - b)
  }
}
/** Where a spline comes closest to p while going about that way: which stretch, and how far along it. */
export function placeOn(list: Cubic[], p: Pt, way?: Pt): { i: number; t: number; d: number } {
  let best = { i: 0, t: 0, d: Infinity }
  const off = (c: Cubic, t: number) => distance(cubicAt(c, t), p)
  list.forEach((c, i) => {
    for (let k = 0; k < 32; k++) {
      let [lo, hi] = [Math.max(0, (k - 1) / 31), Math.min(1, (k + 1) / 31)]
      if (off(c, k / 31) > Math.min(off(c, lo), off(c, hi)) + 1e-12) continue
      for (let n = 0; n < 60; n++) {
        const [s, t] = [lo + (hi - lo) * 0.382, lo + (hi - lo) * 0.618]
        if (off(c, s) < off(c, t)) hi = t
        else lo = s
      }
      const t = (lo + hi) / 2,
        d = off(c, t),
        v = way && unit(speedAt(c, t))
      // Where a curve crosses itself, the direction says which of the two is meant.
      if (d < best.d - 1e-9 && (!v || dot(v, way!) > 0.9)) best = { i, t, d }
    }
  })
  return best
}

/** A place on a spline: which stretch, how far along it, and the point there. */
export interface Place {
  i: number
  t: number
  p: Pt
}
/**
 * The part of a spline between two places on it, as a spline of its own. It is the same curve to the last digit: it runs
 * through the same points, and at a cut it has the direction and the speed the whole one has there. On a closed one the
 * part can run over the place where it was begun. from and to left out: up to the end there.
 */
export function cutPath(path: Path, from?: Place, to?: Place): Path {
  const whole = tidy(path),
    list = splineCubics(whole),
    { h } = slopes(whole),
    p = whole.points,
    n = list.length,
    a = from ?? { i: 0, t: 0, p: p[0] },
    b = to ?? { i: n - 1, t: 1, p: p.at(-1)! }
  if (!from && !to) return whole
  const stop = b.i + (b.i < a.i || (b.i === a.i && b.t <= a.t) ? n : 0),
    points = [a.p]
  for (let k = a.i + 1; k <= stop; k++) points.push(p[k % p.length])
  points.push(b.p)
  // What is left of the first stretch and of the last one.
  const long = points.slice(1).map((_, k) => {
    const i = a.i + k
    return h[i % n] * ((i === stop ? b.t : 1) - (k ? 0 : a.t))
  })
  const end = (at: Place, chord: Pt, span: number) => {
    const v = speedAt(list[at.i], at.t)
    return { way: unit(v), pull: ((Math.hypot(...v) / h[at.i]) * span) / Math.hypot(...chord) }
  }
  const first = end(a, sub(points[1], points[0]), long[0]),
    last = end(b, sub(points.at(-1)!, points.at(-2)!), long.at(-1)!)
  // An end without a direction of its own stays free.
  return {
    points,
    long,
    start: from || whole.start ? first.way : undefined,
    end: to || whole.end ? last.way : undefined,
    pull: [from || whole.start ? first.pull : 1, to || whole.end ? last.pull : 1],
  }
}
/** Where a true curve meets a line, an arc or a circle, close to t. The arcs that stand for it are so near that a few straight steps get there. */
export function crossing(t: number, step: number, at: (t: number) => Pt, by: Curve): number | undefined {
  const off = (t: number) => {
      const q = at(t)
      return by.kind === 'line' ? cross(tangentAt(by, 0), sub(q, by.a)) : distance(q, by.c) - by.r
    },
    reach = step * 100
  for (let k = 0; k < 30; k++) {
    const gap = off(t)
    if (Math.abs(gap) < 1e-12) return t
    const move = (gap * 2 * step) / (off(t + step) - off(t - step))
    if (!(Math.abs(move) < reach)) return
    t -= move
    step = Math.max(1e-7, Math.min(step, Math.abs(move)))
  }
  return Math.abs(off(t)) < 1e-9 ? t : undefined
}

/** The ellipse that points are on, none of them further off than tol. undefined when there is none. */
export function ellipseOf(run: Pick<Run, 'points'>, tol = 1e-5): { c: Pt; tip: Pt; other: number } | undefined {
  const box = run.points,
    mx = box.reduce((s, p) => s + p[0], 0) / box.length,
    my = box.reduce((s, p) => s + p[1], 0) / box.length,
    size = Math.max(...box.map((p) => Math.hypot(p[0] - mx, p[1] - my)))
  // a x² + b xy + c y² + d x + e y = 1, in units of its own size. Least squares over all points.
  const A = Array.from({ length: 5 }, () => new Float64Array(6))
  for (const [px, py] of box) {
    const x = (px - mx) / size,
      y = (py - my) / size,
      row = [x * x, x * y, y * y, x, y, 1]
    for (let i = 0; i < 5; i++) for (let j = 0; j < 6; j++) A[i][j] += row[i] * row[j]
  }
  for (let i = 0; i < 5; i++) {
    let p = i
    for (let k = i + 1; k < 5; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k
    if (Math.abs(A[p][i]) < 1e-9) return
    ;[A[i], A[p]] = [A[p], A[i]]
    for (let k = 0; k < 5; k++)
      if (k !== i) {
        const f = A[k][i] / A[i][i]
        for (let j = i; j < 6; j++) A[k][j] -= f * A[i][j]
      }
  }
  const [a, b, c, d, e] = A.map((r, i) => r[5] / r[i]),
    det = 4 * a * c - b * b
  if (!(det > 1e-12)) return
  const x = (b * e - 2 * c * d) / det,
    y = (b * d - 2 * a * e) / det,
    k = 1 + a * x * x + b * x * y + c * y * y,
    angle = Math.abs(b) < 1e-12 ? (a <= c ? 0 : Math.PI / 2) : Math.atan2(c - a - Math.hypot(a - c, b), b),
    mean = (a + c) / 2,
    half = Math.hypot(a - c, b) / 2,
    long = Math.sqrt(k / (mean - half)) * size,
    other = Math.sqrt(k / (mean + half)) * size
  if (!Number.isFinite(long) || !Number.isFinite(other)) return
  const center: Pt = [mx + x * size, my + y * size],
    u: Pt = [Math.cos(angle), Math.sin(angle)]
  for (const p of box) {
    const w = sub(p, center),
      r = Math.hypot(dot(w, u) / long, cross(u, w) / other)
    if (Math.abs(r - 1) * other > tol) return
  }
  return { c: center, tip: add(center, u, long), other }
}
// ---------------------------------------------------------------- for the exact solid

/** The splines behind the arcs of an outline, by the name the arcs carry. In the same coordinates as the outline. */
export type Splines = Record<string, Path>
export type Edge =
  | Curve
  | { kind: 'spline'; poles: Pt[]; knots: number[]; mults: number[] }
  /** All around, or from a to b, seen from above counterclockwise unless it says back. */
  | { kind: 'ellipse'; c: Pt; tip: Pt; other: number; from?: number; to?: number; back?: boolean }
const good = (v: unknown, n: number): v is Pt =>
  Array.isArray(v) && v.length === n && v.every((k) => Number.isFinite(k) && Math.abs(k) <= 1e6)
/** Whether splines from a file can be trusted. */
export function validSplines(v: unknown): v is Splines {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length > 2000) return false
  return Object.entries(v).every(([k, path]: [string, Path]) => {
    if (!/^[a-zA-Z][\w.-]{0,63}$/.test(k) || !path || !Array.isArray(path.points)) return false
    const n = path.points.length,
      { long, start, end, pull, closed } = path
    return (
      n >= 2 &&
      n <= 1000 &&
      path.points.every((p) => good(p, 2)) &&
      (closed === undefined || typeof closed === 'boolean') &&
      (long === undefined || (good(long, n - (closed ? 0 : 1)) && (long as number[]).every((l) => l > 0))) &&
      [start, end, pull].every((w) => w === undefined || (good(w, 2) && Math.hypot(...w) > 0))
    )
  })
}
/** The same splines somewhere else, for an outline that is moved or turned over. turn: what happens to a direction. */
export const mapSplines = (s: Splines, at: (p: Pt) => Pt, turn: (v: Pt) => Pt = (v) => v): Splines =>
  Object.fromEntries(
    Object.entries(s).map(([k, p]) => [
      k,
      {
        ...p,
        points: p.points.map(at),
        ...(p.start ? { start: turn(p.start) } : {}),
        ...(p.end ? { end: turn(p.end) } : {}),
      },
    ]),
  )
/** The true curve behind a run, going the same way. u runs along it. */
interface True {
  at: (u: number) => Pt
  /** Where the run begins and ends on it, and whether that is an end of the curve itself. */
  ends: { u: number; own: boolean }[]
  step: number
  edge: (a: { u: number; p: Pt }, b: { u: number; p: Pt }) => Edge
}
const turnedAround = ({ points, long, start, end, pull, closed }: Path): Path => ({
  points: points.slice().reverse(),
  closed,
  // On a closed one the stretch from the last point to the first stays the last.
  long: long && (closed ? [...long.slice(0, -1).reverse(), long.at(-1)!] : long.slice().reverse()),
  start: end && back(end),
  end: start && back(start),
  pull: pull && [pull[1], pull[0]],
})
function splineBehind(run: Run, known: Path): True | undefined {
  for (const path of [tidy(known), tidy(turnedAround(known))]) {
    const list = splineCubics(path),
      n = list.length,
      last = run.closed ? run.points.length - 1 : run.points.length
    const near = (p: Pt, way?: Pt) => {
      const { i, t, d } = placeOn(list, p, way)
      return { u: i + t, d }
    }
    // It has to be the curve these arcs were made from, and go the same way.
    const ends = [
        near(run.points[0], run.start),
        near(run.closed ? run.points[0] : run.points.at(-1)!, run.end),
      ],
      some = [0.25, 0.5, 0.75].map((k) => run.points[Math.round(k * (last - 1))])
    if ([...ends, ...some.map((p) => near(p))].some((k) => !(k.d < 1.5 * FINE))) continue
    // Between the same two places a closed curve can go both ways around. Its length tells.
    const whole = run.closed && path.closed
    const at = (u: number) => {
      const w = path.closed ? ((u % n) + n) % n : Math.max(0, Math.min(n, u)),
        i = Math.min(n - 1, Math.floor(w))
      return cubicAt(list[i], w - i)
    }
    return {
      at,
      step: 0.001,
      ends: ends.map(({ u }) => {
        const own = !path.closed && Math.min(u, n - u) < 1e-6
        return { u: own ? Math.round(u / n) * n : u, own }
      }),
      edge: (a, b) => {
        const place = ({ u, p }: { u: number; p: Pt }) => {
          const i = Math.min(n - 1, Math.floor(u))
          return { i, t: u - i, p }
        }
        const cut = whole
          ? path
          : cutPath(
              path,
              a.u || path.closed ? place(a) : undefined,
              b.u < n || path.closed ? place(b) : undefined,
            )
        return { kind: 'spline', ...polesOf(cut)! }
      },
    }
  }
}
function ellipseBehind(run: Run): True | undefined {
  const e = ellipseOf(run)
  if (!e || Math.abs(distance(e.c, e.tip) - e.other) < 1e-6) return
  const { c, tip, other } = e,
    around = (p: Pt) => aroundEllipse(c, tip, other, p),
    from = around(run.points[0]),
    away = dot(onEllipse(c, tip, other, from).way, run.start) < 0
  return {
    at: (u) => onEllipse(c, tip, other, u).p,
    step: 0.01,
    ends: [from, around(run.closed ? run.points[0] : run.points.at(-1)!)].map((u) => ({ u, own: false })),
    edge: (a, b) =>
      run.closed
        ? { kind: 'ellipse', c, tip, other }
        : { kind: 'ellipse', c, tip, other, from: a.u, to: b.u, ...(away ? { back: true } : {}) },
  }
}
/** Without anything better: the smooth curve through the places where the arcs are exact. */
function arcsBehind(run: Run): True {
  const path = densePath(run),
    n = path.long!.length,
    list = splineCubics(path)
  return {
    at: (u) =>
      cubicAt(
        list[Math.min(n - 1, Math.max(0, Math.floor(u)))],
        u - Math.min(n - 1, Math.max(0, Math.floor(u))),
      ),
    step: 0.001,
    // Its ends are where the arcs end, which is where the neighbours are.
    ends: [
      { u: 0, own: true },
      { u: n, own: true },
    ],
    edge: () => ({ kind: 'spline', ...polesOf(path)! }),
  }
}
/**
 * An outline, or an open path, as the curves that were drawn: a spline is one curve again and an ellipse an ellipse.
 * Where they meet other curves the corners are worked out once more, because the arcs that found them were up to 0.005 mm
 * off. Lines stay on their line and arcs on their circle.
 */
export function trueEdges(loop: Curve[], splines: Splines = {}, closed = true): Edge[] {
  const items = runs(loop, closed),
    n = items.length,
    behind = items.map((c) =>
      isRun(c)
        ? ((splines[c.name] && splineBehind(c, splines[c.name])) ?? ellipseBehind(c) ?? arcsBehind(c))
        : undefined,
    ),
    first = (c: Curve | Run) => (isRun(c) ? c.points[0] : startOf(c)),
    last = (c: Curve | Run) => (isRun(c) ? (c.closed ? c.points[0] : c.points.at(-1)!) : endOf(c))
  const from = items.map((c, i) => ({ p: first(c), u: behind[i]?.ends[0].u ?? 0 })),
    to = items.map((c, i) => ({ p: last(c), u: behind[i]?.ends[1].u ?? 0 }))
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const j = (i + 1) % n,
      [a, b] = [behind[i], behind[j]],
      [end, start] = [a && !a.ends[1].own ? a : undefined, b && !b.ends[0].own ? b : undefined]
    if (n < 2 || (!end && !start)) continue
    const settleOn = (t: True, u: number, by: Curve) => {
      const v = crossing(u, t.step, t.at, by)
      return v === undefined ? undefined : { u: v, p: t.at(v) }
    }
    if (end && start) {
      // Two true curves: walk to where both are.
      let [u, v] = [to[i].u, from[j].u]
      for (let k = 0; k < 20; k++) {
        const gap = sub(start.at(v), end.at(u)),
          x = rate(end, u),
          y = rate(start, v),
          det = cross(x, y)
        if (Math.hypot(...gap) < 1e-11 || Math.abs(det) < 1e-12) break
        u += cross(gap, y) / det
        v += cross(gap, x) / det
      }
      if (distance(end.at(u), start.at(v)) < 1e-8 && distance(end.at(u), to[i].p) < 4 * FINE) {
        const p = end.at(u)
        to[i] = { u, p }
        from[j] = { u: v, p }
      }
      continue
    }
    const other = items[end ? j : i]
    const hit = isRun(other)
      ? undefined
      : end
        ? settleOn(end, to[i].u, other)
        : settleOn(start!, from[j].u, other)
    if (!hit || distance(hit.p, to[i].p) > 4 * FINE) continue
    to[i] = { u: end ? hit.u : to[i].u, p: hit.p }
    from[j] = { u: end ? from[j].u : hit.u, p: hit.p }
  }
  return items.map((c, i): Edge => {
    const t = behind[i]
    if (t) return t.edge(from[i], to[i])
    const [a, b] = [from[i].p, to[i].p],
      k = c as Curve
    if (k.kind === 'line') return line(a, b, k.id)
    if (k.kind === 'circle' || (distance(a, startOf(k)) < 1e-12 && distance(b, endOf(k)) < 1e-12)) return k
    // The same circle, a hair longer or shorter.
    const more = (p: Pt, q: Pt) => turnBetween(sub(q, k.c), sub(p, k.c))
    return { ...k, start: angleOf(sub(a, k.c)), sweep: k.sweep + more(b, endOf(k)) - more(a, startOf(k)) }
  })
}
const rate = ({ at, step }: True, u: number): Pt => {
  const [a, b] = [at(u - step), at(u + step)]
  return [(b[0] - a[0]) / (2 * step), (b[1] - a[1]) / (2 * step)]
}

/** Degrees from one direction to the other, -180 to 180. */
export const turnBetween = (a: Pt, b: Pt) => {
  const d = (((angleOf(b) - angleOf(a)) % 360) + 540) % 360
  return d - 180
}
