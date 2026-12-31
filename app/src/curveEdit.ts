/**
 * Editing curves that are already drawn: offset, trim, extend, round corners.
 *
 *   offsetLoop(loop, d)              closed outline moved out by d mm, or in when d is negative
 *   offsetRegion(region, d)          the same for an area with holes: they shrink while it grows
 *   roundLoop(loop, r)               all corners, or some, get radius r. roundLimit() says how much fits
 *   trim(curves, p, reach)           take away the stretch under the finger, up to its neighbours
 *   extend(curves, p, reach)         carry the nearest end on until it meets something
 *
 * Pure geometry, millimetres, arcs stay exact. Nothing changes the curves passed in.
 */
import {
  add, arc, arcAround, cross, distance, dot, endOf, intersect, lengthOf, line, loopArea, nearest,
  pointAt, reverse, startOf, sub, tangentAt, turn, type Arc, type Curve, type Line, type Pt
} from './sketchTools.ts'
import { contains, regionsWhere, type Region } from './regions.ts'

const RAD = Math.PI / 180

// ---------------------------------------------------------------- offset

export interface OffsetOptions {
  /** sharp keeps corners as corners, the usual choice. round gives the same distance everywhere. */
  corners?: 'sharp' | 'round'
}
/** Beyond this many times the distance a sharp corner would run off as a needle, so it is rounded. */
const NEEDLE = 12
/** mm². Smaller leftovers are not worth an outline. */
const SPECK = .001

type Loop = { curves: Curve[]; /** 1 when the material is inside, -1 for a hole. */ way: 1 | -1 }

/**
 * Closed outline moved by d mm: outwards when positive, inwards when negative.
 * A narrow neck can split it, so the answer is a list of outlines, [] when
 * nothing is left. Moving out can also close a gap, which leaves a hole: holes
 * run clockwise and follow the outline they are in.
 */
export function offsetLoop(loop: Curve[], d: number, options: OffsetOptions = {}): Curve[][] {
  if (!loop.length || !Number.isFinite(d)) return []
  const outer = loopArea(loop) < 0 ? [...loop].reverse().map(c => reverse(c)) : loop
  if (Math.abs(d) < 1e-9) return [outer]
  return grow([{ curves: outer, way: 1 }], d, options).flatMap(r => [r.outer, ...r.holes])
}
/** An area with its holes. Growing it makes the holes smaller, and the other way round. */
export function offsetRegion(region: Pick<Region, 'outer' | 'holes'>, d: number, options: OffsetOptions = {}): Region[] {
  if (!Number.isFinite(d)) return []
  return grow([{ curves: region.outer, way: 1 }, ...region.holes.map((curves): Loop => ({ curves, way: -1 }))], d, options)
}

