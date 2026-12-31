import { headDepth } from './drill.ts'
import { expand, type Feature, type SolidMesh } from './model.ts'
import { frameOf } from './planes.ts'

export class RecessWarning extends Error {}

// Check the actual remaining material. A part's stock height is not enough
// when the hole starts on a side, above a pocket or inside a joined solid.
export function throughSeats(features: Feature[], meshes: SolidMesh[]) {
  const seats = features.filter((f) => !f.hidden && f.through && f.drill && f.drill.style !== 'plain')
  const warnings = new Map<string, Feature>()
  if (!seats.length) return warnings
  const index = new Map(seats.map((f) => [f.id, f]))
  const stem = new Set<string>()
  for (const { positions: p, owners } of meshes) {
    for (let i = 0; i < owners.length; i++) {
      const owner = owners[i]
      if (stem.has(owner)) continue
      const hole = index.get(owner.split('~')[0])
      if (!hole) continue
      const d = hole.drill!
      // Height along the hole, whatever direction its plane faces.
      const n = frameOf(hole.plane).z
      const height = (k: number) => d.side * (n[0] * p[k] + n[1] * p[k + 1] + n[2] * p[k + 2])
      const bottom = (d.side > 0 ? hole.z + hole.h : -hole.z) - headDepth(d, hole.w)
      const k = i * 9
      if (Math.min(height(k), height(k + 3), height(k + 6)) < bottom - 0.0001) {
        stem.add(owner)
        warnings.delete(owner)
      } else warnings.set(owner, hole)
    }
  }
  return warnings
}

export function seatMessage(warnings: Map<string, Feature>) {
  if (!warnings.size) return ''
  const f = warnings.values().next().value!
  const text =
    warnings.size === 1
      ? 'The recess cuts through the part.'
      : 'Recesses cut through at ' + warnings.size + ' holes.'
  return text + ' ' + f.name + ' has no Ø' + f.w + ' mm stem left.'
}

export function validateDrills(
  before: Feature[],
  after: Feature[],
  old: SolidMesh[],
  next: SolidMesh[],
  allowThrough = false,
) {
  const drills = after.filter((f) => f.drill && !f.hidden)
  if (!drills.length) return
  const prior = new Set(old.flatMap((m) => m.owners.map((owner) => owner.split('~')[0])))
  const present = new Set(next.flatMap((m) => m.owners))
  for (const f of expand(drills)) {
    if (prior.has(f.id.split('~')[0]) && !present.has(f.id))
      throw Error('A hole would miss the part or disappear. Check its center and size.')
  }
  if (allowThrough) return
  const warnings = throughSeats(after, next)
  if (warnings.size) {
    for (const id of throughSeats(before, old).keys()) warnings.delete(id)
    if (warnings.size) throw new RecessWarning(seatMessage(warnings))
  }
}
