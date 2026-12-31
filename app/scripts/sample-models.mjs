// The landing page and printable work use the editor's real geometry.
import { renderMiniature } from '../src/illustrate.ts'
import { changesFrom, snapshot } from '../src/review/snapshot.ts'
import { starters } from '../src/agent/templates.ts'
import { png } from './render-png.mjs'

export function dialModel(shaft) {
  const model = structuredClone(starters.find((s) => s.id === 'dial').model)
  model.variables.find((v) => v.name === 'Shaft').formula = shaft + ' mm'
  return model
}

export function picture({ doc, meshes }, { apart, angle = 32, tilt = 33, width = 560, height = 376 } = {}) {
  const colors = new Map(
    doc.features.map((f) => [
      f.id,
      f.color
        .slice(1)
        .match(/../g)
        .map((n) => parseInt(n, 16)),
    ]),
  )
  const offset =
    apart === 'dial' ? { base: 0, ring: 25, stem: 55, index: 70 } : { grille: 18, control: 23, shell: 0 }
  const lift = (m, data) => data.map((n, k) => (k % 3 === 2 ? n + offset[m.id] : n))
  const items = apart
    ? meshes.map((m) => ({ ...m, positions: lift(m, m.positions), edges: lift(m, m.edges) }))
    : meshes
  return png(width, height, renderMiniature(items, { width, height, angle, tilt, colors }))
}

export function sampleReport(before, after) {
  const current = snapshot(after.doc, after.meshes)
  return {
    current,
    includeVariables: true,
    image: 'data:image/png;base64,' + picture(after, { width: 700, height: 430 }).toString('base64'),
    intent:
      'Fit a 36 mm shaft in the same plate. Each opening allows 0.25 mm on either side, so both diameters change from 30.5 to 36.5 mm. The inlay keeps its original size.',
    ask: 'Do the bearing ring and dial still clear nearby parts? Check tolerances and the available space above the plate before making a prototype.',
    comparison: { name: '30 mm shaft', ...changesFrom(snapshot(before.doc, before.meshes), current) },
  }
}
