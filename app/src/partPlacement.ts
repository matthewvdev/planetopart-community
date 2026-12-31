import type { AlignRef } from './alignFaces.ts'
import { follow } from './faces.ts'
import { remapFace } from './attachments.ts'
import { checkDrill, headDepth } from './drill.ts'
import { constrain, offsets, uid, type Drawing, type Feature, type Plane, type SolidMesh } from './model.ts'
import {
  carry,
  frameOf,
  motionBetween,
  opposite,
  planeFacing,
  settle,
  toPlane,
  toWorld,
  validPlane,
} from './planes.ts'
import { resultOf } from './timeline.ts'

/** Coordinates are local to a right-handed plane. Its positive Z points out
 * of the stock, so a fastener's bearing surface is at Z and its stem runs inward. */
export type PartSeat = {
  name: string
  plane?: Plane
  x: number
  y: number
  z: number
  diameter?: number
  /** Inside diameter of the wider recess at the bearing surface. */
  recess?: number
}

const validPosition = ({ x, y, z }: Pick<PartSeat, 'x' | 'y' | 'z'>) =>
  [x, y, z].every((n) => Number.isFinite(n) && Math.abs(n) <= 100000)
const validSeat = (s: PartSeat) =>
  typeof s.name === 'string' &&
  s.name.length <= 120 &&
  validPosition(s) &&
  (s.plane === undefined || validPlane(s.plane)) &&
  (s.diameter === undefined || (Number.isFinite(s.diameter) && s.diameter > 0 && s.diameter <= 100000)) &&
  (s.recess === undefined || (Number.isFinite(s.recess) && s.recess > (s.diameter ?? 0) && s.recess <= 100000))

/** A rim and a face use their actual center, independent of the tap location. */
export function faceSeat(ref: AlignRef): PartSeat {
  if (!ref.normal.every(Number.isFinite)) throw Error('Choose a face with a valid direction.')
  const plane = planeFacing(ref.normal)
  const [x, y, z] = toPlane(plane, ref.center).map(settle)
  const seat =
    ref.diameter === undefined
      ? { name: 'Face center', plane, x, y, z }
      : { name: 'Circular rim', plane, x, y, z, diameter: ref.diameter }
  if (!validSeat(seat)) throw Error('Pick a flat face or a complete circular rim closer to the origin.')
  return seat
}

// Some older projects (including the bearing mount) use two coaxial cuts
// for a recessed hole. Only infer an entry from a matching, supported recess.
// A lone through cutter can extend arbitrarily far past either end of its stock.
function pairedCut(doc: Drawing, f: Feature) {
  const simple = (a: Feature) =>
    !a.hidden &&
    a.body === f.body &&
    a.op === 'cut' &&
    a.shape === 'circle' &&
    !a.drill &&
    !a.mesh &&
    !a.revolve &&
    !a.size &&
    !a.draft &&
    !a.after &&
    (a.plane ?? 'xy') === (f.plane ?? 'xy') &&
    a.pattern?.count === undefined
  if (!simple(f)) return
  const points = offsets(f)
  const matches = doc.features.filter((a) => {
    if (a === f || !simple(a) || !!a.through === !!f.through) return false
    const other = offsets(a)
    return (
      other.length === points.length &&
      other.every(([u, v], i) => Math.hypot(a.x + u - f.x - points[i][0], a.y + v - f.y - points[i][1]) < 1e-6)
    )
  })
  if (matches.length !== 1) return
  const [stem, pocket] = f.through ? [f, matches[0]] : [matches[0], f]
  const stock = doc.features.find((a) => a.id === pocket.support)
  if (
    !stock ||
    stock.hidden ||
    stock.body !== f.body ||
    stock.op === 'cut' ||
    stock.mesh ||
    stock.revolve ||
    (stock.plane ?? 'xy') !== (f.plane ?? 'xy') ||
    pocket.w <= stem.w ||
    pocket.h <= 0 ||
    pocket.z <= stock.z ||
    Math.abs(pocket.z + pocket.h - stock.z - stock.h) > 1e-6
  )
    return
  return { stem, level: pocket.z, diameter: stem.w, recess: pocket.w }
}

// Check that every requested hole still has a stem meeting its entry or
// shoulder in the finished body. Later cuts can remove it, as can a deep
// recess. The display mesh is only a visibility check, never a dimension source.
function visibleStems(mesh: SolidMesh, stem: Feature, seats: PartSeat[]) {
  const remaining = new Set(seats.map((_, i) => (stem.pattern ? stem.id + '~' + i : stem.id)))
  const { positions: p, owners } = mesh
  const [a, b, c] = frameOf(seats[0].plane).z
  const level = seats[0].z
  const at = (i: number) => a * p[i] + b * p[i + 1] + c * p[i + 2] - level
  // Float32 positions lose precision on large, translated parts.
  const eps = Math.max(0.00001, ...seats.map((s) => (Math.hypot(s.x, s.y, s.z) + stem.w / 2) * 2e-7))
  for (let i = 0; i < owners.length && remaining.size; i++) {
    if (!remaining.has(owners[i])) continue
    const j = 9 * i,
      x = at(j),
      y = at(j + 3),
      z = at(j + 6)
    if (Math.min(x, y, z) < -eps && Math.min(Math.abs(x), Math.abs(y), Math.abs(z)) <= eps)
      remaining.delete(owners[i])
  }
  return !remaining.size
}

