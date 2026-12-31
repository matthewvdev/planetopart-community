/**
 * Outlines from drawing files, and the curves they were meant to be.
 *
 * SVG and DXF files write down everything as lines, stretched circles and cubic curves. A circle often comes as four
 * cubics, a side of a box as three lines after each other, and where a shape closes there is a speck of a line that
 * makes up for rounding. piecesOf() gives lines, arcs, circles and ellipses again. A cubic that is none of these stays
 * exactly what it is. Nothing moves further than the last digit of the file, or a share of 0.00035 of a radius, which
 * is how well four cubics can draw a circle.
 *
 * Pure functions, millimetres, angles in radians.
 */
import {
  add,
  circleThrough,
  cross,
  distance,
  dot,
  line,
  sub,
  type Arc,
  type Box,
  type Pt,
} from './sketchTools.ts'
import { cubicAt, ellipseOf, type Cubic, type Piece } from './smooth.ts'

/** c + u cos t + v sin t: any circle that was moved, turned, stretched or slanted. */
export interface Oval {
  c: Pt
  u: Pt
  v: Pt
  from: number
  to: number
}
/** One curve of an outline, from a to b. */
export type Part = { a: Pt; b: Pt } & (
  { kind: 'line' } | { kind: 'cubic'; p: Cubic } | ({ kind: 'oval' } & Oval)
)
export interface Outline {
  parts: Part[]
  closed: boolean
}
/** x' = a x + c y + e, y' = b x + d y + f. */
export type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number]

export const TAU = 2 * Math.PI
export const straight = (a: Pt, b: Pt): Part => ({ kind: 'line', a, b })
export const cubic = (p: Cubic): Part => ({ kind: 'cubic', a: p[0], b: p[3], p })
export const onOval = ({ c, u, v }: Pick<Oval, 'c' | 'u' | 'v'>, t: number): Pt =>
  add(add(c, u, Math.cos(t)), v, Math.sin(t))
export function oval(c: Pt, u: Pt, v: Pt, from = 0, to = TAU, a?: Pt, b?: Pt): Part {
  const k = { kind: 'oval' as const, c, u, v, from, to }
  return { ...k, a: a ?? onOval(k, from), b: b ?? onOval(k, to) }
}
export const turnTo = ([a, b, c, d]: Matrix, [x, y]: Pt): Pt => [a * x + c * y, b * x + d * y]
export const move = (m: Matrix, p: Pt): Pt => add([m[4], m[5]], turnTo(m, p))
/** The same part somewhere else. */
export function mapPart(p: Part, m: Matrix): Part {
  const [a, b] = [move(m, p.a), move(m, p.b)]
  if (p.kind === 'line') return straight(a, b)
  if (p.kind === 'cubic') return { kind: 'cubic', a, b, p: [a, move(m, p.p[1]), move(m, p.p[2]), b] }
  return { ...p, a, b, c: move(m, p.c), u: turnTo(m, p.u), v: turnTo(m, p.v) }
}
const placeOn = (p: Part, t: number): Pt =>
  p.kind === 'cubic'
    ? cubicAt(p.p, t)
    : p.kind === 'oval'
      ? onOval(p, p.from + (p.to - p.from) * t)
      : add(p.a, sub(p.b, p.a), t)
/** Corners along a part, without its last one: to find out what is inside. */
export function corners(p: Part): Pt[] {
  const n =
    p.kind === 'line'
      ? 1
      : p.kind === 'cubic'
        ? 24
        : Math.max(8, Math.ceil((Math.abs(p.to - p.from) / TAU) * 96))
  return Array.from({ length: n }, (_, i) => (i ? placeOn(p, i / n) : p.a))
}

/** How often outlines go around a place. */
export function windings(rings: Pt[][], [x, y]: Pt): number {
  let n = 0
  for (const ring of rings)
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length]
      if (a[1] <= y === b[1] <= y) return
      const up = b[1] > a[1],
        side = (b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])
      if (up ? side > 0 : side < 0) n += up ? 1 : -1
    })
  return n
}

