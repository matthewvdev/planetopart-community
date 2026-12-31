import { RecessWarning, throughSeats, seatMessage } from './drillCheck.ts'
import { type Feature, type Drawing, base, uid, constrain, round, expand, offsets } from './model.ts'
import { type Face, faceOf, onFace, pullFrom } from './faces.ts'
import { type Drill, checkDrill } from './drill.ts'
import { targetFor } from './timeline.ts'
import { buildSolids } from './kernel.ts'
import { type Pt, distance, boundsOf } from './sketchTools.ts'

export type HoleDraft = {
  face: Face
  existing?: Feature
  centers: Pt[]
  active: number
  ids: string[]
  diameter: number
  length: number
  through: boolean
  drill: Drill
  orbit: boolean
  fromCenter?: boolean
  error?: string
  warning?: string
  circle?: { diameter: number; count: number; angle: number }
}
export function startHoles(doc: Drawing, selected: Feature, face?: Face): HoleDraft {
  const existing = selected.drill ? selected : undefined
  if (existing) {
    face = faceOf(doc.features, existing.on, existing.plane)
    if (!face) {
      // Detached or legacy holes keep an explicit entry plane.
      const side = existing.drill!.side
      face = {
        of: existing.support || existing.body,
        key: side === 1 ? 'top' : 'bottom',
        plane: existing.plane || 'xy',
        level: existing.z + (side === 1 ? existing.h : 0),
        side,
        center: [existing.x, existing.y],
        outline: [],
      }
    }
  } else if (!face && selected.op !== 'cut' && !selected.pattern && !selected.hidden)
    face = faceOf(doc.features, { of: selected.id, key: 'top' })
  if (!face) throw Error('Tap a flat face to place a hole.')
  if (!existing && doc.features.length >= 500) throw Error('This project already has 500 items.')
  return {
    existing,
    face,
    circle:
      existing?.pattern?.count !== undefined
        ? { diameter: existing.pattern.diameter, count: existing.pattern.count, angle: existing.rotation }
        : undefined,
    centers: existing ? [[existing.x, existing.y]] : [],
    ids: existing ? [existing.id] : [],
    active: 0,
    diameter: existing?.w || 6,
    length: existing?.h || 10,
    through: existing?.through ?? true,
    drill: existing?.drill || { style: 'plain', head: 12, depth: 3, angle: 90, side: face.side },
    orbit: false,
  }
}
export function circleMode(d: HoleDraft, enabled: boolean): HoleDraft {
  if (!enabled) return { ...d, circle: undefined, error: undefined, warning: undefined }
  if (d.centers.length > 1) throw Error('Start with one center for the bolt circle.')
  const { outline } = d.face
  const box = boundsOf(outline)
  const span = (k: number) => box[k + 2] - box[k]
  const size = outline.length ? Math.min(span(0), span(1)) : 60
  const pitch = Math.max(
    Math.round(0.7 * size),
    Math.ceil(1.7 * (d.drill.style === 'plain' ? d.diameter : d.drill.head)),
  )
  return {
    ...d,
    ids: [d.ids[0] || uid()],
    centers: [d.centers[0] || d.face.center],
    active: 0,
    circle: { diameter: Math.min(pitch, 10000), count: 4, angle: 0 },
    error: undefined,
    warning: undefined,
  }
}
export function drillPoints(d: HoleDraft): Pt[] {
  if (!d.circle || !d.centers.length) return d.centers
  const { diameter, count, angle } = d.circle,
    [x, y] = d.centers[0]
  if (!Number.isInteger(count) || count < 2 || count > 64) return []
  return offsets({ ...base, rotation: angle, pattern: { diameter, count } }).map(([u, v]) => [x + u, y + v])
}
export function aimCircle(d: HoleDraft, i: number, point: Pt): HoleDraft {
  if (!d.circle || !d.centers[0]) return d
  const [x, y] = d.centers[0]
  const diameter = round(2 * distance(d.centers[0], point))
  if (diameter < 0.1 || diameter > 10000) return d
  const angle = round(
    (((Math.atan2(point[1] - y, point[0] - x) * 180) / Math.PI - (360 * i) / d.circle.count + 540) % 360) - 180,
  )
  return { ...d, circle: { ...d.circle, diameter, angle }, error: undefined }
}
export function placeCenter(d: HoleDraft, point: Pt, seek = 0, move = false): HoleDraft {
  const p: Pt = [round(point[0]), round(point[1])]
  const index = d.centers.findIndex((a) => distance(p, a) <= seek)
  if (index >= 0 && !move) return { ...d, active: index, error: undefined }
  const centers = d.centers.slice(),
    ids = d.ids.slice()
  const active = move || d.existing || d.circle ? d.active : centers.length
  if (active >= 64) return { ...d, error: 'One operation can place up to 64 holes.' }
  centers[active] = p
  ids[active] ??= uid()
  return { ...d, centers, active, ids, error: undefined }
}
// Relative inputs change how coordinates are entered, never the chosen work
// plane. Keep placements in its native coordinates when saving or re-editing.
export function holeCoordinates(d: HoleDraft): Pt | undefined {
  const point = d.centers[d.active]
  if (!point || !d.fromCenter) return point
  return [round(point[0] - d.face.center[0]), round(point[1] - d.face.center[1])]
}
export function editHoleCoordinate(d: HoleDraft, index: number, value: number) {
  const c = d.centers[d.active]
  if (!c || !Number.isFinite(value) || !(index === 0 || index === 1)) return d
  const absolute = value + (d.fromCenter ? d.face.center[index] : 0)
  return placeCenter(d, index === 0 ? [absolute, c[1]] : [c[0], absolute], 0, true)
}
export function mirroredCenters(d: HoleDraft): Pt[] {
  if (d.centers.length !== 1 || !d.fromCenter || d.existing || d.circle) return []
  const [u, v] = holeCoordinates(d)!,
    [x, y] = d.face.center
  const others: Pt[] = []
  const oppositeX = round(x - u),
    oppositeY = round(y - v)
  const [firstX, firstY] = d.centers[0]
  if (Math.abs(u) >= 0.005) others.push([oppositeX, firstY])
  if (Math.abs(v) >= 0.005) others.push([firstX, oppositeY])
  if (others.length === 2) others.push([oppositeX, oppositeY])
  return others
}
export function mirrorHolePlacement(d: HoleDraft): HoleDraft {
  const pts = mirroredCenters(d)
  if (!pts.length) return d
  return {
    ...d,
    centers: [...d.centers, ...pts],
    ids: [...d.ids, ...pts.map(() => uid())],
    error: undefined,
    warning: undefined,
  }
}
export function removeCenter(d: HoleDraft): HoleDraft {
  if (d.existing || d.circle) return d
  const centers = d.centers.filter((_, i) => i !== d.active),
    ids = d.ids.filter((_, i) => i !== d.active)
  return { ...d, centers, ids, active: Math.max(0, d.active - 1), error: undefined }
}

