/**
 * Many points along a shape as the few lines and arcs it was made of.
 *
 *   fitTrack({ x, y, w, closed }, sigma)   lines, arcs, or one circle or ellipse
 *
 * The points come from a picture or from a drawing that only knows short straight steps. Each is off by about sigma, and w
 * says how much to trust it. A line or an arc costs as much as a certain misfit, so there are no more of them than the points
 * ask for (dynamic programming over all ways to cut the track). Where two meet without a corner they are made tangent, and
 * corners are where the two sides would cross, not where the last point happens to be.
 *
 * Pure functions. Any unit, Y up, counterclockwise turns are positive.
 */
import { add, cross, distance, dot, sub, type Pt } from './sketchTools.ts'
import { ellipseOf } from './smooth.ts'

export interface Track {
  x: Float64Array
  y: Float64Array
  /** 0 to 1. A place that says nothing about where the curve runs has 0. */
  w: Float64Array
  /**
   * Places at the tips of bends. Pixels round off a sharp corner there, so the places beside it say nothing until it is known
   * whether it is one.
   */
  bends?: number[]
  /**
   * How much of the space between two sides that meet at p is not of the color that belongs there: the one to the left of the
   * track, or the one to the right. In squares of the unit. from: only what lies beyond that place, on the way to p.
   */
  missing?: (p: Pt, between: (p: Pt) => boolean, left: boolean, from?: Pt) => number
  /** How far the pixels of a picture round off a sharp corner. 0 for exact points. */
  grain?: number
  closed: boolean
  /** Where an open track begins and ends, if that is known. */
  from?: Pt
  to?: Pt
}
export type Bit =
  | { kind: 'line'; a: Pt; b: Pt }
  /** bulge is the tangent of a quarter of the turn, as in DXF. */
  | { kind: 'arc'; a: Pt; b: Pt; bulge: number }
  | { kind: 'circle'; c: Pt; r: number }
  | { kind: 'ellipse'; c: Pt; tip: Pt; other: number }

/** What a line and an arc cost, in squares of sigma. */
const LINE = 18,
  ARC = 27,
  OVAL = 45
/** Radians. Less than this between two sides is no corner, unless both are straight. */
const SMOOTH = 0.24

interface Straight {
  kind: 'line'
  /** The way it goes, and how far it is to the left of (mx, my). */
  t: number
  d: number
  mx: number
  my: number
  /** Kept level or upright. */
  fixed?: boolean
  i: number
  j: number
}
interface Round {
  kind: 'arc'
  x: number
  y: number
  r: number
  /** 1 to the left, -1 to the right. */
  turn: 1 | -1
  i: number
  j: number
}
type Side = Straight | Round

// ---------------------------------------------------------------- how well a line or a circle fits, in one step

/** Sums up to each point, so that any stretch is a difference of two. */
function sums({ x, y, w }: Track): Float64Array[] {
  const n = x.length,
    list = Array.from({ length: 10 }, () => new Float64Array(n + 1))
  for (let i = 0; i < n; i++) {
    const [p, q, k] = [x[i], y[i], w[i]],
      z = p * p + q * q,
      add = [k, k * p, k * q, k * p * p, k * p * q, k * q * q, k * z, k * p * z, k * q * z, k * z * z]
    for (let m = 0; m < 10; m++) list[m][i + 1] = list[m][i] + add[m]
  }
  return list
}
/** Results of the last call of misfit(), to spare an object for each of millions of calls. */
let lineCost = 0,
  arcCost = 0
function misfit(s: Float64Array[], i: number, j: number) {
  const n = s[0][j] - s[0][i]
  lineCost = arcCost = 0
  if (n < 1e-9) return
  const x = (s[1][j] - s[1][i]) / n,
    y = (s[2][j] - s[2][i]) / n,
    z = (s[6][j] - s[6][i]) / n,
    xx = s[3][j] - s[3][i] - n * x * x,
    xy = s[4][j] - s[4][i] - n * x * y,
    yy = s[5][j] - s[5][i] - n * y * y,
    half = (xx - yy) / 2
  lineCost = Math.max(0, (xx + yy) / 2 - Math.sqrt(half * half + xy * xy))
  const xz = s[7][j] - s[7][i] - n * x * z,
    yz = s[8][j] - s[8][i] - n * y * z,
    zz = s[9][j] - s[9][i] - n * z * z,
    det = xx * yy - xy * xy
  if (!(det > 1e-9 * xx * yy) || det < 1e-12) {
    arcCost = lineCost
    return
  }
  const d = (xz * yy - yz * xy) / det,
    e = (yz * xx - xz * xy) / det,
    rr = z - d * x - e * y + (d * d + e * e) / 4
  arcCost = rr > 0 ? Math.max(0, zz - d * xz - e * yz) / (4 * rr) : lineCost
}

