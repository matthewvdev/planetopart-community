import type { Manifold } from 'manifold-3d'
import { boundingBox, mergeBoundingBoxes } from '../measurements.ts'
import { expand, type Drawing, type Feature, type SolidMesh } from '../model.ts'
import { buildSolids } from '../kernel.ts'
import { isSurface } from '../agent/buildSteps.ts'

export type Pair = {
  id: string
  name: string
  kind: 'none' | 'overlap' | 'unknown'
  volume?: number
  highlight?: Float32Array
}
function display(doc: Drawing, excluded: Set<string>) {
  const meshes = buildSolids(expand(doc.features), doc.combines).filter((m) => !excluded.has(m.id))
  if (!meshes.length) throw Error('There are no visible solids to preview.')
  return {
    meshes,
    doc: { features: doc.features.map(({ mesh, sourceSTEP, ...f }) => f) },
    size: mergeBoundingBoxes(meshes.map((m) => boundingBox(m.positions))).size,
  }
}

// This is a mesh intersection check. It does not calculate a clearance or
// guarantee the result of an exact CAD interference check.
export function checkAssembly(doc: Drawing, edited: Feature, excluded: Set<string>) {
  const id = edited.id
  if (!edited.sculpted || !edited.mesh || !doc.features.some((f) => f.id === id && f.sculpted))
    throw Error('Reopen the sculpted body to check it.')
  const proposed = { ...doc, features: doc.features.map((f) => (f.id === id ? edited : f)) }
  const before = display(doc, excluded)
  const after = display(proposed, excluded)
  const prior = before.meshes.find((m) => m.id === id)
  const target = after.meshes.find((m) => m.id === id)
  if (!target || !prior)
    throw Error('This shape no longer has a separate visible body. Check its cuts and combines.')
  const delta = target.volume - prior.volume
  const solids = new Map<string, Manifold>()
  buildSolids(expand(proposed.features), doc.combines, false, undefined, {
    read: (solid, key) => {
      solids.set(key, solid)
    },
  })
  const names = new Map(doc.features.map((f) => [f.id, f.name]))
  const subject = solids.get(id)!
  const box = boundingBox(target.positions)
  let remaining = 48,
    highlightBudget = 90000
  const check = (m: SolidMesh): Pair => {
    const pair = { id: m.id, name: names.get(m.id) || 'Other part' }
    const b = boundingBox(m.positions)
    if (box.max.some((n, k) => n <= b.min[k] || box.min[k] >= b.max[k])) return { ...pair, kind: 'none' }
    if (remaining-- <= 0) return { ...pair, kind: 'unknown' }
    try {
      const common = subject.intersect(solids.get(m.id)!)
      try {
        const volume = common.volume()
        if (common.status() !== 'NoError' || !Number.isFinite(volume) || volume < -1e-7)
          return { ...pair, kind: 'unknown' }
        if (volume <= 1e-7) return { ...pair, kind: 'none' }
        const result: Pair = { ...pair, kind: 'overlap', volume }
        if (common.numTri() <= highlightBudget) {
          const { triVerts, vertProperties, numProp } = common.getMesh()
          const positions = new Float32Array(triVerts.length * 3)
          for (let i = 0; i < triVerts.length; i++)
            for (let j = 0; j < 3; j++) positions[i * 3 + j] = vertProperties[triVerts[i] * numProp + j]
          if (positions.length && positions.every(Number.isFinite)) {
            result.highlight = positions
            highlightBudget -= triVerts.length / 3
          }
        }
        return result
      } finally {
        common.delete()
      }
    } catch {
      return { ...pair, kind: 'unknown' }
    }
  }
  const rank = { overlap: 0, unknown: 1, none: 2 }
  const pairs = after.meshes
    .filter((m) => m.id !== id)
    .map(check)
    .sort((a, b) => rank[a.kind] - rank[b.kind] || (b.volume || 0) - (a.volume || 0))
  const cuts = doc.features
    .filter((f) => f.body === id && f.op === 'cut' && !f.hidden && f.h > 0)
    .map((f) => ({
      name: f.name,
      id: f.id,
      visible: target.owners.some((owner) => isSurface(owner, f.id)),
    }))
  return { before, after, pairs, delta, cuts, id }
}
export type AssemblyPreview = ReturnType<typeof checkAssembly>