export const NOWHERE: Box = [Infinity, Infinity, -Infinity, -Infinity]
const around = (points: Pt[], [a, b, c, d]: Box): Box => {
  for (const [x, y] of points) [a, b, c, d] = [Math.min(a, x), Math.min(b, y), Math.max(c, x), Math.max(d, y)]
  return [a, b, c, d]
}
/** The box around a part, and around what is in it already. */
export function reach(box: Box, p: Part): Box {
  const points = [p.a, p.b]
  for (const k of [0, 1] as const) {
    if (p.kind === 'cubic') {
      // It turns back where its slope is 0.
      const [a, b, c, d] = p.p.map((q) => q[k]),
        [x, y, z] = [d - a + 3 * (b - c), 2 * (a - 2 * b + c), b - a],
        root = Math.sqrt(y * y - 4 * x * z),
        size = Math.abs(a - b) + Math.abs(b - c) + Math.abs(c - d)
      for (const t of Math.abs(x) > 1e-9 * size ? [(root - y) / (2 * x), (-root - y) / (2 * x)] : [-z / y])
        if (t > 0 && t < 1) points.push(cubicAt(p.p, t))
    } else if (p.kind === 'oval') {
      const t = Math.atan2(p.v[k], p.u[k]),
        [lo, hi] = [Math.min(p.from, p.to), Math.max(p.from, p.to)]
      for (let q = t + Math.PI * Math.ceil((lo - t) / Math.PI); q < hi; q += Math.PI) points.push(onOval(p, q))
    }
  }
  return around(points, box)
}
export const boxOf = (parts: Part[]) => parts.reduce(reach, NOWHERE)

// ---------------------------------------------------------------- outlines as corners

export const ringArea = (ring: Pt[]) =>
  ring.reduce((s, p, i) => s + cross(p, ring[(i + 1) % ring.length]), 0) / 2
/** Whether a place is inside an outline. */
export const inRing = ([x, y]: number[], ring: number[][]) =>
  ring.reduce((odd, a, i) => {
    const b = ring[(i + 1) % ring.length]
    return a[1] > y !== b[1] > y && x < a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]) ? !odd : odd
  }, false)
/** Whether two outlines cross or touch. */
export function meet(a: number[][], b: number[][]): boolean {
  const [p, q] = [around(a as Pt[], NOWHERE), around(b as Pt[], NOWHERE)]
  if (p[0] > q[2] || q[0] > p[2] || p[1] > q[3] || q[1] > p[3]) return false
  // Only sides that reach into the box of the other one can.
  const near = (ring: number[][], [x0, y0, x1, y1]: number[]) =>
    ring.flatMap((s, i): [Pt, Pt][] => {
      const e = ring[(i + 1) % ring.length]
      return Math.max(s[0], e[0]) < x0 ||
        Math.min(s[0], e[0]) > x1 ||
        Math.max(s[1], e[1]) < y0 ||
        Math.min(s[1], e[1]) > y1
        ? []
        : [[s as Pt, e as Pt]]
    })
  const sides = near(b, p)
  return near(a, q).some(([s, e]) =>
    sides.some(([u, v]) => {
      if (
        Math.max(s[0], e[0]) < Math.min(u[0], v[0]) ||
        Math.max(u[0], v[0]) < Math.min(s[0], e[0]) ||
        Math.max(s[1], e[1]) < Math.min(u[1], v[1]) ||
        Math.max(u[1], v[1]) < Math.min(s[1], e[1])
      )
        return false
      const [w, z] = [sub(e, s), sub(v, u)]
      return cross(w, sub(u, s)) * cross(w, sub(v, s)) <= 0 && cross(z, sub(s, u)) * cross(z, sub(e, u)) <= 0
    }),
  )
}

// ---------------------------------------------------------------- what the curves were meant to be

