/**
 * Sketch planes in any direction.
 *
 * A plane says which way it faces, not where it is. 'xy', 'xz' and 'yz' stay what they were. Any other one is
 * written '@30,45': it faces 30 degrees around from the X axis, counterclockwise as seen from the top, and leans
 * 45 degrees away from the top. '@30,90' is the wall of a part turned by 30 degrees. Where a sketch lies is its
 * level, as before: the distance from the origin along the way the plane faces.
 *
 *   planeOf(normal)               the plane a flat face lies in, and on which side of it the material ends
 *   toWorld(plane, [x, y, z])     from the sketch to the model
 *   toPlane(plane, point)         and back
 *   viewOf(plane, side)           camera angles for looking straight at it
 *   carry(part, motion)           turn or move a part in space: only plane, x, y, z and rotation change
 *
 * Every plane is a right-handed frame. z points out of it, x runs level with the ground, y goes up the slope.
 * That is what xz and yz always had, so nothing changes for the three main planes, to the last digit.
 * Pure functions, millimetres and degrees.
 */
export type Vec3 = [x: number, y: number, z: number]
export type Plane = 'xy' | 'xz' | 'yz' | `@${string}`
export interface Frame {
  x: Vec3
  y: Vec3
  z: Vec3
}

const RAD = Math.PI / 180
/** Angles are kept to 1e-10 degrees. Ten metres from the origin that is less than 0.00002 mm. */
const tidy = (n: number) => Math.round(n * 1e10) / 1e10 + 0
/** This close to a main plane, in degrees, a direction is that plane. It is the noise of a calculation, not a slope. */
const NOISE = 1e-7
/** Exact at quarter turns, so that square parts stay square to the last digit. */
const quarter = (deg: number) => (deg % 90 === 0 ? (((deg / 90) % 4) + 4) % 4 : -1)
const sin = (deg: number) => [0, 1, 0, -1][quarter(deg)] ?? Math.sin(deg * RAD)
const cos = (deg: number) => [1, 0, -1, 0][quarter(deg)] ?? Math.cos(deg * RAD)
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const flip = ([x, y, z]: Vec3): Vec3 => [-x, -y, -z]
const clean = (v: Vec3): Vec3 => [v[0] + 0, v[1] + 0, v[2] + 0]

const main: Record<string, Frame> = {
  xy: { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] },
  xz: { x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] },
  yz: { x: [0, 1, 0], y: [0, 0, 1], z: [1, 0, 0] },
}
/** One of the three that are always there. */
export const isMain = (plane: Plane = 'xy') => plane in main
const angles = (plane: string) => /^@(-?\d+(?:\.\d+)?),(\d+(?:\.\d+)?)$/.exec(plane)?.slice(1).map(Number)

