import type { Pick, SketchDoc } from './sketch.ts'
import { validPlane, type Plane } from './planes.ts'
import type { Curve, Pt } from './sketchTools.ts'
import { validSplines, type Splines } from './smooth.ts'
import { textOf } from './lettering.ts'

export interface WireSketch {
  sketch?: SketchDoc
  id: string
  name: string
  hidden: boolean
  plane: Plane
  level: number
  support?: string
  on?: import('./faces.ts').FaceRef
  curves: Curve[]
  /** Construction curves, by name. A spline or a text has one name, however many curves it is drawn with. */
  guides: string[]
}
/** Curves a sketch can hold. */
export const LIMIT = 2000
export const isGuide = (s: { guides: string[] }, c: Curve) => s.guides.includes(textOf(c.id))
export const names = (curves: Curve[]) => new Set(curves.map((c) => textOf(c.id)))
export interface Sweep {
  path: Curve[]
  profile: 'round' | 'rectangle'
  width: number
  depth: number
  wall: number
  /** The splines in the path. */
  splines?: Splines
}
const id = (s: unknown) => typeof s === 'string' && /^[a-zA-Z0-9_.~-]{1,96}$/.test(s)
const coord = (n: number) => Number.isFinite(n) && Math.abs(n) <= 100000
const pt = (p: Pt) => Array.isArray(p) && p.length === 2 && p.every(coord)
export function validCurve(c: Curve) {
  if (!c || typeof c !== 'object' || (c.id !== undefined && !id(c.id))) return false
  if (c.kind === 'line') return pt(c.a) && pt(c.b) && Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]) > 0.000001
  if (c.kind !== 'circle' && c.kind !== 'arc') return false
  // The center of an arc that hardly bends is far away.
  if (!Array.isArray(c.c) || c.c.length !== 2 || c.r <= 0.000001) return false
  if (![...c.c, c.r].every((n) => Number.isFinite(n) && Math.abs(n) <= 1e7)) return false
  return (
    c.kind === 'circle' ||
    (coord(c.start) && Number.isFinite(c.sweep) && Math.abs(c.sweep) > 1e-7 && Math.abs(c.sweep) < 360.00000001)
  )
}
export function validSketch(s: WireSketch) {
  if (
    !s ||
    !id(s.id) ||
    typeof s.name !== 'string' ||
    s.name.length > 64 ||
    typeof s.hidden !== 'boolean' ||
    !coord(s.level) ||
    !validPlane(s.plane) ||
    (s.support !== undefined && !id(s.support)) ||
    !Array.isArray(s.curves) ||
    s.curves.length > 40 * LIMIT ||
    !s.curves.every((c) => validCurve(c) && id(c.id))
  )
    return false
  const own = names(s.curves)
  return (
    own.size <= LIMIT &&
    new Set(s.curves.map((c) => c.id)).size === s.curves.length &&
    Array.isArray(s.guides) &&
    s.guides.length <= LIMIT &&
    s.guides.every((i) => own.has(i))
  )
}
export function validSweep(s: Sweep) {
  return (
    s &&
    ['round', 'rectangle'].includes(s.profile) &&
    [s.width, s.depth].every((n) => Number.isFinite(n) && n >= 0.1 && n <= 10000) &&
    (s.profile !== 'round' || s.depth === s.width) &&
    Number.isFinite(s.wall) &&
    s.wall >= 0 &&
    2 * s.wall < Math.min(s.width, s.depth) &&
    Array.isArray(s.path) &&
    s.path.length > 0 &&
    s.path.length <= 2048 &&
    s.path.every(validCurve) &&
    (s.splines === undefined || validSplines(s.splines))
  )
}

export interface PathLink {
  path: string
  picks: Pick[]
  holes: string[]
  stale?: boolean
}
export function validLink(link: PathLink) {
  return (
    link &&
    id(link.path) &&
    (link.stale === undefined || typeof link.stale === 'boolean') &&
    Array.isArray(link.holes) &&
    link.holes.length < 500 &&
    link.holes.every(id) &&
    Array.isArray(link.picks) &&
    link.picks.length > 0 &&
    link.picks.length <= 2000 &&
    link.picks.every((p) => p && id(p.id) && pt(p.at))
  )
}
