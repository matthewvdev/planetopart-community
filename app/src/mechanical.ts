import { uid, type Drawing, type Feature } from './model.ts'
import { gearPlan } from './gearPart.ts'
import { hardwarePlan } from './hardware.ts'
import { remapFace } from './attachments.ts'
import { placeParts, type PartSeat } from './partPlacement.ts'
import type { PartRecipe, BuiltPart } from './mechanicalRecords.ts'
import { projectBlob } from './projectIO.ts'

export const originSeat: PartSeat = { name: 'Origin', x: 0, y: 0, z: 0 }
export const hardwareNames = {
  socket: 'Socket cap screw',
  hex: 'Hex bolt',
  nut: 'Hex nut',
  washer: 'Flat washer',
}

export function partTitle(recipe: PartRecipe) {
  if (recipe.kind === 'gear') {
    const { pair, teeth, driven } = recipe.spec
    return pair ? 'Gear pair · ' + teeth + 'T / ' + driven + 'T' : 'Spur gear · ' + teeth + 'T'
  }
  const { kind, size, length } = recipe.spec
  return 'M' + size + (kind === 'hex' || kind === 'socket' ? ' × ' + length : '') + ' ' + hardwareNames[kind]
}
export function partFeatures(recipe: PartRecipe) {
  return recipe.kind === 'gear' ? gearPlan(recipe.spec).features : hardwarePlan(recipe.spec).features
}
export function emptyDesign(name: string): Drawing {
  return { name, id: uid(), features: [], modified: Date.now(), selected: '' }
}
function remap(f: Feature, ids: Map<string, string>): Feature {
  return {
    ...f,
    id: ids.get(f.id)!,
    body: ids.get(f.body)!,
    support: f.support && ids.get(f.support),
    on: remapFace(f.on, ids),
  }
}
// A builder edit may change the number of features (a bore can be removed).
// Never regenerate across dependent CAD edits or overwrite independent work.
function sameGeometry(actual: Feature, expected: Feature) {
  const keys = new Set([...Object.keys(actual), ...Object.keys(expected)] as (keyof Feature)[])
  for (const key of keys) {
    if (key === 'name' || key === 'color' || actual[key] === expected[key]) continue
    // A different JS engine can differ in the last few bits of sin/cos.
    // Only allow roundoff in normalized profile points, never dimensions,
    // the number of vertices, their order, or attachment references.
    if (key === 'points' && actual.points && expected.points) {
      const points = expected.points
      if (
        actual.points.length !== points.length ||
        !actual.points.every(
          ([x, y], i) => Math.abs(x - points[i][0]) <= 1e-12 && Math.abs(y - points[i][1]) <= 1e-12,
        )
      )
        return false
      continue
    }
    if (JSON.stringify(actual[key]) !== JSON.stringify(expected[key])) return false
  }
  return true
}
function rebuildSource(doc: Drawing, record: BuiltPart) {
  const ids = new Set(record.ids)
  if (
    !doc.mechanical?.includes(record) ||
    doc.features.some((f) => !ids.has(f.id) && (ids.has(f.body) || (f.support && ids.has(f.support)))) ||
    doc.combines?.some((c) => ids.has(c.a) || ids.has(c.b)) ||
    doc.paths?.some((p) => p.support && ids.has(p.support)) ||
    doc.sheets?.some((s) => s.scope && ids.has(s.scope)) ||
    doc.parameters?.links.some((l) => ids.has(l.target.split(':')[1]))
  )
    return
  const originals = doc.features.filter((f) => ids.has(f.id))
  if (originals.length !== record.ids.length || originals.some((f, i) => f.id !== record.ids[i])) return
  const source = partFeatures(record)
  if (source.length * record.seats.length !== originals.length) return
  const model = placeParts(emptyDesign(''), source, record.seats, record.angle).features!
  const replacements = new Map(model.map((f, i) => [f.id, record.ids[i]]))
  if (model.some((f, i) => !sameGeometry(originals[i], remap(f, replacements)))) return
  return { ids, source, originals }
}
export function canUpdatePart(doc: Drawing, record: BuiltPart) {
  try {
    return !!rebuildSource(doc, record)
  } catch {
    return false
  }
}

export function mechanicalChange(
  doc: Drawing,
  recipe: PartRecipe,
  seats: PartSeat[],
  angle: number,
  replace?: BuiltPart,
): Partial<Drawing> {
  if (recipe.kind === 'gear' && seats.length !== 1) throw Error('Choose one location for the driver.')
  if (!Number.isFinite(angle) || Math.abs(angle) > 360) throw Error('Set a rotation from −360° to 360°.')
  const source = partFeatures(recipe)
  const prior = replace && rebuildSource(doc, replace)
  if (replace && (!prior || replace.kind !== recipe.kind || replace.seats.length !== seats.length))
    throw Error('This part has changed. Create a new design to keep your edits.')
  const kept = prior ? doc.features.filter((f) => !prior.ids.has(f.id)) : doc.features
  const placed = placeParts({ ...doc, features: kept }, source, seats, angle).features!.slice(kept.length)
  let next = placed
  if (prior) {
    // Match by the component's role, so removing a driver bore never gives
    // its item name, color or id to the driven wheel.
    const oldIndex = new Map(prior.source.map((f, i) => [f.id, i]))
    const matches = placed.map((_, i) => {
      const n = oldIndex.get(source[i % source.length].id)
      return n === undefined
        ? undefined
        : prior.originals[Math.floor(i / source.length) * prior.source.length + n]
    })
    const mapping = new Map(placed.map((f, i) => [f.id, matches[i]?.id ?? f.id]))
    next = placed.map((f, i) => {
      const old = matches[i],
        mapped = remap(f, mapping)
      if (!old) return mapped
      const was = prior.source[oldIndex.get(source[i % source.length].id)!]
      return { ...mapped, color: old.color, name: old.name === was.name ? mapped.name : old.name }
    })
  }
  const at = prior ? doc.features.indexOf(prior.originals[0]) : kept.length
  const features = [...kept.slice(0, at), ...next, ...kept.slice(at)]
  const record: BuiltPart = { ...recipe, seats, angle, ids: next.map((f) => f.id) }
  const mechanical = [...(doc.mechanical || []).filter((p) => p !== replace), record]
  const previousTitle = replace && partTitle(replace)
  const suffix = previousTitle ? doc.name.slice(previousTitle.length) : ''
  const generated =
    previousTitle && doc.name.startsWith(previousTitle) && (!suffix || /^ \(\d+\)$/.test(suffix))
  const patch = {
    features,
    mechanical,
    selected: next[0].id,
    ...(generated && !kept.length ? { name: partTitle(recipe) + suffix } : {}),
  }
  projectBlob({ ...doc, ...patch })
  return patch
}
export function partDesign(recipe: PartRecipe, angle = 0): Drawing {
  const doc = emptyDesign(partTitle(recipe))
  return { ...doc, ...mechanicalChange(doc, recipe, [originSeat], angle) }
}
