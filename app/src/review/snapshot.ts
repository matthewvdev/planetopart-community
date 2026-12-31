import { measureAssembly, type Vec3 } from '../measurements.ts'
import { round, type Drawing, type SolidMesh, type Feature } from '../model.ts'
import { resultOf } from '../timeline.ts'
import { evaluate, targets } from '../variables.ts'

export type Part = {
  id: string
  name: string
  type: string
  color: string
  size: Vec3
  center: Vec3
  volume: number
  area: number
  count: number
  values: { key: string; label: string; value: number; unit: string }[]
}
export type Value = { name: string; formula: string; value: number }
export type Snapshot = { name: string; parts: Part[]; size: Vec3; volume: number; variables: Value[] }
export type Difference = { name: string; description: string; kind: 'added' | 'changed' | 'missing' }
const triple = (p: Vec3) => p.map(round) as Vec3
export const dimensions = (values: number[]) => values.map((n) => String(round(n))).join(' × ') + ' mm'
const type = (f: Feature) =>
  f.sculpted
    ? 'Sculpt'
    : f.loft
      ? 'Loft'
      : f.sweep
        ? 'Sweep'
        : f.sourceSTEP
          ? 'STEP'
          : f.mesh
            ? 'Mesh'
            : f.revolve
              ? 'Revolve'
              : f.shell
                ? 'Shell'
                : f.shape === 'polygon'
                  ? 'Profile'
                  : f.shape === 'circle'
                    ? 'Cylinder'
                    : 'Block'

// A small, geometry-free reference can live in memory for as long as the
// imported draft is open. Never serialize an agent conversation or edit log.
export function snapshot(doc: Drawing, meshes: SolidMesh[]): Snapshot {
  const measurements = measureAssembly(meshes.map((m) => ({ id: m.id, positions: m.positions })))
  const roots = new Map(doc.features.filter((f) => f.op === 'new').map((f) => [f.id, f]))
  const count = new Map<string, number>()
  const sources = new Set([...roots].filter(([, f]) => !f.hidden && f.h > 0).map(([id]) => id))
  const locations = new Map<string, string>()
  const fields = new Map<string, Part['values']>()
  const groups = new Map<string, string>()
  for (const f of doc.features) {
    if (
      !sources.has(f.body) ||
      !f.h ||
      f.hidden ||
      (f.after && !doc.combines?.some((c) => c.id === f.after && !c.hidden))
    )
      continue
    let id = locations.get(f.body)
    if (!id) {
      id = doc.combines?.length ? resultOf(doc, roots.get(f.body)!).body : f.body
      locations.set(f.body, id)
    }
    groups.set(f.id, id)
    count.set(id, (count.get(id) || 0) + 1)
  }
  for (const t of targets(doc)) {
    const root = groups.get(t.id)
    if (t.path || !root) continue
    const list = fields.get(root) || []
    list.push({
      key: t.key,
      label: t.name.replace(/^\d+ · /, ''),
      value: round(t.value),
      unit: t.angle ? '°' : t.field === 'holeCount' ? '' : ' mm',
    })
    fields.set(root, list)
  }
  const combined = new Set([...locations.entries()].filter(([a, b]) => a !== b).map(([, b]) => b))
  const parts = meshes.map((m, i) => {
    const f = roots.get(m.id)
    const stats = measurements.bodies[i]
    if (!f || stats.bounds.empty || !Number.isFinite(stats.volume) || !(stats.volume > 0))
      throw Error('A visible body needs repair. Inspect the model before making a review.')
    return {
      id: f.id,
      name: f.name,
      type: combined.has(f.id) ? 'Combined' : type(f),
      color: f.color,
      size: triple(stats.bounds.size),
      center: triple(stats.bounds.center),
      volume: round(stats.volume),
      area: round(stats.surfaceArea),
      count: count.get(f.id) || 1,
      values: fields.get(f.id) || [],
    }
  })
  const table = doc.parameters
  const values = table && evaluate(table).values
  const variables =
    table?.variables.map((v) => ({
      name: v.name,
      formula: v.formula,
      value: round(values!.get(v.name.toLowerCase())!),
    })) || []
  return {
    name: doc.name,
    parts,
    size: triple(measurements.bounds.size),
    volume: round(measurements.volume),
    variables,
  }
}