const frames = new Map<string, Frame>()
export function frameOf(plane: Plane = 'xy'): Frame {
  const known = main[plane] ?? frames.get(plane)
  if (known) return known
  const at = angles(plane)
  if (!at) throw Error('Unknown sketch plane.')
  const [turn, lean] = at,
    z: Vec3 = [sin(lean) * cos(turn), sin(lean) * sin(turn), cos(lean)],
    x: Vec3 = [-sin(turn), cos(turn), 0],
    frame = { x: clean(x), y: clean(cross(z, x)), z: clean(z) }
  if (frames.size > 5000) frames.clear()
  frames.set(plane, frame)
  return frame
}
/** From the sketch to the model. Works for directions too, as every frame starts at the origin. */
export function toWorld(plane: Plane | undefined, [x, y, z]: Vec3): Vec3 {
  if (!plane || plane === 'xy') return [x, y, z]
  if (plane === 'xz') return [x, -z, y]
  if (plane === 'yz') return [z, x, y]
  const f = frameOf(plane)
  return [
    f.x[0] * x + f.y[0] * y + f.z[0] * z,
    f.x[1] * x + f.y[1] * y + f.z[1] * z,
    f.x[2] * x + f.y[2] * y + f.z[2] * z,
  ]
}
/** From the model to the sketch: x and y in the plane, z is the level. */
export function toPlane(plane: Plane | undefined, p: Vec3): Vec3 {
  const [x, y, z] = p
  if (!plane || plane === 'xy') return [x, y, z]
  if (plane === 'xz') return [x, z, -y]
  if (plane === 'yz') return [y, z, x]
  const f = frameOf(plane)
  return [dot(f.x, p), dot(f.y, p), dot(f.z, p)]
}
/** The plane that faces exactly this way. The direction need not have length one. */
export function planeFacing([x, y, z]: Vec3): Plane {
  const flat = Math.hypot(x, y),
    lean = tidy(Math.atan2(flat, z) / RAD)
  if (!Number.isFinite(lean) || flat + Math.abs(z) === 0) throw Error('A plane needs a direction.')
  if (lean < NOISE) return 'xy'
  // Straight down has no direction around. This keeps its x the same as on the top.
  if (lean > 180 - NOISE) return '@-90,180'
  let turn = tidy(Math.atan2(y, x) / RAD)
  if (turn <= -180) turn = 180
  const upright = Math.abs(lean - 90) < NOISE
  if (upright && Math.abs(turn + 90) < NOISE) return 'xz'
  if (upright && Math.abs(turn) < NOISE) return 'yz'
  return `@${text(turn)},${text(upright ? 90 : lean)}`
}
const text = (n: number) => (String(n).includes('e') ? n.toFixed(10).replace(/0+$/, '') : String(n))
/** The same plane seen from behind. x and z turn around, y stays, except on a level plane, where y turns and x stays. */
export const opposite = (plane: Plane = 'xy'): Plane => planeFacing(flip(frameOf(plane).z))
/**
 * The plane of a flat face, from the direction out of the material. On a main plane the side says which way that
 * is, as it always did: the back of a box lies in xz with side -1. Everywhere else the plane itself faces out.
 */
export function planeOf(out: Vec3): { plane: Plane; side: 1 | -1 } {
  const plane = planeFacing(out)
  if (!isMain(plane)) {
    const back = planeFacing(flip(out))
    if (isMain(back)) return { plane: back, side: -1 }
  }
  return { plane, side: 1 }
}
/**
 * Whether two planes lie parallel, facing the same way or opposite ways: 1, -1 or 0. A part that was turned many
 * times can be off in the last digit, so this looks at the directions and not at the names.
 */
export function along(a: Plane = 'xy', b: Plane = 'xy'): 1 | -1 | 0 {
  if (a === b) return 1
  const [f, g] = [frameOf(a), frameOf(b)]
  if (Math.hypot(...cross(f.z, g.z)) > 2e-8 || Math.abs(dot(f.x, g.x)) < 1 - 1e-12) return 0
  return dot(f.z, g.z) > 0 ? 1 : -1
}

