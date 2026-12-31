import { expand, type Drawing, type SolidMesh } from '../model.ts'
import { buildSolids } from '../kernel.ts'
import { regenerate } from '../regenerate.ts'
import { projectBlob } from '../projectIO.ts'
import { changesFrom, snapshot } from '../review/snapshot.ts'
import { type Variable, evaluate } from '../variables.ts'
import { boundingBox, mergeBoundingBoxes, type Vec3 } from '../measurements.ts'

// Matching a name is a suggestion. Never adopt the incoming document, links,
// geometry, hidden state or metadata to update an existing design.
export function formulaChoices(current: Drawing, incoming: Drawing) {
  const proposed = new Map(incoming.parameters?.variables.map((v) => [v.name.toLowerCase(), v.formula]))
  return (current.parameters?.variables || []).flatMap((v) => {
    const formula = proposed.get(v.name.toLowerCase())
    if (formula === undefined || v.formula.trim() === formula.trim()) return []
    return [{ name: v.name, prior: v.formula, formula }]
  })
}

export function variablePatch(doc: Drawing, changes: Variable[]) {
  const { parameters } = doc
  if (!parameters || !changes.length) throw Error('Select a matching variable first.')
  const choices = new Map(changes.map((v) => [v.name, v.formula]))
  if (choices.size !== changes.length || changes.length > 32) throw Error('Choose each matching variable once.')
  const variables = parameters.variables.map((v) => {
    if (!choices.has(v.name)) return v
    const formula = choices.get(v.name)!
    choices.delete(v.name)
    return { name: v.name, formula }
  })
  if (choices.size) throw Error('A variable no longer exists in this design. Reopen the draft.')
  const table = { variables, links: parameters.links }
  evaluate(table)
  const patch = regenerate(doc, table)
  projectBlob({ ...doc, ...patch })
  return patch
}

export type PreviewGeometry = { doc: Pick<Drawing, 'features'>; meshes: SolidMesh[]; size: Vec3 }
export function localGeometry(doc: Drawing): PreviewGeometry {
  const meshes = buildSolids(expand(doc.features), doc.combines)
  if (!meshes.length) throw Error('Show at least one solid in your project first.')
  const size = mergeBoundingBoxes(meshes.map((m) => boundingBox(m.positions))).size
  return { doc, meshes, size }
}

export function testVariables(doc: Drawing, changes: Variable[]) {
  const before = localGeometry(doc)
  const prior = snapshot(doc, before.meshes)
  const next = { ...doc, ...variablePatch(doc, changes) }
  const preview = localGeometry(next)
  const comparison = changesFrom(prior, snapshot(next, preview.meshes))
  return { preview, comparison }
}
export type VariableResult = ReturnType<typeof testVariables>