/** Where to cut the track so that the lines and arcs between the cuts cost least, and how much that is. */
function cuts(
  t: Track,
  sigma: number,
): { list: { i: number; j: number; kind: 'line' | 'arc' }[]; cost: number } {
  const n = t.x.length,
    s = sums(t),
    k = 1 / (sigma * sigma),
    // On a long track the cuts are a few places apart. Where the sides meet is worked out later, and exactly.
    step = Math.ceil(n / 1500),
    best = new Float64Array(n + 1).fill(Infinity),
    from = new Int32Array(n + 1),
    round = new Uint8Array(n + 1)
  best[0] = 0
  for (let i = 0; i < n; i += step) {
    if (best[i] === Infinity) continue
    for (let j = i; j < n;) {
      j = Math.min(n, j + step)
      misfit(s, i, j)
      const a = best[i] + LINE + lineCost * k,
        b = best[i] + ARC + arcCost * k
      if (a < best[j]) [best[j], from[j], round[j]] = [a, i, 0]
      if (b < best[j] && s[0][j] - s[0][i] > 2.5) [best[j], from[j], round[j]] = [b, i, 1]
      // More points never fit better. Far beyond the price of a cut it is not worth going on.
      if (Math.min(lineCost, arcCost) * k > 220) break
    }
  }
  const out: { i: number; j: number; kind: 'line' | 'arc' }[] = []
  for (let j = n; j > 0; j = from[j]) out.push({ i: from[j], j, kind: round[j] ? 'arc' : 'line' })
  return { list: out.reverse(), cost: best[n] }
}

// ---------------------------------------------------------------- sides

const place = (t: Track, i: number): Pt => [t.x[i], t.y[i]]
/** The line or the circle through a stretch. */
function sideOf(t: Track, i: number, j: number, kind: 'line' | 'arc'): Side {
  let [n, mx, my] = [0, 0, 0]
  for (let k = i; k < j; k++) [n, mx, my] = [n + t.w[k], mx + t.w[k] * t.x[k], my + t.w[k] * t.y[k]]
  const plain = n < 1e-9
  if (plain) [n, mx, my] = [j - i, 0, 0]
  if (plain) for (let k = i; k < j; k++) [mx, my] = [mx + t.x[k], my + t.y[k]]
  mx /= n
  my /= n
  let [xx, xy, yy, xz, yz] = [0, 0, 0, 0, 0]
  for (let k = i; k < j; k++) {
    const x = t.x[k] - mx,
      y = t.y[k] - my,
      w = plain ? 1 : t.w[k],
      z = x * x + y * y
    ;[xx, xy, yy, xz, yz] = [xx + w * x * x, xy + w * x * y, yy + w * y * y, xz + w * x * z, yz + w * y * z]
  }
  const way = sub(place(t, j - 1), place(t, i)),
    det = 2 * (xx * yy - xy * xy)
  if (kind === 'arc' && det > 1e-9) {
    const x = (xz * yy - yz * xy) / det,
      y = (yz * xx - xz * xy) / det,
      r = Math.sqrt(x * x + y * y + (xx + yy) / n)
    // Which way it turns: the sum of the small triangles with the center.
    let area = 0
    for (let k = i + 1; k < j; k++)
      area += cross([t.x[k - 1] - mx - x, t.y[k - 1] - my - y], [t.x[k] - mx - x, t.y[k] - my - y])
    return { kind: 'arc', x: mx + x, y: my + y, r, turn: area >= 0 ? 1 : -1, i, j }
  }
  let a = Math.atan2(2 * xy, xx - yy) / 2
  if (Math.cos(a) * way[0] + Math.sin(a) * way[1] < 0) a += Math.PI
  return { kind: 'line', t: a, d: 0, mx, my, i, j }
}
/** The way a side goes where it passes p. */
const wayAt = (s: Side, p: Pt): number =>
  s.kind === 'line' ? s.t : Math.atan2(p[1] - s.y, p[0] - s.x) + (s.turn * Math.PI) / 2