export function holePlan(doc: Drawing, d: HoleDraft) {
  const { face, centers, existing, diameter } = d
  if (d.circle && (centers.length !== 1 || !Number.isFinite(d.circle.angle)))
    throw Error('Choose a center and angle for the bolt circle.')
  const owner = doc.features.find((f) => f.id === face.of.split('~')[0])
  if (!owner || !centers.length) throw Error('Tap the face to place a center.')
  if (!existing && doc.features.length + centers.length > 500)
    throw Error('This would exceed the 500 item limit.')
  const values = existing
    ? {
        body: existing.body,
        plane: existing.plane,
        support: existing.support,
        on: existing.on,
        after: existing.after,
      }
    : { ...targetFor(doc, owner), ...onFace(face) }
  const n = doc.features.filter((f) => f.drill).length
  const holes = centers.map(([x, y], i): Feature => {
    if (centers.some((p, j) => j < i && distance(p, [x, y]) < 0.01)) throw Error('Two holes share a center.')
    const item = constrain({
      ...(existing || base),
      ...values,
      ...pullFrom(face, -d.length),
      id: d.ids[i],
      name: existing?.name || (d.circle ? 'Bolt circle ' : 'Hole ') + (n + i + 1),
      rotation: d.circle ? d.circle.angle : (existing?.rotation ?? 0),
      pattern: d.circle
        ? { count: d.circle.count, diameter: d.circle.diameter }
        : existing?.pattern?.count === undefined
          ? existing?.pattern
          : undefined,
      x,
      y,
      w: diameter,
      d: diameter,
      shape: 'circle',
      h: d.length,
      size: 0,
      radius: 0,
      drill: d.drill,
      through: d.through,
      hidden: false,
    })
    const error = checkDrill(item)
    if (error) throw Error(error)
    return item
  })
  const features = existing
    ? doc.features.map((f) => (f.id === existing.id ? holes[0] : f))
    : [...doc.features, ...holes]
  return { features, selected: holes[d.active].id, holes }
}

export function checkHoles(doc: Drawing, plan: ReturnType<typeof holePlan>, allowThrough = false) {
  const result = buildSolids(expand(plan.features), doc.combines)
  // A face hit for every cutter also catches completely hidden or nested
  // placements, including those that would erase the whole target.
  const indexed = expand(plan.holes)
  const ids = new Set(indexed.map((h) => h.id))
  for (const mesh of result) for (const id of mesh.owners) ids.delete(id)
  if (ids.size) {
    const index = indexed.findIndex((h) => ids.has(h.id))
    throw Error(
      (plan.holes[0].pattern?.count ? 'Bolt circle · Hole ' : 'Hole ') +
        (index + 1) +
        ' misses the material or removes the whole part. Move its center or reduce its diameter.',
    )
  }
  const warnings = throughSeats(plan.holes, result)
  if (!allowThrough && warnings.size) throw new RecessWarning(seatMessage(warnings))
}
