import type { Drawing, Feature } from '../model.ts'
import { solidChoices } from '../print.ts'
import { fitLabels, fitValue } from '../fitReport.ts'
import type { PairRow, PairStudy } from './pairStudy.ts'
import type { PreviewGeometry } from '../agent/variableRevision.ts'
import { boundingBox, mergeBoundingBoxes } from '../measurements.ts'

export function pairChoices(doc: Drawing, visible: PreviewGeometry) {
  const ids = new Set(visible.meshes.map((m) => m.id))
  const choices = solidChoices(doc)
  const parts = choices.filter((f) => ids.has(f.id) && (!f.mesh || f.sourceSTEP || f.sweep || f.loft))
  const seen = new Map<string, number>()
  for (const p of choices) seen.set(p.name, (seen.get(p.name) || 0) + 1)
  const entries = parts.map((p) => ({
    id: p.id,
    name: seen.get(p.name)! > 1 ? p.name + ' · ' + (choices.indexOf(p) + 1) : p.name,
  }))
  const paired = suggestPair(doc, parts)
  return { entries, paired }
}
// Suggest a coaxial hole and shaft for the initial selection. This is just a
// hint. Only the kernel measurement can account for the rest of each body.
function suggestPair(doc: Drawing, parts: Feature[]) {
  const available = new Set(parts.map((f) => f.id))
  const shafts = parts.filter((f) => f.shape === 'circle' && !f.pattern && !f.mesh)
  let closest = Infinity
  let a = parts[0]?.id,
    b = parts[1]?.id
  for (const hole of doc.features) {
    if (
      hole.hidden ||
      hole.op !== 'cut' ||
      hole.shape !== 'circle' ||
      hole.pattern ||
      !available.has(hole.body)
    )
      continue
    for (const shaft of shafts) {
      if (
        hole.body === shaft.id ||
        (hole.plane || 'xy') !== (shaft.plane || 'xy') ||
        Math.hypot(hole.x - shaft.x, hole.y - shaft.y) > 0.001
      )
        continue
      if (hole.z >= shaft.z + shaft.h || shaft.z >= hole.z + hole.h) continue
      const delta = Math.abs(hole.w - shaft.w)
      if (delta >= closest || delta > 0.2 * shaft.w) continue
      closest = delta
      a = hole.body
      b = shaft.id
    }
  }
  return { a, b }
}
export function pairView(source: PreviewGeometry | undefined, check: PairStudy | undefined) {
  if (!source || !check) return source
  const meshes = source.meshes.filter((m) => m.id === check.pair.a || m.id === check.pair.b)
  if (meshes.length !== 2) return source
  return { ...source, meshes, size: mergeBoundingBoxes(meshes.map((m) => boundingBox(m.positions))).size }
}

export function fitLabel(row?: PairRow) {
  const fit = row?.fit
  if (!fit) return 'Not resolved'
  return fitLabels[fit.kind] + ' · ' + fitValue(fit)
}