/** Work from the unexpanded feature. Through-all expansion extends the
 * cylinder beyond the part and would put the fastener at the wrong height. */
export function holeSeats(doc: Drawing, selected?: Feature, meshes?: SolidMesh[]): PartSeat[] {
  const f = selected && doc.features.find((a) => a.id === selected.id)
  if (
    !f ||
    f.hidden ||
    f.op !== 'cut' ||
    f.shape !== 'circle' ||
    !f.h ||
    !doc.features.some((a) => a.id === f.body && a.op === 'new' && !a.hidden && a.h) ||
    (f.after && !doc.combines?.some((c) => c.id === f.after && !c.hidden))
  )
    return []
  const result = resultOf(doc, f)
  if (result.reversed) return []
  const d = f.drill
  if (d && (d.style === 'sink' || checkDrill(f))) return []
  const source = d
    ? {
        stem: f,
        level: (d.side > 0 ? f.z + f.h : f.z) - d.side * headDepth(d, f.w),
        diameter: f.w,
        recess: d.style === 'bore' ? d.head : undefined,
      }
    : pairedCut(doc, f)
  if (!source) return []
  const { level, diameter, recess } = source
  const plane = d?.side === -1 ? opposite(f.plane) : (f.plane ?? 'xy')
  if (
    f.pattern &&
    f.pattern.count === undefined &&
    Math.min(Math.abs(f.pattern.dx), Math.abs(f.pattern.dy)) <= (recess ?? diameter)
  )
    return []
  const seats = offsets(f).map(([u, v], i) => {
    const [x, y, z] = toPlane(plane, toWorld(f.plane, [f.x + u, f.y + v, level])).map(settle)
    const name = f.pattern ? f.name + ' · ' + (i + 1) : f.name
    return { name, plane, x, y, z, diameter, ...(recess !== undefined ? { recess } : {}) }
  })
  if (!seats.every(validSeat)) return []
  if (meshes) {
    const mesh = meshes.find((m) => m.id === result.body)
    if (!mesh || !visibleStems(mesh, source.stem, seats)) return []
  }
  return seats
}

const origin = { x: 0, y: 0, z: 0, rotation: 0 }

/** The builder emits complete, editable XY solids. Place one independent
 * group at every seat in input order, without copying any host relationships. */
export function placeParts(doc: Drawing, parts: Feature[], seats: PartSeat[], angle: number): Partial<Drawing> {
  if (!parts.length || !seats.length) throw Error('Choose a part and a placement.')
  if (doc.features.length + seats.length * parts.length > 500)
    throw Error('This would exceed the 500 item limit. Choose fewer placements.')
  if (!Number.isFinite(angle) || Math.abs(angle) >= 1e6) throw Error('Enter a valid placement angle.')
  const roots = new Set<string>(),
    known = new Set<string>()
  for (const f of parts) {
    if (f.op === 'new') roots.add(f.id)
    if (
      !f.id ||
      known.has(f.id) ||
      !roots.has(f.body) ||
      (f.op === 'new' && f.body !== f.id) ||
      (f.support && !known.has(f.support)) ||
      (f.on && f.on.of.split('~')[0] !== f.support) ||
      f.pathLink ||
      f.after ||
      f.mesh ||
      f.hidden ||
      (f.plane ?? 'xy') !== 'xy' ||
      !validPosition(f) ||
      ![f.w, f.d, f.h].every((n) => Number.isFinite(n) && n >= 0.1 && n <= 10000) ||
      ![f.rotation, f.size, f.radius].every(Number.isFinite)
    )
      throw Error('Choose a complete part with valid dimensions.')
    known.add(f.id)
  }

  const features = doc.features.slice()
  const used = new Set([...known, ...features.map((f) => f.id)])
  const positions = new Set<string>()
  for (const seat of seats) {
    if (!validSeat(seat)) throw Error('Check the placement coordinates and plane.')
    const key = [seat.plane ?? 'xy', seat.x, seat.y, seat.z].join('/')
    if (positions.has(key)) throw Error('Two parts would occupy the same seat.')
    positions.add(key)
    const motion = motionBetween(origin, { ...seat, rotation: angle })
    const group: Feature[] = []
    const ids = new Map<string, string>()
    for (const part of parts) {
      let id = uid()
      if (!id || used.has(id)) {
        let n = used.size
        do id = 'part-' + n++
        while (used.has(id))
      }
      used.add(id)
      ids.set(part.id, id)
      const moved = carry(part, motion)
      if (!validPosition(moved)) throw Error('Place the parts closer to the origin.')
      group.push(
        constrain({
          ...moved,
          id,
          body: ids.get(part.body)!,
          ...(part.support ? { support: ids.get(part.support) } : {}),
          ...(part.on ? { on: remapFace(part.on, ids) } : {}),
          ...(part.points ? { points: part.points.map(([x, y]): [number, number] => [x, y]) } : {}),
        }),
      )
    }
    // Use the same arithmetic as the editor when attaching e.g. the shank
    // to the head. Floating-point differences after reload would otherwise
    // make the builder mistake an unchanged part for a manual edit.
    features.push(...follow(group))
  }
  return { features, selected: features[doc.features.length].id }
}