/** A part on its way to what it was meant to be. */
interface Step {
  part: Part
  /** Places on the curve of the file, which whatever takes its part has to pass. */
  was: Pt[]
  /** How far its ends were moved to take in a speck. */
  moved: number
  /** How far off the cubics are that drew it. */
  off: number
  /** What the file drew it with. */
  drew: Part[]
}
/** mm. Shorter than this is a leftover of rounding. */
const DUST = 0.002
/** mm. A corner this close to the straight way from its neighbour to the next one is none. */
const LEVEL = 0.0005
/** How far a cubic can be off when it stands for an arc: 0.00027 of the radius for a quarter, and far less for less. */
const drawn = (r: number, turn: number) => 3.5e-4 * r * Math.min(1, Math.abs(turn) / (Math.PI / 2)) ** 6
const longest = (p: Part) =>
  p.kind === 'cubic'
    ? distance(p.a, p.p[1]) + distance(p.p[1], p.p[2]) + distance(p.p[2], p.b)
    : p.kind === 'line'
      ? distance(p.a, p.b)
      : Math.abs(p.to - p.from) * Math.max(Math.hypot(...p.u), Math.hypot(...p.v))
const withEnd = (p: Part, b: Pt): Part => (p.kind === 'cubic' ? cubic([p.a, p.p[1], p.p[2], b]) : { ...p, b })
const withStart = (p: Part, a: Pt): Part => (p.kind === 'cubic' ? cubic([a, p.p[1], p.p[2], p.b]) : { ...p, a })

/** Its half axes at right angles, the longer one first. */
function axes({ u, v }: Pick<Oval, 'u' | 'v'>): [Pt, Pt] {
  const t = Math.atan2(2 * dot(u, v), dot(u, u) - dot(v, v)) / 2,
    at = (k: number) => onOval({ c: [0, 0], u, v }, k),
    [p, q] = [at(t), at(t + Math.PI / 2)]
  return Math.hypot(...p) >= Math.hypot(...q) ? [p, q] : [q, p]
}
/** Whether all places are on the oval, as well as the file can tell. off: what its cubics miss it by. */
function passes(o: Pick<Oval, 'c' | 'u' | 'v'>, places: Pt[], tol: number, off: number): boolean {
  const [u, v] = axes(o),
    [long, small] = [Math.hypot(...u), Math.hypot(...v)],
    room = Math.max(off, Math.min(tol, small / 20), 1e-7 * (1 + small))
  return places.every((p) => {
    const w = sub(p, o.c),
      [x, y] = [dot(w, u) / long ** 2, dot(w, v) / small ** 2],
      r = Math.hypot(x, y)
    // How far off it is in shares of the oval, over how fast that grows on the way out.
    return Math.abs(r - 1) * r <= room * Math.hypot(x / long, y / small)
  })
}
/** An oval through a and b, which is where this part begins and ends, going by way of m. */
function between(o: Pick<Oval, 'c' | 'u' | 'v'>, a: Pt, m: Pt, b: Pt): Part & Oval {
  const area = cross(o.u, o.v),
    at = (p: Pt) => Math.atan2(cross(o.u, sub(p, o.c)) / area, cross(sub(p, o.c), o.v) / area),
    from = at(a),
    on = (p: Pt) => (((at(p) - from) % TAU) + TAU) % TAU,
    to = on(m) < on(b) ? on(b) : on(b) - TAU
  return { kind: 'oval', ...o, from, to: from + to, a, b }
}
const round = (c: Pt, r: number) => ({ c, u: [r, 0] as Pt, v: [0, r] as Pt })