const apart = (a: number, b: number) => {
  const d = Math.abs(a - b) % (2 * Math.PI)
  return d > Math.PI ? 2 * Math.PI - d : d
}
// Preserve a locked axis exactly. cos(π/2) is a small nonzero float,
// which otherwise gives the two tangencies different X coordinates.
const direction = (s: Straight): Pt =>
  s.fixed ? [Math.round(Math.cos(s.t)), Math.round(Math.sin(s.t))] : [Math.cos(s.t), Math.sin(s.t)]
/** The place on a side that is nearest to p. */
function onto(s: Side, p: Pt): Pt {
  if (s.kind === 'line') {
    const u = direction(s),
      m: Pt = [s.mx - s.d * u[1], s.my + s.d * u[0]]
    return add(m, u, dot(sub(p, m), u))
  }
  const v = sub(p, [s.x, s.y]),
    n = Math.hypot(...v) || 1
  return add([s.x, s.y], v, s.r / n)
}
/** Where two sides cross, nearest to p. undefined when they do not. */
function meeting(a: Side, b: Side, p: Pt): Pt | undefined {
  if (a.kind === 'line' && b.kind === 'line') {
    const [u, v] = [direction(a), direction(b)],
      k = cross(u, v)
    if (Math.abs(k) < 1e-6) return
    const [m, n] = [onto(a, p), onto(b, p)]
    const joint = add(m, u, cross(sub(n, m), v) / k)
    return b.fixed ? onto(b, joint) : joint
  }
  if (a.kind === 'arc' && b.kind === 'line') return meeting(b, a, p)
  if (b.kind !== 'arc') return
  const c: Pt = [b.x, b.y]
  let foot: Pt, u: Pt, h: number
  if (a.kind === 'line') {
    foot = onto(a, c)
    u = direction(a)
    h = b.r * b.r - distance(foot, c) ** 2
  } else {
    const o: Pt = [a.x, a.y],
      w = sub(c, o),
      l = Math.hypot(...w)
    if (l < 1e-9) return
    const k = (l * l + a.r * a.r - b.r * b.r) / (2 * l)
    foot = add(o, w, k / l)
    u = [-w[1] / l, w[0] / l]
    h = a.r * a.r - k * k
  }
  if (h < 0) return
  const [q, r] = [add(foot, u, Math.sqrt(h)), add(foot, u, -Math.sqrt(h))]
  return distance(q, p) < distance(r, p) ? q : r
}

// ---------------------------------------------------------------- tangent where there is no corner

/** How far two sides are from being tangent. */
function gap(a: Side, b: Side): number {
  if (a.kind === 'line' && b.kind === 'line') return 0
  if (a.kind === 'arc' && b.kind === 'line') return gap(b, a)
  if (b.kind !== 'arc') return 0
  if (a.kind === 'line')
    return -Math.sin(a.t) * (b.x - a.mx) + Math.cos(a.t) * (b.y - a.my) - a.d - b.turn * b.r
  const l = Math.hypot(a.x - b.x, a.y - b.y)
  return a.turn === b.turn ? l - Math.abs(a.r - b.r) : l - a.r - b.r
}
const size = (s: Side) => (s.kind === 'arc' ? 3 : 2)
const moved = (s: Side, by: ArrayLike<number>, k: number): Side =>
  s.kind === 'arc'
    ? { ...s, x: s.x + by[k], y: s.y + by[k + 1], r: Math.max(1e-6, s.r + by[k + 2]) }
    : { ...s, t: s.fixed ? s.t : s.t + by[k], d: s.d + by[k + 1] }
