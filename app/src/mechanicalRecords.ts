import type { Drawing } from './model.ts'
import { validPlane } from './planes.ts'
import { savedGear, type GearSpec } from './gearPart.ts'
import { savedHardware, type HardwareSpec } from './hardware.ts'
import type { PartSeat } from './partPlacement.ts'

export type PartRecipe = { kind: 'gear'; spec: GearSpec } | { kind: 'hardware'; spec: HardwareSpec }
export type BuiltPart = PartRecipe & { ids: string[]; seats: PartSeat[]; angle: number }
export type BuilderTab = 'bin' | PartRecipe['kind']

// Geometry is always stored as native features. A missing or obsolete recipe
// can turn off the shortcut to rebuild it, but must not lose the solids.
export function readParts(raw: unknown, seen: Set<string>) {
  if (!Array.isArray(raw) || raw.length > 500) return
  const claimed = new Set<string>()
  const records: BuiltPart[] = []
  for (const part of raw as BuiltPart[]) {
    if (
      !part ||
      !Array.isArray(part.ids) ||
      !part.ids.length ||
      part.ids.length > seen.size ||
      !part.ids.every((id) => seen.has(id) && !claimed.has(id)) ||
      new Set(part.ids).size !== part.ids.length ||
      !Array.isArray(part.seats) ||
      !part.seats.length ||
      part.seats.length > part.ids.length ||
      !Number.isFinite(part.angle) ||
      Math.abs(part.angle) > 360 ||
      !part.seats.every(
        (s) =>
          s &&
          typeof s.name === 'string' &&
          s.name.length <= 120 &&
          (s.plane === undefined || validPlane(s.plane)) &&
          [s.x, s.y, s.z].every((n) => Number.isFinite(n) && Math.abs(n) <= 100000) &&
          (s.recess === undefined || s.recess > (s.diameter ?? 0)) &&
          [s.diameter, s.recess].every((n) => n === undefined || (Number.isFinite(n) && n > 0 && n <= 100000)),
      )
    )
      continue
    const fields = {
      ids: part.ids,
      seats: part.seats.map(({ x, y, z, name, plane, diameter, recess }) => ({
        x,
        y,
        z,
        name,
        plane,
        diameter,
        recess,
      })),
      angle: part.angle,
    }
    if (part.kind === 'gear') {
      const spec = savedGear(part.spec)
      if (!spec || part.seats.length !== 1) continue
      records.push({ ...fields, kind: part.kind, spec })
    } else if (part.kind === 'hardware') {
      const spec = savedHardware(part.spec)
      if (!spec) continue
      records.push({ ...fields, kind: part.kind, spec })
    } else continue
    for (const id of part.ids) claimed.add(id)
  }
  return records.length ? records : undefined
}

export function partFor(doc: Drawing, id = doc.selected) {
  return doc.mechanical?.find((p) => p.ids.includes(id))
}
export function copyParts(doc: Drawing, source: Drawing, map: Map<string, string>) {
  const copies = source.mechanical
    ?.filter((p) => p.ids.every((id) => map.has(id)))
    .map((p) => ({ ...p, ids: p.ids.map((id) => map.get(id)!) }))
  return copies?.length ? { mechanical: [...(doc.mechanical || []), ...copies] } : {}
}