/** Whether a plane from a file can be trusted. */
export function validPlane(v: unknown): v is Plane {
  if (typeof v !== 'string' || v.length > 40) return false
  if (v in main && Object.hasOwn(main, v)) return true
  const at = angles(v)
  if (!at || Math.abs(at[0]) > 180 || at[1] > 180) return false
  // Only the one spelling this file writes, so that equal planes are equal strings.
  return planeFacing(frameOf(v as Plane).z) === v
}
/** Camera angles for looking straight at a plane, x to the right: around and up, in radians, as the view keeps them. */
export function viewOf(plane: Plane = 'xy', side: 1 | -1 = 1): [around: number, up: number] {
  const [x, y, z] = frameOf(plane).z.map((n) => n * side)
  return [Math.hypot(x, y) < 1e-12 ? 0 : Math.atan2(x, -y), Math.asin(Math.max(-1, Math.min(1, z)))]
}
/** What to call it: 'XY · Top', 'Turned 30°', 'Sloped 45°', 'Sloped 45°, turned 30°'. */
export function planeName(plane: Plane = 'xy'): string {
  if (isMain(plane)) return { xy: 'XY · Top', xz: 'XZ · Front', yz: 'YZ · Right' }[plane as 'xy']
  const [turn, lean] = angles(plane)!,
    show = (n: number) => String(Math.round(n * 100) / 100 + 0) + '°'
  // The front faces -90. Say how far something is turned from there, whichever way is shorter.
  const around = ((turn + 90 + 540) % 360) - 180
  if (lean === 180) return 'Underside'
  const slope = lean === 90 ? '' : lean < 90 ? 'Sloped ' + show(lean) : 'Overhang ' + show(180 - lean)
  if (!slope) return Math.abs(around) === 180 ? 'Back' : around === -90 ? 'Left' : 'Turned ' + show(around)
  return slope + (around ? ', turned ' + show(around) : '')
}
/** The turn that brings 'xy' into a plane, for OpenCascade: an axis through the origin and degrees. */
export function turnOf(plane: Plane = 'xy'): { axis: Vec3; degrees: number } {
  return axisOf(frameOf(plane))
}
function axisOf({ x, y, z }: Frame): { axis: Vec3; degrees: number } {
  const c = (x[0] + y[1] + z[2] - 1) / 2,
    v: Vec3 = [y[2] - z[1], z[0] - x[2], x[1] - y[0]],
    s = Math.hypot(...v) / 2
  if (s > 1e-9) return { axis: [v[0] / s / 2, v[1] / s / 2, v[2] / s / 2], degrees: Math.atan2(s, c) / RAD }
  if (c > 0) return { axis: [0, 0, 1], degrees: 0 }
  // Half a turn: the axis is where the sum of the turn and the identity points.
  const k = [x[0], y[1], z[2]].reduce((best, n, i, all) => (n > all[best] ? i : best), 0),
    col = [x, y, z][k],
    sum: Vec3 = [col[0] + (k === 0 ? 1 : 0), col[1] + (k === 1 ? 1 : 0), col[2] + (k === 2 ? 1 : 0)],
    n = Math.hypot(...sum)
  return { axis: [sum[0] / n, sum[1] / n, sum[2] / n], degrees: 180 }
}
/** Column-major, as three.js and Manifold want it. With inverse it brings the model into the sketch. */
export function matrixOf(plane: Plane = 'xy', inverse = false): Mat4 {
  const { x, y, z } = frameOf(plane)
  return inverse
    ? [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, 0, 0, 0, 1]
    : [...x, 0, ...y, 0, ...z, 0, 0, 0, 0, 1]
}
export type Mat4 = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
]

/** A move of something rigid: where the three axes end up, then a shift. */
export interface Motion {
  turn: Frame
  by: Vec3
}
const apply = ({ x, y, z }: Frame, p: Vec3): Vec3 => [
  x[0] * p[0] + y[0] * p[1] + z[0] * p[2],
  x[1] * p[0] + y[1] * p[1] + z[1] * p[2],
  x[2] * p[0] + y[2] * p[1] + z[2] * p[2],
]
export const move = (m: Motion, p: Vec3): Vec3 => {
  const [x, y, z] = apply(m.turn, p)
  return [x + m.by[0], y + m.by[1], z + m.by[2]]
}
/** Turn around an axis through a point, counterclockwise seen from its tip, then shift. */
export function motionAround(
  axis: Vec3,
  degrees: number,
  through: Vec3 = [0, 0, 0],
  by: Vec3 = [0, 0, 0],
): Motion {
  const n = Math.hypot(...axis)
  if (!(n > 0)) throw Error('Choose an axis to turn around.')
  const [a, b, c] = axis.map((v) => v / n),
    C = cos(degrees),
    S = sin(degrees),
    k = 1 - C
  const turn: Frame = {
    x: [a * a * k + C, a * b * k + c * S, a * c * k - b * S],
    y: [a * b * k - c * S, b * b * k + C, b * c * k + a * S],
    z: [a * c * k + b * S, b * c * k - a * S, c * c * k + C],
  }
  const p = apply(turn, through)
  return { turn, by: [through[0] - p[0] + by[0], through[1] - p[1] + by[1], through[2] - p[2] + by[2]] }
}
/** Where a part stands: its plane, its middle in it and how far it is turned there. */
export interface Placed {
  plane?: Plane
  x: number
  y: number
  z: number
  rotation: number
}
/** The move that brings one place to another, with everything that is fixed to it. */
export function motionBetween(from: Placed, to: Placed): Motion {
  const axes = (p: Placed): Frame => {
    const c = cos(p.rotation),
      s = sin(p.rotation)
    return { x: toWorld(p.plane, [c, s, 0]), y: toWorld(p.plane, [-s, c, 0]), z: toWorld(p.plane, [0, 0, 1]) }
  }
  const a = axes(from),
    b = axes(to)
  // b times the transpose of a
  const column = (i: 0 | 1 | 2): Vec3 => apply(b, [a.x[i], a.y[i], a.z[i]])
  const turn: Frame = { x: column(0), y: column(1), z: column(2) },
    start = apply(turn, toWorld(from.plane, [from.x, from.y, from.z])),
    end = toWorld(to.plane, [to.x, to.y, to.z])
  return { turn, by: [end[0] - start[0], end[1] - start[1], end[2] - start[2]] }
}
/** Give a part its new place after a move. Its own sizes, outline, direction of pull and finish stay as they are. */
export function carry<T extends Placed>(part: T, m: Motion): T {
  const { plane, turn, at } = landing(part.plane, m),
    [x, y, z] = at([part.x, part.y, part.z])
  return { ...part, plane, x, y, z, rotation: turn ? straighten(part.rotation + turn) : part.rotation }
}
/**
 * The mirror image of a part, across the plane through all points whose distance along normal is level. The part
 * keeps its own description. Only its outline has to be turned over, y to -y, which is up to the caller.
 */