/** The arc a cubic stands for, if it is one. */
function asOval(p: Cubic, was: Pt[], tol: number): Pick<Step, 'part' | 'off'> | undefined {
  const [a, b, c, d] = p,
    [u, v] = [sub(b, a), sub(c, d)],
    [m, n, size] = [Math.hypot(...u), Math.hypot(...v), distance(a, d)],
    middle = cubicAt(p, 0.5)
  if (!m || !n || !size || Math.abs(cross(u, v)) < 1e-6 * m * n) return
  // As much bent on both sides: a circle.
  const o = Math.abs(m - n) <= 0.02 * m + 3 * tol && circleThrough(a, middle, d)
  if (o) {
    const arc = between(round(o.c, o.r), a, middle, d),
      // It also has to set off and to arrive like the circle does.
      along = (q: Pt, w: Pt, l: number) => Math.abs(dot(sub(q, o.c), w)) <= o.r * (0.004 * l + 1.5 * tol)
    const turn = arc.to - arc.from,
      off = drawn(o.r, turn)
    if (Math.abs(turn) < 1.75 && along(a, u, m) && along(d, v, n) && passes(arc, was, tol, off))
      return { part: arc, off }
  }
  // A quarter of an ellipse: the handles are 0.5523 of its half axes.
  const w = sub(a, d),
    k = dot(sub(v, u), w) / (size * size)
  if (Math.abs(k - 0.5523) > 0.0016 + (3 * tol) / size) return
  const at = (q: Pt, w: Pt): Pt => add(q, w, -1 / 0.5523),
    [x, y] = [at(a, v), at(d, u)],
    center: Pt = [(x[0] + y[0]) / 2, (x[1] + y[1]) / 2],
    [g, h] = [sub(a, center), sub(d, center)]
  if (Math.abs(dot(g, h)) > 0.01 * Math.hypot(...g) * Math.hypot(...h)) return
  const part = between({ c: center, u: g, v: h }, a, middle, d),
    off = drawn(Math.min(Math.hypot(...g), Math.hypot(...h)), Math.PI / 2)
  return passes(part, was, tol, off) ? { part, off } : undefined
}
/** The circle nearest to many places. */
function circleNear(places: Pt[]): { c: Pt; r: number } | undefined {
  const n = places.length,
    mid = places.reduce<Pt>((s, p) => add(s, p, 1 / n), [0, 0])
  let [xx, xy, yy, xz, yz] = [0, 0, 0, 0, 0]
  for (const p of places) {
    const [x, y] = sub(p, mid),
      z = x * x + y * y
    ;[xx, xy, yy, xz, yz] = [xx + x * x, xy + x * y, yy + y * y, xz + x * z, yz + y * z]
  }
  const det = 2 * (xx * yy - xy * xy)
  if (!(det > 1e-9 * xx * yy)) return
  const c = add(mid, [(xz * yy - yz * xy) / det, (yz * xx - xz * xy) / det])
  return { c, r: places.reduce((s, p) => s + distance(p, c), 0) / n }
}
/** The circle or the ellipse a closed outline is all around. */
function wholeOval(steps: Step[], tol: number): Part | undefined {
  if (steps.some((s) => s.part.kind === 'line')) return
  const was = steps.flatMap((s) => s.was),
    { a } = steps[0].part,
    // As many cubics share the turn.
    share = steps.every((s) => s.part.kind === 'oval') ? 0 : TAU / steps.length
  let area = 0
  was.forEach((p, i) => (area += cross(sub(p, a), sub(was[(i + 1) % was.length], a)) / 2))
  const all = (o: Pick<Oval, 'c' | 'u' | 'v'>): Part | undefined => {
    const [u, v] = axes(o),
      small = Math.hypot(...v)
    // It has to go around once, not back and forth.
    if (
      !passes(o, was, tol, drawn(small, share)) ||
      Math.abs(Math.abs(area) / (Math.PI * small * Math.hypot(...u)) - 1) > 0.1
    )
      return
    return { kind: 'oval', ...o, from: 0, to: area > 0 === cross(o.u, o.v) > 0 ? TAU : -TAU, a, b: a }
  }
  const o = circleNear(was),
    found = o && all(round(o.c, o.r))
  if (found) return found
  const e = ellipseOf({ points: was }, Infinity)
  if (!e) return
  const u = sub(e.tip, e.c),
    k = e.other / Math.hypot(...u)
  return all({ c: e.c, u, v: [-u[1] * k, u[0] * k] })
}
/** Two parts that follow each other, as one. */
function joined(one: Step, two: Step, tol: number): Step | undefined {
  const [p, q] = [one.part, two.part],
    was = [...one.was, ...two.was],
    rest = {
      was,
      moved: Math.max(one.moved, two.moved),
      off: Math.max(one.off, two.off),
      drew: [...one.drew, ...two.drew],
    }
  if (p.kind === 'line' && q.kind === 'line') {
    const w = sub(q.b, p.a),
      n = Math.hypot(...w)
    if (n < DUST || dot(sub(p.b, p.a), sub(q.b, q.a)) <= 0) return
    return was.every((k) => Math.abs(cross(w, sub(k, p.a))) <= LEVEL * n)
      ? { part: straight(p.a, q.b), ...rest }
      : undefined
  }
  if (p.kind !== 'oval' || q.kind !== 'oval') return
  const way = (o: Oval) => Math.sign(cross(o.u, o.v) * (o.to - o.from)),
    sweep = Math.abs(p.to - p.from) + Math.abs(q.to - q.from)
  if (way(p) !== way(q) || sweep > 6) return
  const [[u, v], [g, h]] = [axes(p), axes(q)],
    [r, s] = [Math.hypot(...u), Math.hypot(...v)],
    alike = (a: number, b: number) => Math.abs(a - b) <= 0.03 * s + 4 * tol
  if (!alike(r, Math.hypot(...g)) || !alike(s, Math.hypot(...h)) || distance(p.c, q.c) > 0.03 * s + 4 * tol)
    return
  if (r - s <= 1e-3 * r) {
    // Through both ends, and through the place furthest from the straight way between them.
    const w = sub(q.b, p.a),
      far = was.reduce((a, b) => (Math.abs(cross(w, sub(b, p.a))) > Math.abs(cross(w, sub(a, p.a))) ? b : a)),
      o = circleThrough(p.a, far, q.b)
    if (!o || !passes(round(o.c, o.r), was, tol, rest.off)) return
    return { part: between(round(o.c, o.r), p.a, far, q.b), ...rest }
  }
  // An ellipse has to be the same one already, or its ends would no longer be on it.
  const same =
    distance(p.c, q.c) < 1e-7 * r &&
    Math.abs(r - Math.hypot(...g)) < 1e-7 * r &&
    Math.abs(s - Math.hypot(...h)) < 1e-7 * r
  return same && Math.abs(cross(u, g)) < 1e-6 * r * r ? { part: between(p, p.a, p.b, q.b), ...rest } : undefined
}
/** grain: how far a place in the file can be from where it was meant, because of its last digit. */
function meant({ parts, closed }: Outline, grain: number): Part[] {
  const tol = Math.min(grain, 0.05),
    speck = Math.max(DUST, 1.1 * grain)
  const steps = parts.flatMap((p): Step[] => {
    const n = longest(p),
      part = n <= DUST ? straight(p.a, p.b) : p
    return n > 0 ? [{ part, was: [], moved: 0, off: 0, drew: [part] }] : []
  })
  for (let i = 0; i < steps.length && steps.length > 1;) {
    const { part } = steps[i],
      n = longest(part),
      // Something much longer takes it in. Dust also gathers with the dust beside it.
      takes = (s?: Step) =>
        !!s &&
        (n < 1e-6 ||
          (s.part.kind !== 'oval' &&
            (longest(s.part) > 10 * n
              ? s.moved + n <= speck
              : Math.max(n, longest(s.part)) <= DUST && s.moved + n <= 2 * DUST))),
      before = closed || i ? steps.at(i - 1) : undefined,
      after = closed || i < steps.length - 1 ? steps[(i + 1) % steps.length] : undefined,
      to = n > speck ? undefined : takes(before) ? before : takes(after) ? after : undefined
    if (!to) {
      i++
      continue
    }
    to.part = to === before ? withEnd(to.part, part.b) : withStart(to.part, part.a)
    to.drew = [to.part]
    to.moved += n
    steps.splice(i, 1)
  }
  for (const s of steps)
    s.was =
      s.part.kind === 'line'
        ? [s.part.a, s.part.b]
        : [0, 0.12, 0.27, 0.4, 0.5, 0.6, 0.73, 0.88, 1].map((t) => placeOn(s.part, t))
  const all = closed && steps.length > 1 && wholeOval(steps, tol)
  if (all) return [all]
  for (const s of steps) {
    if (s.part.kind !== 'cubic') continue
    const [a, b, c, d] = s.part.p,
      w = sub(d, a),
      n = Math.hypot(...w),
      level = (q: Pt) => {
        const k = dot(w, sub(q, a)) / n
        return Math.abs(cross(w, sub(q, a))) / n <= LEVEL && k >= -LEVEL && k <= n + LEVEL
      }
    if (n > DUST && level(b) && level(c)) Object.assign(s, { part: straight(a, d), drew: [straight(a, d)] })
    else Object.assign(s, asOval(s.part.p, s.was, tol))
  }
  const out: Step[] = []
  for (const s of steps) {
    const one = out.length && joined(out.at(-1)!, s, tol)
    if (one) out[out.length - 1] = one
    else out.push(s)
  }
  const one = closed && out.length > 1 && joined(out.at(-1)!, out[0], tol)
  // Any curve looks like an arc over a short way. Only one that turns far enough was meant to be one.
  return (one ? [one, ...out.slice(1, -1)] : out).flatMap((s) =>
    s.part.kind === 'oval' && Math.abs(s.part.to - s.part.from) < 0.35 ? s.drew : [s.part],
  )
}
/** Handles much longer than the way they lead would run wild when an end is moved. */
function calm([a, b, c, d]: Cubic, depth = 0): Cubic[] {
  if (depth > 2 || Math.max(distance(a, b), distance(c, d)) <= 2 * distance(a, d)) return [[a, b, c, d]]
  const mid = (p: Pt, q: Pt): Pt => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2],
    [e, f, g] = [mid(a, b), mid(b, c), mid(c, d)],
    [h, k] = [mid(e, f), mid(f, g)],
    m = mid(h, k)
  return [...calm([a, e, h, m], depth + 1), ...calm([m, k, g, d], depth + 1)]
}
function pieceOf(p: Part): Piece[] {
  if (p.kind === 'line') return [line(p.a, p.b)]
  if (p.kind === 'cubic') return calm(p.p).map((k) => ({ kind: 'bezier', p: k }))
  const [u, v] = axes(p),
    [long, other] = [Math.hypot(...u), Math.hypot(...v)],
    full = Math.abs(p.to - p.from) > TAU - 1e-9,
    ccw = cross(p.u, p.v) * (p.to - p.from) > 0
  if (!(other > 1e-6 * long)) return [line(p.a, p.b)]
  if (long - other > (full ? 1e-6 : 1e-7) * long)
    return [
      {
        kind: 'ellipse',
        c: p.c,
        tip: add(p.c, u),
        other,
        ...(full ? {} : { ends: ccw ? [p.a, p.b] : [p.b, p.a] }),
      },
    ]
  if (full) return [{ kind: 'circle', c: p.c, r: (long + other) / 2 }]
  const deg = (q: Pt) => (Math.atan2(q[1] - p.c[1], q[0] - p.c[0]) * 180) / Math.PI,
    turn = (((deg(p.b) - deg(p.a)) % 360) + 360) % 360
  return [
    {
      kind: 'arc',
      c: p.c,
      r: distance(p.c, p.a),
      start: (deg(p.a) + 360) % 360,
      sweep: ccw ? turn : turn - 360,
    } satisfies Arc,
  ]
}
export const piecesOf = (o: Outline, grain = 0): Piece[] =>
  meant(o, grain)
    .flatMap(pieceOf)
    .filter((p) => p.kind !== 'line' || distance(p.a, p.b) > 0)
