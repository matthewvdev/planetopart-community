import { validateDrills } from './drillCheck.ts'
import { expand, modify, type Drawing, type Feature } from './model.ts'
import { checkDrill } from './drill.ts'
import { attachedChanges } from './attachments.ts'
import { buildSolids } from './kernel.ts'
import { setDimension, curves } from './sketch.ts'
import { pathRegions } from './paths.ts'
import { rebuildPaths } from './pathLinks.ts'
import { validSketch } from './pathTypes.ts'
import { bindings, reconcile, type Parameters } from './variables.ts'

export function regenerate(doc: Drawing, parameters: Parameters, allowThrough = false): Partial<Drawing> {
  const edits = bindings(parameters, doc)
  const patches = new Map<string, Partial<Feature>>()
  let features = doc.features,
    combines = doc.combines,
    paths = doc.paths
  const sync = new Map<string, number>()
  for (const { target: t, value } of edits) {
    if (!t) throw Error('A dimension is no longer available. Remove its link.')
    if (t.path) continue
    const f = doc.features.find((f) => f.id === t.id)!
    const signed = ['draft', 'rotation', 'x', 'y', 'z'].includes(t.field)
    if (
      Math.abs(value) > 10000 ||
      (!signed && (value < 0 || (value === 0 && !['radius', 'dx', 'dy'].includes(t.field))))
    )
      throw Error('Choose a valid positive size for ' + t.name + '.')
    const patch = patches.get(f.id) || {}
    if (t.field === 'wall') patch.shell = { ...f.shell!, wall: value }
    else if (t.field === 'dx' || t.field === 'dy') {
      const group = patch.pattern || f.pattern
      if (group && group.count === undefined) patch.pattern = { ...group, [t.field]: value }
    } else if (t.field === 'pitchDiameter' || t.field === 'holeCount') {
      const group = patch.pattern || f.pattern
      if (group?.count !== undefined)
        patch.pattern = { ...group, [t.field === 'pitchDiameter' ? 'diameter' : 'count']: value }
    } else if (t.field === 'rotation') patch.rotation = value
    else if (t.field === 'head' || t.field === 'recess')
      patch.drill = { ...(patch.drill || f.drill!), [t.field === 'head' ? 'head' : 'depth']: value }
    else if (t.field === 'h') {
      patch.h = value
      sync.set(f.id, value)
    } else if (
      t.field === 'x' ||
      t.field === 'y' ||
      t.field === 'z' ||
      t.field === 'draft' ||
      t.field === 'w' ||
      t.field === 'd' ||
      t.field === 'radius' ||
      t.field === 'size'
    )
      patch[t.field] = value
    patches.set(f.id, patch)
  }
  if (combines && sync.size) {
    combines = combines.map((c) => (c.syncHeight && sync.has(c.b) ? { ...c, syncHeight: false } : c))
    for (const c of [...combines].reverse()) {
      const height = sync.get(c.a)
      if (height !== undefined && c.syncHeight && !c.hidden) {
        patches.set(c.b, { ...patches.get(c.b), h: height })
        sync.set(c.b, height)
      }
    }
  }
  // A single modify call per feature prevents transient clamping when both
  // width and radius are being changed. Roots precede their attached cuts.
  for (const f of doc.features) {
    const patch = patches.get(f.id)
    if (!patch || Object.entries(patch).every(([k, v]) => f[k as keyof Feature] === v)) continue
    features = modify(features, f.id, patch)
  }
  if (features.some((f, i) => f.draft !== doc.features[i].draft && !('draft' in (patches.get(f.id) || {}))))
    throw Error('Reduce the draft angle before changing these dimensions.')
  for (const f of features)
    if (f.drill) {
      const problem = checkDrill(f)
      if (problem) throw Error(f.name + ' · ' + problem)
    }
  const update = attachedChanges(doc, { features, paths, combines })
  features = update.features || features
  paths = update.paths || paths
  for (const path of paths || []) {
    const goals = edits.filter(
      (e) => e.target?.path && e.target.id === path.id && Math.abs(e.target.value - e.value) > 0.000501,
    )
    if (!goals.length) continue
    let sketch = path.sketch!
    for (const { target, value } of goals) {
      const result = setDimension(sketch, target!.field, value)
      if (!result.ok) throw Error(result.message || 'This sketch dimension conflicts with another constraint.')
      sketch = result.sketch
    }
    const item = { ...path, sketch, curves: curves(sketch) }
    if (!validSketch(item)) throw Error('One of the new curves is outside the sketch limits.')
    paths = paths!.map((p) => (p === path ? item : p))
    if (features.some((f) => f.pathLink?.path === path.id)) {
      const now = { ...doc, features, combines, paths }
      features = rebuildPaths(now, item, pathRegions(now, item).areas)
      if (features.some((f) => f.pathLink?.path === path.id && f.pathLink.stale))
        throw Error('This change breaks a linked outline. Keep openings inside the part.')
    }
  }
  const patch = attachedChanges(doc, { parameters, features, paths, combines })
  const result = { ...doc, ...patch }
  reconcile(result, true)
  if (features !== doc.features) {
    const before = buildSolids(expand(doc.features), doc.combines)
    const after = buildSolids(expand(result.features), result.combines)
    validateDrills(doc.features, result.features, before, after, allowThrough)
    if (before.some((m) => !after.some((n) => n.id === m.id)))
      throw Error('This change removes a whole result. Check dimensions, holes and combinations.')
  }
  return patch
}