/** The sum of squares the points are off by, in sigma. */
function offBy(t: Track, sides: Side[], sigma: number): number {
  let sum = 0
  for (const s of sides) {
    const [c, n] = s.kind === 'line' ? [Math.cos(s.t), Math.sin(s.t)] : [0, 0]
    for (let k = s.i; k < s.j; k++) {
      const e =
        s.kind === 'line'
          ? -n * (t.x[k] - s.mx) + c * (t.y[k] - s.my) - s.d
          : Math.hypot(t.x[k] - s.x, t.y[k] - s.y) - s.r
      sum += t.w[k] * e * e
    }
  }
  return sum / (sigma * sigma)
}
/** How much worse a gap is than a point that is off by sigma. */
const HOLD = 300
/** The same sides, moved as little as possible so that those joined by true in joins are tangent. closing: the last with the first. */
function settle(t: Track, sides: Side[], joins: boolean[], sigma: number): Side[] {
  const at: number[] = []
  let n = 0
  for (const s of sides) {
    at.push(n)
    n += size(s)
  }
  const pairs = joins.flatMap((on, k): [number, number][] => (on ? [[k, (k + 1) % sides.length]] : []))
  if (!pairs.length) return sides
  const cost = (list: Side[]) =>
    offBy(t, list, sigma) + pairs.reduce((s, [a, b]) => s + (HOLD * gap(list[a], list[b])) ** 2, 0)
  let now = sides,
    was = cost(now),
    damp = 1e-3
  for (let round = 0; round < 40; round++) {
    const A = Array.from({ length: n }, () => new Float64Array(n)),
      g = new Float64Array(n)
    now.forEach((s, m) => {
      const o = at[m],
        l = size(s),
        row = [0, 0, 0],
        [c, q] = s.kind === 'line' ? [Math.cos(s.t), Math.sin(s.t)] : [0, 0]
      for (let k = s.i; k < s.j; k++) {
        const w = t.w[k] / (sigma * sigma)
        if (!w) continue
        let e: number
        if (s.kind === 'line') {
          const x = t.x[k] - s.mx,
            y = t.y[k] - s.my
          e = -q * x + c * y - s.d
          row[0] = s.fixed ? 0 : -c * x - q * y
          row[1] = -1
        } else {
          const x = t.x[k] - s.x,
            y = t.y[k] - s.y,
            r = Math.hypot(x, y) || 1
          e = r - s.r
          row[0] = -x / r
          row[1] = -y / r
          row[2] = -1
        }
        for (let a = 0; a < l; a++) {
          g[o + a] += w * row[a] * e
          for (let b = 0; b < l; b++) A[o + a][o + b] += w * row[a] * row[b]
        }
      }
    })
    for (const [a, b] of pairs) {
      const e = gap(now[a], now[b]),
        // The slope of the gap, by trying.
        slope = [a, b].flatMap((m) =>
          Array.from({ length: size(now[m]) }, (_, k) => {
            const step = 1e-6 * (k === 0 && now[m].kind === 'line' ? 1e-2 : 1),
              by = [0, 0, 0]
            by[k] = step
            const one = moved(now[m], by, 0)
            return { p: at[m] + k, v: ((m === a ? gap(one, now[b]) : gap(now[a], one)) - e) / step }
          }),
        )
      for (const p of slope) {
        g[p.p] += HOLD * HOLD * p.v * e
        for (const q of slope) A[p.p][q.p] += HOLD * HOLD * p.v * q.v
      }
    }
    let better = false
    for (let tries = 0; tries < 8 && !better; tries++) {
      const step = solve(
        A.map((r, i) => {
          const c = r.slice()
          c[i] += damp * (r[i] + 1e-9) + 1e-12
          return c
        }),
        g,
      )
      if (!step) {
        damp *= 10
        continue
      }
      const next = now.map((s, m) => moved(s, step, at[m])),
        c = cost(next)
      if (c < was) {
        better = true
        const enough = was - c < 1e-7 * (1 + was)
        ;[now, was, damp] = [next, c, Math.max(1e-9, damp / 10)]
        if (enough) return now
      } else damp *= 10
    }
    if (!better) break
  }
  return now
}
/** x with A x = -g, for a symmetric A. */
function solve(A: Float64Array[], g: Float64Array): Float64Array | undefined {
  const n = g.length
  // Cholesky, as far as the rows reach: only sides next to each other have to do with each other.
  const first = A.map((r) => {
    let k = 0
    while (k < n && r[k] === 0) k++
    return k
  })
  for (let i = 0; i < n; i++) {
    const row = A[i]
    for (let j = first[i]; j <= i; j++) {
      let v = row[j]
      const other = A[j]
      for (let k = Math.max(first[i], first[j]); k < j; k++) v -= row[k] * other[k]
      if (i === j) {
        if (!(v > 0)) return
        row[i] = Math.sqrt(v)
      } else row[j] = v / other[j]
    }
  }
  const x = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    let v = -g[i]
    for (let k = first[i]; k < i; k++) v -= A[i][k] * x[k]
    x[i] = v / A[i][i]
  }
  for (let i = n - 1; i >= 0; i--) {
    x[i] /= A[i][i]
    for (let k = first[i]; k < i; k++) x[k] -= A[i][k] * x[i]
  }
  return x
}

// ---------------------------------------------------------------- the whole track