export function reflected<T extends Placed>(part: T, normal: Vec3, level: number): T {
  const n = Math.hypot(...normal),
    m = normal.map((v) => v / n) as Vec3,
    over = (p: Vec3, far = 0): Vec3 => {
      const k = 2 * (dot(m, p) - far)
      return [p[0] - k * m[0], p[1] - k * m[1], p[2] - k * m[2]]
    }
  const f = frameOf(part.plane),
    plane = planeFacing(over(f.z)),
    to = frameOf(plane),
    u = over(toWorld(part.plane, [cos(part.rotation), sin(part.rotation), 0])),
    [x, y, z] = toPlane(plane, over(toWorld(part.plane, [part.x, part.y, part.z]), level / n)).map(settle)
  return { ...part, plane, x, y, z, rotation: straighten(Math.atan2(dot(u, to.y), dot(u, to.x)) / RAD) }
}
/** Where a plane goes in a move: the new plane, how far its x is turned in it, and where its points land. */
export function landing(
  plane: Plane | undefined,
  m: Motion,
): { plane: Plane; turn: number; at: (p: Vec3) => Vec3 } {
  const f = frameOf(plane),
    next = planeFacing(apply(m.turn, f.z)),
    n = frameOf(next),
    x = apply(m.turn, f.x)
  return {
    plane: next,
    turn: straighten(Math.atan2(dot(x, n.y), dot(x, n.x)) / RAD),
    at: (p) => toPlane(next, move(m, toWorld(plane, p))).map(settle) as Vec3,
  }
}
/** Without the noise of a calculation, so that a part turned there and back stands exactly as before. */
export const settle = (mm: number) => Math.round(mm * 1e9) / 1e9 + 0
const straighten = (deg: number) => {
  const n = tidy((((deg % 360) + 540) % 360) - 180)
  return n === -180 ? 180 : n
}

/** A plane somewhere in space: which way it faces, and how far out. What a sketch needs to start on it. */
export interface Place {
  plane: Plane
  level: number
}
/** Through a point, facing a direction. */
export const placeAt = (through: Vec3, out: Vec3): Place => {
  const plane = planeFacing(out)
  return { plane, level: toPlane(plane, through)[2] }
}
/** Through three points, facing whoever sees them counterclockwise. */
export function placeThrough(a: Vec3, b: Vec3, c: Vec3): Place {
  const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
    v: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]],
    out = cross(u, v)
  if (Math.hypot(...out) < 1e-6 * Math.hypot(...u) * Math.hypot(...v) || Math.hypot(...out) < 1e-9)
    throw Error('Pick three points that are not on one line.')
  return placeAt(a, out)
}
/** Tilted around a line that lies in it, such as an edge, by some degrees. */
export function placeTilted({ plane, level }: Place, through: Vec3, line: Vec3, degrees: number): Place {
  const m = motionAround(line, degrees, through),
    out = apply(m.turn, frameOf(plane).z),
    // A line that is not in the plane would turn it away from both. Keep it through the point then.
    on = toPlane(plane, through)[2] - level
  return placeAt(Math.abs(on) < 1e-6 ? through : move(m, toWorld(plane, [0, 0, level])), out)
}
/** Halfway between two that lie parallel. */
export function placeBetween(a: Place, b: Place): Place {
  const way = along(a.plane, b.plane)
  if (!way) throw Error('Choose two parallel faces.')
  return { plane: a.plane, level: (a.level + way * b.level) / 2 }
}