const same = (a: number, b: number) => Math.abs(a - b) <= 0.0005
const different = (a: Vec3, b: Vec3) => a.some((v, i) => !same(v, b[i]))
const arrow = (a: string | number, b: string | number) => a + ' → ' + b
const labels = ['X', 'Y', 'Z']
const delta = (a: Vec3, b: Vec3) =>
  labels
    .filter((_, i) => !same(a[i], b[i]))
    .map((l) => {
      const i = labels.indexOf(l)
      return l + ' ' + arrow(a[i], b[i]) + ' mm'
    })
    .join(', ')
export function changesFrom(before: Snapshot, after: Snapshot) {
  const bodies: Difference[] = [],
    variables: Difference[] = []
  const old = new Map(before.parts.map((b) => [b.id, b]))
  for (const b of after.parts) {
    const a = old.get(b.id)
    if (!a) {
      bodies.push({ name: b.name, kind: 'added', description: dimensions(b.size) })
      continue
    }
    old.delete(b.id)
    const edits: string[] = []
    if (a.name !== b.name) edits.push('Previously “' + a.name + '”')
    if (a.type !== b.type) edits.push(arrow(a.type, b.type))
    const oldFields = new Map(a.values.map((v) => [v.key, v.value]))
    const dimensionsChanged = b.values.filter(
      (v) => oldFields.has(v.key) && !same(oldFields.get(v.key)!, v.value),
    )
    for (const v of dimensionsChanged.slice(0, 6))
      edits.push(v.label + ' ' + arrow(oldFields.get(v.key)!, v.value) + v.unit)
    if (dimensionsChanged.length > 6) edits.push('Plus ' + (dimensionsChanged.length - 6) + ' more dimensions')
    if (different(a.size, b.size)) edits.push('Size ' + delta(a.size, b.size))
    if (different(a.center, b.center)) edits.push('Bounds center ' + delta(a.center, b.center))
    if (a.count !== b.count) edits.push(arrow(a.count, b.count) + ' features')
    if (a.color.toLowerCase() !== b.color.toLowerCase()) edits.push('Color ' + arrow(a.color, b.color))
    if (!same(a.volume, b.volume)) edits.push('Volume ' + arrow(a.volume, b.volume) + ' mm³')
    if (!same(a.area, b.area)) edits.push('Area ' + arrow(a.area, b.area) + ' mm²')
    if (edits.length) bodies.push({ name: b.name, kind: 'changed', description: edits.join(' · ') })
  }
  for (const a of old.values())
    bodies.push({ name: a.name, kind: 'missing', description: 'Previously ' + dimensions(a.size) })
  const names = new Map(before.variables.map((v) => [v.name.toLowerCase(), v]))
  for (const v of after.variables) {
    const key = v.name.toLowerCase(),
      a = names.get(key)
    if (!a) variables.push({ name: v.name, kind: 'added', description: v.formula })
    else if (a.formula !== v.formula || a.value !== v.value)
      variables.push({
        name: v.name,
        kind: 'changed',
        description:
          arrow(a.value, v.value) +
          (a.formula !== v.formula ? ' · ' + arrow(a.formula, v.formula) : ' · ' + v.formula),
      })
    names.delete(key)
  }
  for (const a of names.values())
    variables.push({ name: a.name, kind: 'missing', description: 'Previously ' + a.formula })
  return { bodies, variables }
}
export const limitsText =
  'Approximate measurements from the visible mesh, rounded to 0.001. Dimensions follow world X, Y and Z. Overlapping bodies count separately. Verify fit, tolerances and materials before making a part.'
export const comparisonText =
  'Bodies match by internal ID. Missing bodies may be hidden. This compares matching feature dimensions, body names, types, colors, bounds, feature counts, volume and area. Different shapes can share these measurements.'
export const titles = { added: 'Added', changed: 'Changed', missing: 'Missing' }
