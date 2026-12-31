import {
  boundsOf,
  cross,
  distance,
  endOf,
  lengthOf,
  loopArea,
  reverse,
  startOf,
  sub,
  type Curve,
  type Pt,
} from './sketchTools.ts'
import { onEllipse } from './smooth.ts'

// The trim angles are parameters on the unit circle before the two axes are
// scaled. A negative sweep follows the same convention as a circular arc.
export type OvalTrim = { kind: 'ellipse'; c: Pt; tip: Pt; other: number; start: number; sweep: number }
export type OutlineEdge = Curve | OvalTrim
export const wholeOval = (o: OvalTrim) => Math.abs(Math.abs(o.sweep) - 360) < 1e-7
export const ovalPoint = (o: OvalTrim, angle: number) => onEllipse(o.c, o.tip, o.other, angle).p
export const firstOf = (e: OutlineEdge): Pt => (e.kind === 'ellipse' ? ovalPoint(e, e.start) : startOf(e))
export const lastOf = (e: OutlineEdge): Pt =>
  e.kind === 'ellipse' ? ovalPoint(e, e.start + e.sweep) : endOf(e)
export const turnEdge = (e: OutlineEdge): OutlineEdge =>
  e.kind === 'ellipse' ? { ...e, start: e.start + e.sweep, sweep: -e.sweep } : reverse(e)
export const degrees = Math.PI / 180

export function outlineArea(loop: OutlineEdge[]) {
  let sum = 0
  for (const e of loop) {
    if (e.kind !== 'ellipse') {
      sum += loopArea([e])
      continue
    }
    // Integral of (x dy - y dx) / 2 for a translated, rotated ellipse.
    sum += (cross(e.c, sub(lastOf(e), firstOf(e))) + distance(e.c, e.tip) * e.other * e.sweep * degrees) / 2
  }
  return sum
}

export function outlineBounds(edges: OutlineEdge[]) {
  const box = boundsOf(edges.filter((e): e is Curve => e.kind !== 'ellipse'))
  function include([x, y]: Pt) {
    box[0] = Math.min(box[0], x)
    box[1] = Math.min(box[1], y)
    box[2] = Math.max(box[2], x)
    box[3] = Math.max(box[3], y)
  }
  for (const e of edges) {
    if (e.kind !== 'ellipse') continue
    include(firstOf(e))
    include(lastOf(e))
    const [u, v] = sub(e.tip, e.c),
      k = e.other / Math.hypot(u, v)
    const start = e.start + Math.min(e.sweep, 0)
    // Solve the x and y derivative separately. A rotated ellipse rarely
    // reaches its axis-aligned extrema at its own four tips.
    for (const angle of [Math.atan2(-v * k, u), Math.atan2(u * k, v)]) {
      for (const t of [angle / degrees, angle / degrees + 180]) {
        if ((((t - start) % 360) + 360) % 360 <= Math.abs(e.sweep) + 1e-9) include(ovalPoint(e, t))
      }
    }
  }
  return box
}
export function outlineLength(e: OutlineEdge) {
  if (e.kind !== 'ellipse') return lengthOf(e)
  const a = distance(e.c, e.tip),
    b = e.other
  const speed = (t: number) => Math.hypot(a * Math.sin(t), b * Math.cos(t))
  // Adaptive Simpson integration with quadrants split upfront for highly
  // eccentric profiles. Compare two half steps with a single full step.
  const integral = (u: number, v: number, left: number, mid: number, right: number, depth: number): number => {
    const m = (u + v) / 2,
      f = speed((u + m) / 2),
      g = speed((m + v) / 2)
    const full = ((left + 4 * mid + right) * (v - u)) / 6
    const both = ((left + 4 * f + 2 * mid + 4 * g + right) * (v - u)) / 12
    if (depth >= 15 || Math.abs(both - full) < 1e-9 * Math.max(1, both)) return both + (both - full) / 15
    return integral(u, m, left, f, mid, depth + 1) + integral(m, v, mid, g, right, depth + 1)
  }
  const n = Math.max(1, Math.ceil(Math.abs(e.sweep) / 90)),
    h = (Math.abs(e.sweep) * degrees) / n
  const start = (e.start + Math.min(e.sweep, 0)) * degrees
  let length = 0
  for (let i = 0; i < n; i++) {
    const t = start + h * i
    length += integral(t, t + h, speed(t), speed(t + h / 2), speed(t + h), 0)
  }
  return length
}