/** How far points scatter around a smooth curve, from how much each differs from its neighbours on both sides. */
export function scatter({ x, y, w, closed }: Track): number {
  const n = x.length,
    list: number[] = []
  for (let i = closed ? 0 : 2; i < (closed ? n : n - 2); i++) {
    const at = (k: number) => (i + k + n) % n
    if (n < 6 || [-2, -1, 0, 1, 2].some((k) => !w[at(k)])) continue
    // Across the way it goes. A smooth curve gives 0 for this up to its third derivative.
    const v = sub([x[at(2)], y[at(2)]], [x[at(-2)], y[at(-2)]]),
      l = Math.hypot(...v)
    if (!l) continue
    const d = [1, -4, 6, -4, 1].reduce<Pt>((s, k, m) => add(s, [x[at(m - 2)], y[at(m - 2)]], k), [0, 0])
    list.push(Math.abs(cross(v, d)) / l / Math.sqrt(70))
  }
  if (list.length < 5) return 0
  list.sort((a, b) => a - b)
  return 1.4826 * list[list.length >> 1]
}
const turned = (t: Track, by: number): Track => {
  const roll = (a: Float64Array) => {
    const out = new Float64Array(a.length)
    out.set(a.subarray(by))
    out.set(a.subarray(0, by), a.length - by)
    return out
  }
  return { ...t, x: roll(t.x), y: roll(t.y), w: roll(t.w) }
}
/** One circle or ellipse for all of a closed track, and what it costs. */
function whole(t: Track, sigma: number): { bit: Bit; cost: number } | undefined {
  const n = t.x.length,
    s = sums(t)
  misfit(s, 0, n)
  const sum = s[0][n],
    k = 1 / (sigma * sigma)
  if (sum < 4) return
  /** What it costs, or nothing if it is not one. */
  const priceOf = (off: (p: Pt) => number, price: number) => {
    let [all, most] = [0, 0]
    for (let i = 0; i < n; i++) {
      if (!t.w[i]) continue
      const e = Math.abs(off(place(t, i)))
      all += t.w[i] * e * e
      most = Math.max(most, e)
    }
    return most < 7 * sigma && all * k < price + 1.6 * sum ? price + all * k : undefined
  }
  if (arcCost * k < 40 + 1.6 * sum) {
    const c = sideOf(t, 0, n, 'arc')
    if (c.kind === 'arc') {
      const cost = priceOf((p) => distance(p, [c.x, c.y]) - c.r, ARC)
      if (cost !== undefined) return { bit: { kind: 'circle', c: [c.x, c.y], r: c.r }, cost }
    }
  }
  const points = Array.from({ length: n }, (_, i) => i)
    .filter((i) => t.w[i] > 0)
    .map((i) => place(t, i))
  if (points.length < 12) return
  const e = ellipseOf({ points }, Infinity)
  if (!e) return
  const u = sub(e.tip, e.c),
    long = Math.hypot(...u),
    far = (p: Pt) => {
      const v = sub(p, e.c),
        [a, b] = [dot(v, u) / long, cross(u, v) / long],
        r = Math.hypot(a / long, b / e.other)
      // How far off it is in shares of the oval, over how fast that grows on the way out.
      return ((r - 1) * r) / Math.hypot(a / long / long, b / e.other / e.other)
    }
  const cost = long < 40 * e.other ? priceOf(far, OVAL) : undefined
  return cost === undefined ? undefined : { bit: { kind: 'ellipse', ...e }, cost }
}
/** Lines and arcs for a track. A line that is off by less than level from being level or upright becomes so. */
export function fitTrack(track: Track, sigma: number, level = 5 * sigma): Bit[] {
  const n = track.x.length,
    { grain = 0 } = track,
    bends = new Set(track.bends)
  const one = track.closed ? whole(track, sigma) : undefined
  // Large enough to be sure. A small one could as well be a square.
  if (one && one.cost < 2 * LINE) return [one.bit]
  /** Without the places at these bends. */
  const without = (): Track => {
    if (!bends.size) return track
    const w = track.w.slice()
    for (const i of bends)
      for (let k = -2 * grain; k <= 2 * grain; k++) {
        const j = track.closed ? (i + k + n) % n : i + k
        if (j >= 0 && j < n) w[j] = Math.min(w[j], Math.abs(k) < 2 * grain ? 0 : 0.2)
      }
    return { ...track, w }
  }
  let found = sidesOf(without(), sigma, level)
  if (track.closed) {
    // One side all around is a circle, whatever else it looks like. So are two of the same one.
    const [a, b] = found.sides
    if (!b || (found.sides.length === 2 && alike(a, b))) return one ? [one.bit] : around(track)
    // Other sides have to be a good deal better. Those of a small square are exact.
    const exact = found.cost < found.sides.reduce((sum, s) => sum + (s.kind === 'arc' ? ARC : LINE), 1)
    if (one && (exact ? one.cost < found.cost : 0.75 * one.cost < found.cost)) return [one.bit]
  }
  if (track.missing && bends.size) {
    // A corner that is rounder than pixels make it keeps its places, so that it gets an arc.
    const before = bends.size,
      { t, by, sides, joints } = found
    for (const i of bends) {
      const p = place(track, i),
        k = joints.reduce((a, q, m) => (distance(q.a, p) < distance(joints[a].a, p) ? m : a), 0),
        next = sides[(k + 1) % sides.length],
        // The sharper a corner is, the further from its tip the last pixels are.
        reach = joints.length ? Math.min(5, 1.5 / Math.sin(halfOf(sides[k], next, joints[k].a))) : 0
      if (joints.length && distance(joints[k].a, p) <= 5 * grain) {
        const { a, b } = joints[k]
        if (b || distance(a, p) > reach * grain || rounding(t, sides[k], next, a) > 1.1 * grain) bends.delete(i)
      } else {
        // No corner came of it, so what is there is a small thing of its own.
        const own = sides.find((s) => s.i <= (i - by + n) % n && s.j > (i - by + n) % n)
        if (own && distance(onto(own, p), p) > 0.6 * grain) bends.delete(i)
      }
    }
    if (bends.size < before) found = sidesOf(without(), sigma, level)
  }
  const { t, sides, joints } = found,
    m = sides.length,
    a = t.from ?? onto(sides[0], place(t, 0)),
    b = t.to ?? onto(sides[m - 1], place(t, n - 1))
  return sides
    .flatMap((s, k): Bit[] => {
      const before = k ? joints[k - 1] : t.closed ? joints[m - 1] : undefined,
        after = k < m - 1 || t.closed ? joints[k] : undefined
      return [
        bitOf(s, before ? (before.b ?? before.a) : a, after?.a ?? b),
        ...(after?.b ? [{ kind: 'line' as const, a: after.a, b: after.b }] : []),
      ]
    })
    .filter((b) => b.kind === 'circle' || b.kind === 'ellipse' || distance(b.a, b.b) > 1e-6)
}
const alike = (a: Side, b: Side) =>
  a.kind === 'arc' && b.kind === 'arc' && a.turn === b.turn && Math.hypot(a.x - b.x, a.y - b.y) < 0.15 * a.r