function grow(loops: Loop[], d: number, { corners = 'sharp' }: OffsetOptions): Region[] {
  const reach = Math.abs(d), edges: Curve[] = [], needles: Curve[][] = []
  for (const { curves, way } of loops) curves.forEach((a, i) => {
    const b = curves[(i + 1) % curves.length], moved = shift(a, d, way), next = shift(b, d, way)
    if (moved) edges.push(moved)
    if (a.kind === 'circle') return
    const u = tangentAt(a, 1), v = tangentAt(b, 0), bend = cross(u, v)
    // The two sides come apart where the corner points the way we move. Elsewhere they cross.
    if (Math.abs(bend) < 1e-7 && dot(u, v) > 0 || bend * d < 0) return
    const p = endOf(a), join = corners === 'sharp' && moved && next && miter(moved, next, p, reach)
    if (join) { edges.push(...join); needles.push([line(p, startOf(join[0])), ...join, line(endOf(join[1]), p)]) }
    else edges.push(arcAround(p, add(p, right(u), d), add(p, right(v), d), d < 0))
  })
  const all = loops.flatMap(l => l.curves), box = all.map(c => reachBox(c, reach))
  const inside = (p: Pt) => loops.every(l => contains(l.curves, p) === (l.way > 0))
  // The heart of it: what is nearer to the old outline than d is swept over, and nothing else.
  const swept = (p: Pt) => all.some((c, i) => p[0] > box[i][0] && p[0] < box[i][2] && p[1] > box[i][1] && p[1] < box[i][3] && nearest(c, p).d < reach)
    || needles.some(n => contains(n, p))
  // These curves meet exactly. Healing them like a drawing would only push short sides around.
  const found = regionsWhere(edges, p => d > 0 ? inside(p) || swept(p) : inside(p) && !swept(p), { tolerance: 1e-6 })
  // Where walls close in on each other they can leave pockets of a few hundredths of a millimetre.
  const size = (l: Curve[]) => Math.abs(loopArea(l))
  return found.filter(r => r.area > SPECK).map(r => {
    const holes = r.holes.filter(h => size(h) > SPECK)
    return holes.length === r.holes.length ? r : { ...r, holes, area: size(r.outer) - holes.reduce((t, h) => t + size(h), 0) }
  })
}
const right = (v: Pt): Pt => [v[1], -v[0]]
/** One curve moved sideways, away from the material on its left. undefined when an arc has shrunk to nothing. */
function shift(c: Curve, d: number, way: number): Curve | undefined {
  if (c.kind === 'line') { const n = right(tangentAt(c, 0)); return line(add(c.a, n, d), add(c.b, n, d), c.id) }
  const r = c.r + d * (c.kind === 'circle' ? way : Math.sign(c.sweep))
  return r > 1e-6 ? { ...c, r } : undefined
}
function reachBox(c: Curve, r: number): [number, number, number, number] {
  if (c.kind !== 'line') return [c.c[0] - c.r - r, c.c[1] - c.r - r, c.c[0] + c.r + r, c.c[1] + c.r + r]
  return [Math.min(c.a[0], c.b[0]) - r, Math.min(c.a[1], c.b[1]) - r, Math.max(c.a[0], c.b[0]) + r, Math.max(c.a[1], c.b[1]) + r]
}
/** Both sides carried on until they meet, as the two pieces that were added. */
function miter(a: Curve, b: Curve, corner: Pt, d: number): [Curve, Curve] | undefined {
  const far = NEEDLE * d, on = onward(a, far), back = onward(reverse(b), far)
  let best: [Curve, Curve] | undefined, gap = far
  for (const { p, ta, tb } of intersect(on, back)) {
    const k = distance(p, corner)
    if (k < gap && ta > 0 && tb > 0) { gap = k; best = [cut(on, 0, ta), reverse(cut(back, 0, tb))] }
  }
  return best
}
/** What comes after the end of a curve if it simply went on, for about the given length. */
function onward(c: Curve, length: number): Line | Arc {
  if (c.kind === 'line') return line(c.b, add(c.b, tangentAt(c, 1), length), c.id)
  const { sweep, start } = c as Arc, more = Math.min(170, 360 - Math.abs(sweep), length / c.r / RAD)
  return arc(c.c, c.r, start + sweep, Math.sign(sweep) * more, c.id)
}
export function cut<C extends Line | Arc>(c: C, s: number, t: number): C {
  if (c.kind === 'line') return { ...c, a: pointAt(c, s), b: pointAt(c, t) }
  return { ...c, start: turn(c.start + c.sweep * s), sweep: c.sweep * (t - s) }
}

/**
 * Round the corners of a closed outline, inner ones included, whatever lines and arcs meet
 * there. corners picks some of them: corner i is where curve i ends. If r does not fit
 * everywhere, all of them get the largest radius that does, so a shape stays even.
 */
