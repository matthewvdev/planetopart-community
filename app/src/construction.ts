import {
  frameOf,
  validPlane,
  placeBetween,
  placeThrough,
  placeTilted,
  opposite,
  toPlane,
  toWorld,
  dot,
  type Vec3,
  type Place,
  type Plane,
} from './planes.ts'
import type { Face } from './faces.ts'
export type PlaneGuide = Place & { anchor: Vec3 }
export type Construction = PlaneGuide & { id: string; name: string }
export type PlaneMode = 'offset' | 'tilt' | 'midway' | 'points'
export type PlaneRef = PlaneGuide & { from: string }
export type AxisLine = { start: Vec3; end: Vec3 }
export type PlaneDraft = {
  mode: PlaneMode
  name: string
  first: PlaneRef
  second?: PlaneRef
  slot: 'first' | 'second'
  dz: number
  angle: number
  axis: 'x' | 'y' | 'edge'
  edge?: AxisLine
  points: Vec3[]
  reverse: boolean
}
export const primaryPlane = (plane: Plane): PlaneRef => ({ plane, level: 0, from: plane, anchor: [0, 0, 0] })
const diff = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const plus = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
export function fromFace(face: Pick<Face, 'center' | 'level' | 'plane' | 'side'>): PlaneRef {
  const anchor = toWorld(face.plane, [...face.center, face.level])
  return {
    anchor,
    from: 'face',
    plane: face.side === 1 ? face.plane : opposite(face.plane),
    level: face.side * face.level,
  }
}
export function beginPlane(name: string, face?: Face, first?: PlaneRef): PlaneDraft {
  return {
    mode: 'offset',
    first: face ? fromFace(face) : (first ?? primaryPlane('xy')),
    slot: 'first',
    name,
    dz: 10,
    angle: 30,
    axis: 'x',
    points: [],
    reverse: false,
  }
}
export function atLevel(plane: Place, point: Vec3): Vec3 {
  const [x, y] = toPlane(plane.plane, point)
  return toWorld(plane.plane, [x, y, plane.level])
}
export function planePreview(d: PlaneDraft) {
  const base = d.first
  let anchor = base.anchor
  let place: Place
  let line: AxisLine | undefined
  switch (d.mode) {
    case 'offset':
      place = { plane: base.plane, level: base.level + d.dz }
      break
    case 'tilt': {
      const frame = frameOf(base.plane)
      let direction: Vec3
      if (d.axis === 'edge') {
        if (!d.edge) throw Error('Pick a straight edge in the starting plane.')
        const e = d.edge
        const axis = diff(e.end, e.start)
        if (
          Math.hypot(...axis) < 1e-5 ||
          Math.abs(dot(axis, frame.z)) > 0.002 ||
          Math.abs(toPlane(base.plane, e.start)[2] - base.level) > 0.002
        )
          throw Error('Pick a straight edge on the starting plane.')
        direction = axis
        anchor = atLevel(base, plus(e.start, axis, 0.5))
      } else direction = frame[d.axis]
      const unit = 1 / Math.hypot(...direction)
      line = { start: plus(anchor, direction, -unit), end: plus(anchor, direction, unit) }
      place = placeTilted(base, anchor, direction, d.angle)
      break
    }
    case 'midway':
      if (!d.second) throw Error('Pick a second, parallel face.')
      place = placeBetween(base, d.second)
      anchor = plus(base.anchor, diff(d.second.anchor, base.anchor), 0.5)
      break
    case 'points': {
      if (d.points.length < 3)
        throw Error('Pick ' + (3 - d.points.length) + (d.points.length === 2 ? ' more point.' : ' points.'))
      const [a, b, c] = d.points
      place = placeThrough(a, b, c)
      anchor = plus(plus(a, diff(b, a), 1 / 3), diff(c, a), 1 / 3)
      break
    }
  }
  if (d.reverse) place = { plane: opposite(place.plane), level: -place.level }
  if (!Number.isFinite(place.level) || Math.abs(place.level) >= 100000)
    throw Error('Move the plane closer to the model origin.')
  const guide: PlaneGuide = { ...place, anchor: atLevel(place, anchor) }
  return { guide, line }
}
export function assessPlane(d: PlaneDraft) {
  try {
    return planePreview(d)
  } catch (e) {
    return { message: e instanceof Error ? e.message : 'Check your plane references.' }
  }
}
export function validGuides(planes: unknown): planes is Construction[] {
  if (!Array.isArray(planes) || planes.length > 100) return false
  const ids = new Set<string>()
  for (const p of planes) {
    if (
      !p ||
      typeof p.id !== 'string' ||
      !/^[-_a-zA-Z0-9]{1,64}$/.test(p.id) ||
      ids.has(p.id) ||
      !validPlane(p.plane) ||
      !Number.isFinite(p.level) ||
      Math.abs(p.level) >= 1e5 ||
      typeof p.name !== 'string' ||
      p.name.length > 48 ||
      !p.name.trim() ||
      !Array.isArray(p.anchor) ||
      p.anchor.length !== 3 ||
      !p.anchor.every((n: number) => Number.isFinite(n) && Math.abs(n) < 1e6) ||
      Math.abs(toPlane(p.plane, p.anchor)[2] - p.level) > 0.0001
    )
      return false
    ids.add(p.id)
  }
  return true
}