function around(t: Track): Bit[] {
  const c = sideOf(t, 0, t.x.length, 'arc')
  return c.kind === 'arc' ? [{ kind: 'circle', c: [c.x, c.y], r: c.r }] : []
}
/** How much two sides that meet at p turn there. */
const turnAt = (a: Side, b: Side, p: Pt) => {
  const by = wayAt(b, p) - wayAt(a, p)
  return Math.atan2(Math.sin(by), Math.cos(by))
}
/** The way out of something thin between two sides, if it is that. */
function outward(a: Side, b: Side, p: Pt): Pt | undefined {
  const [u, v] = [wayAt(a, p), wayAt(b, p)],
    w: Pt = [Math.cos(u) - Math.cos(v), Math.sin(u) - Math.sin(v)],
    l = Math.hypot(...w)
  return l > 1.8 ? [w[0] / l, w[1] / l] : undefined
}
/** The end of something thin has too few places to say which way it runs, so it goes straight across. */
function straightEnd(t: Track, s: Side, before: Side, after: Side, wide: number): Side {
  if (s.kind === 'arc' || distance(place(t, s.i), place(t, s.j - 1)) > wide) return s
  const out = outward(before, after, [s.mx, s.my])
  if (!out) return s
  let [n, sum] = [1e-9, 0]
  for (let i = s.i; i < s.j; i++) {
    const w = t.w[i] ** 2
    ;[n, sum] = [n + w, sum + w * dot(sub(place(t, i), [s.mx, s.my]), out)]
  }
  const [mx, my] = add([s.mx, s.my], out, sum / n),
    across = Math.atan2(out[0], -out[1])
  return { ...s, mx, my, t: Math.cos(across - s.t) > 0 ? across : across + Math.PI }
}
/** Half of the angle between them. */
const halfOf = (a: Side, b: Side, p: Pt) => (Math.PI - Math.abs(turnAt(a, b, p))) / 2
/** How much is missing at the tip between them. from: where to begin to look, for a thin one. */
function missing(t: Track, a: Side, b: Side, p: Pt, from?: Pt): number {
  // Going around a tip to the left it is to the left of both sides, and the other way round.
  const way = Math.sign(turnAt(a, b, p)),
    beside = (s: Side, q: Pt) =>
      way *
        (s.kind === 'line'
          ? -Math.sin(s.t) * (q[0] - s.mx) + Math.cos(s.t) * (q[1] - s.my) - s.d
          : s.turn * (s.r - Math.hypot(q[0] - s.x, q[1] - s.y))) >
      0
  return t.missing?.(p, (q) => beside(a, q) && beside(b, q), way > 0, from) ?? 0
}
/** The radius of the bend there. 0 for a sharp corner. */
function rounding(t: Track, a: Side, b: Side, p: Pt): number {
  const half = halfOf(a, b, p),
    less = missing(t, a, b, p)
  return less > 0.3 * t.grain! ** 2 ? Math.sqrt(less / (1 / Math.tan(half) - Math.PI / 2 + half)) : 0
}
/** Where a side ends. b: where the next one begins, if they do not meet. */
interface Joint {
  a: Pt
  b?: Pt
}
/** The sides of a track, where they meet, and what they cost. The track may begin elsewhere now, by so many places. */
function sidesOf(
  track: Track,
  sigma: number,
  level: number,
): { t: Track; by: number; sides: Side[]; joints: Joint[]; cost: number } {
  let t = track,
    by = 0,
    { list, cost } = cuts(t, sigma)
  if (t.closed && list.length > 1) {
    // Begin at a cut that is one, and not wherever the track happened to start.
    by = list[list.length >> 1].i
    t = turned(t, by)
    ;({ list, cost } = cuts(t, sigma))
  }
  let sides = list.map(({ i, j, kind }) => sideOf(t, i, j, kind))
  if (level)
    for (const s of sides) {
      if (s.kind !== 'line') continue
      const straight = (Math.round(s.t / (Math.PI / 2)) * Math.PI) / 2,
        far = distance(place(t, s.i), place(t, s.j - 1))
      if (Math.abs(s.t - straight) < 0.035 && Math.abs(s.t - straight) * far < level && far > 20 * sigma) {
        s.t = straight
        s.fixed = true
      }
    }
  const m = sides.length,
    n = t.x.length,
    { grain = 0 } = t,
    near = (k: number): Pt => {
      const [a, b] = [place(t, sides[k].j - 1), place(t, sides[(k + 1) % m].i)]
      return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    }
  if (grain && m > 2)
    sides = sides.map((s, k) =>
      t.closed || (k && k < m - 1)
        ? straightEnd(t, s, sides[(k + m - 1) % m], sides[(k + 1) % m], 3 * grain)
        : s,
    )
  // Between side k and the next one: whether they run into each other without a corner.
  const joins = sides.map((s, k) => {
    if (k === m - 1 && (!t.closed || m < 2)) return false
    const next = sides[(k + 1) % m],
      p = near(k)
    return (
      (s.kind === 'arc' || next.kind === 'arc') &&
      apart(wayAt(s, p), wayAt(next, p)) < SMOOTH &&
      // Two that run beside each other have a step between them.
      distance(onto(s, p), onto(next, p)) < Math.max(0.6 * grain, 6 * sigma)
    )
  })
  sides = tangent(t, sides, joins, sigma)
  const joints = sides.slice(0, t.closed && m > 1 ? m : m - 1).map((s, k): Joint => {
    const next = sides[(k + 1) % m],
      p = near(k)
    if (joins[k]) return { a: touch(s, next, p) }
    const between = (o: Pt): Joint => {
        const [q, r] = [onto(s, o), onto(next, o)]
        return distance(q, r) > Math.max(0.5 * grain, 3 * sigma)
          ? { a: q, b: r }
          : { a: [(q[0] + r[0]) / 2, (q[1] + r[1]) / 2] }
      },
      x = meeting(s, next, p)
    // A corner is where the sides cross. The points stop short of it, the more so the sharper it is. The last thirty pixels of
    // a needle are too thin to be seen.
    const half = x ? halfOf(s, next, x) : 0,
      short = 3 * grain + 12 * sigma + Math.min(30, 0.4 / Math.tan(half)) * grain
    if (!x || distance(x, p) > short) {
      const out = outward(s, next, p)
      if (!out || !grain) return between(p)
      // Something thin ends where the last of its places is.
      let far = 0
      for (let i = s.j - 4 * grain; i < s.j + 4 * grain; i++)
        if (t.closed || (i >= 0 && i < n)) far = Math.max(far, dot(sub(place(t, (i + n) % n), p), out))
      return between(add(p, out, Math.min(far, 2 * grain)))
    }
    // A thin tip that ends before that is cut off where it does.
    const less = half < 0.45 ? missing(t, s, next, x, p) : 0,
      all = distance(x, p) ** 2 * Math.tan(half)
    if (less <= Math.max(0.25 * grain * grain, 0.4 * all)) return { a: x }
    // As far back on one side as on the other.
    const back = Math.min(Math.sqrt(less / Math.tan(half)) / Math.cos(half), 1.2 * distance(x, p) + grain),
      way = (q: Side, k: number): Pt => [Math.cos(wayAt(q, x)) * k, Math.sin(wayAt(q, x)) * k]
    return { a: onto(s, add(x, way(s, -back))), b: onto(next, add(x, way(next, back))) }
  })
  return { t, by, sides, joints, cost }
}
/** Tangent where joins says so, and a corner after all where that costs too much. */
function tangent(t: Track, sides: Side[], joins: boolean[], sigma: number): Side[] {
  const m = sides.length,
    out = sides.slice()
  /** ring: the last one also runs into the first one. */
  const stretch = (list: number[], ring: boolean) => {
    if (list.length < 2) return
    const own = list.map((i) => sides[i]),
      on = list.map((_, q) => ring || q < list.length - 1),
      next = settle(t, own, on, sigma),
      extra = own.map((s, q) => offBy(t, [next[q]], sigma) - offBy(t, [s], sigma)),
      worst = extra.reduce((a, e, q) => (e > extra[a] ? q : a), 0)
    if (extra[worst] < 60) {
      next.forEach((s, q) => (out[list[q]] = s))
      return
    }
    // This one does not want to. Of its two ends the one that is further from it is a corner.
    const last = list.length - 1,
      ends = [worst ? worst - 1 : ring ? last : -1, worst].filter((q) => q >= 0 && on[q]),
      off = (q: number) => Math.abs(gap(own[q], own[(q + 1) % own.length])),
      cut = ends.reduce((a, q) => (off(q) > off(a) ? q : a), ends[0])
    joins[list[cut]] = false
    if (ring) stretch([...list.slice(cut + 1), ...list.slice(0, cut + 1)], false)
    else {
      stretch(list.slice(0, cut + 1), false)
      stretch(list.slice(cut + 1), false)
    }
  }
  const all = Array.from({ length: m }, (_, i) => i)
  if (t.closed && joins.every(Boolean)) {
    stretch(all, true)
    return out
  }
  // Begin after a corner, so that each stretch without one is settled by itself.
  const from = t.closed ? joins.findIndex((on) => !on) + 1 : 0
  let list: number[] = []
  for (const i of [...all.slice(from), ...all.slice(0, from)]) {
    list.push(i)
    if (joins[i]) continue
    stretch(list, false)
    list = []
  }
  stretch(list, false)
  return out
}
/** Where two tangent sides touch. */
function touch(a: Side, b: Side, p: Pt): Pt {
  if (a.kind === 'line' && b.kind === 'arc') return onto(a, [b.x, b.y])
  if (a.kind === 'arc' && b.kind === 'line') return onto(b, [a.x, a.y])
  if (a.kind === 'arc' && b.kind === 'arc') {
    const w = sub([b.x, b.y], [a.x, a.y]),
      l = Math.hypot(...w)
    if (l > 1e-6 * (a.r + b.r)) {
      const s = a.turn !== b.turn || a.r > b.r ? 1 : -1,
        q = add([a.x, a.y], w, (s * a.r) / l)
      return q
    }
  }
  const [q, r] = [onto(a, p), onto(b, p)]
  return [(q[0] + r[0]) / 2, (q[1] + r[1]) / 2]
}
function bitOf(s: Side, a: Pt, b: Pt): Bit {
  if (s.kind === 'line') return { kind: 'line', a, b }
  const o: Pt = [s.x, s.y],
    [u, v] = [sub(a, o), sub(b, o)],
    turn = Math.atan2(cross(u, v), dot(u, v)) * s.turn,
    all = turn < 0 ? turn + 2 * Math.PI : turn
  return { kind: 'arc', a, b, bulge: s.turn * Math.tan(all / 4) }
}