export function roundLoop(loop: Curve[], r: number, corners?: number[]): Curve[] {
  if (loop.length < 2 || !(r > 0)) return loop
  return rounded(loop, r, corners) ?? rounded(loop, roundLimit(loop, corners) * (1 - 1e-9), corners) ?? loop
}
/** The largest radius that fits all the chosen corners at once. 0 when there is no corner to round. */
export function roundLimit(loop: Curve[], corners?: number[]): number {
  let hi = Math.max(...loop.map(lengthOf)), lo = 0
  if (!loop.some((_, i) => (!corners || corners.includes(i)) && isCorner(loop, i))) return 0
  for (let k = 0; k < 60 && !rounded(loop, hi, corners); k++) hi /= 2
  if (rounded(loop, hi, corners)) { lo = hi; hi *= 2 }
  for (let k = 0; k < 46; k++) { const mid = (lo + hi) / 2; if (rounded(loop, mid, corners)) lo = mid; else hi = mid }
  return lo
}
const isCorner = (loop: Curve[], i: number) => {
  const u = tangentAt(loop[i], 1), v = tangentAt(loop[(i + 1) % loop.length], 0)
  return Math.abs(cross(u, v)) > 1e-7 || dot(u, v) < 0
}
function rounded(loop: Curve[], r: number, corners?: number[]): Curve[] | undefined {
  const n = loop.length, out = loop.map(c => ({ ...c })) as (Line | Arc)[], fill: (Arc | undefined)[] = loop.map(() => undefined)
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    if (corners && !corners.includes(i) || !isCorner(loop, i)) continue
    const a = out[i], b = out[j], side = Math.sign(cross(tangentAt(a, 1), tangentAt(b, 0)))
    // The center of the round lies r inside both sides: where the two sides, moved in by r, cross.
    const p = side ? shift(a, -r * side, 1) : undefined, q = side ? shift(b, -r * side, 1) : undefined
    if (!p || !q) return
    let best: { c: Pt; s: number; t: number } | undefined, gap = Infinity
    for (const { p: c, ta, tb } of intersect(p, q)) {
      const k = distance(c, endOf(a))
      if (k < gap) { gap = k; best = { c, s: ta, t: tb } }
    }
    if (!best) return
    fill[i] = arcAround(best.c, pointAt(a, best.s), pointAt(b, best.t), side < 0, a.id)
    out[i] = cut(a, 0, best.s); out[j] = cut(b, best.t, 1)
  }
  return out.flatMap((c, i) => {
    const f = fill[i]
    return [...lengthOf(c) > 1e-7 ? [c] : [], ...f ? [f] : []]
  })
}

// ---------------------------------------------------------------- trim and extend

export interface Edit {
  /** All curves after the change. */
  curves: Curve[]
  /** The stretch that was taken away or added. Highlight it before the finger lifts. */
  piece: Curve
  /** Which of the given curves it belongs to. */
  index: number
}

/** The curve under a point, within reach mm. */
export function pick(curves: Curve[], p: Pt, reach: number): number {
  let best = -1, gap = reach
  curves.forEach((c, i) => { const { d } = nearest(c, p); if (d <= gap) { gap = d; best = i } })
  return best
}
/** Places on a curve where others cross it, touch it or end on it. */
export function marks(curves: Curve[], index: number, tol = 1e-6): number[] {
  const c = curves[index], found: number[] = [], length = lengthOf(c)
  curves.forEach((o, i) => {
    if (i === index) return
    for (const { ta } of intersect(c, o)) found.push(ta)
    if (o.kind !== 'circle') for (const e of [startOf(o), endOf(o)]) { const at = nearest(c, e); if (at.d <= tol) found.push(at.t) }
  })
  const sorted = found.sort((a, b) => a - b)
  return sorted.filter((t, i) => !i || (t - sorted[i - 1]) * length > 1e-6)
}

/**
 * Take away the stretch of a curve under p, between the places where other
 * curves meet it. With nothing in the way the whole curve goes. undefined when
 * there is no curve within reach.
 */
export function trim(curves: Curve[], p: Pt, reach: number): Edit | undefined {
  const index = pick(curves, p, reach)
  if (index < 0) return
  const c = curves[index], { t } = nearest(c, p), cuts = marks(curves, index), rest: Curve[] = []
  let piece: Curve = c
  if (c.kind === 'circle') {
    if (cuts.length > 1) {
      const after = cuts.find(k => k > t) ?? cuts[0] + 1, before = [...cuts].reverse().find(k => k <= t) ?? cuts.at(-1)! - 1
      piece = arc(c.c, c.r, 360 * before, 360 * (after - before), c.id)
      rest.push(arc(c.c, c.r, 360 * after, 360 * (1 - after + before), c.id))
    }
  } else {
    const slack = 1e-6 / lengthOf(c), inner = cuts.filter(k => k > slack && k < 1 - slack)
    const before = [...inner].reverse().find(k => k <= t) ?? 0, after = inner.find(k => k > t) ?? 1
    piece = cut(c, before, after)
    if (before > 0) rest.push(cut(c, 0, before))
    // Two pieces need two names, or a solid could attach to the wrong one.
    if (after < 1) rest.push({ ...cut(c, after, 1), ...before > 0 && c.id ? { id: fresh(curves, c.id) } : {} })
  }
  return { curves: [...curves.slice(0, index), ...rest, ...curves.slice(index + 1)], piece, index }
}
function fresh(curves: Curve[], id: string) {
  const used = new Set(curves.map(c => c.id)), stem = id.replace(/\.\d+$/, '')
  let n = 2
  while (used.has(`${stem}.${n}`)) n++
  return `${stem}.${n}`
}

/**
 * Carry the end of a curve nearest to p on, straight or along its circle, until
 * it meets another curve. undefined when there is nothing ahead of it.
 */
export function extend(curves: Curve[], p: Pt, reach: number): Edit | undefined {
  const index = pick(curves, p, reach)
  if (index < 0) return
  const c = curves[index]
  if (c.kind === 'circle') return
  const flip = nearest(c, p).t < .5, from = flip ? reverse(c) : c
  const size = Math.max(...curves.map(o => o.kind === 'line' ? Math.max(...o.a.map(Math.abs), ...o.b.map(Math.abs)) : Math.max(...o.c.map(Math.abs)) + o.r))
  const ahead: Line | Arc = from.kind === 'line' ? line(from.b, add(from.b, tangentAt(from, 1), 4 * size + lengthOf(from)), c.id)
    : arc(from.c, from.r, from.start + from.sweep, Math.sign(from.sweep) * (360 - Math.abs(from.sweep)), c.id)
  let best = Infinity
  const least = 1e-6 / lengthOf(ahead)
  curves.forEach((o, i) => {
    if (i === index) return
    for (const { ta } of intersect(ahead, o)) if (ta > least && ta < best) best = ta
    // Two ends on one line or one circle meet end to end, which is no crossing.
    if (o.kind !== 'circle') for (const e of [startOf(o), endOf(o)]) { const at = nearest(ahead, e); if (at.d < 1e-6 && at.t > least && at.t < best) best = at.t }
  })
  if (best === Infinity || ahead.kind === 'arc' && best > 1 - least) return
  const piece = cut(ahead, 0, best)
  const longer: Curve = from.kind === 'line' ? { ...from, b: endOf(piece) } : { ...from, sweep: from.sweep + (piece as Arc).sweep }
  return { curves: curves.map((o, i) => i === index ? flip ? reverse(longer) : longer : o), piece, index }
}

/** Two lines carried on, or cut back, to the corner where they cross. The ends nearest to that corner move. */
export function meet(a: Line, b: Line): [Line, Line] | undefined {
  const u = sub(a.b, a.a), v = sub(b.b, b.a), k = cross(u, v)
  if (Math.abs(k) < 1e-9 * Math.hypot(...u) * Math.hypot(...v)) return
  const p = add(a.a, u, cross(sub(b.a, a.a), v) / k)
  const to = (l: Line): Line => distance(l.a, p) < distance(l.b, p) ? { ...l, a: p } : { ...l, b: p }
  const [x, y] = [to(a), to(b)]
  return lengthOf(x) > 1e-9 && lengthOf(y) > 1e-9 ? [x, y] : undefined
}
