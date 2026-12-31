import type { Face, Shape3D } from 'replicad'
import type { EdgeFinish } from './model.ts'
import { edgeOptionsValid } from './edgeOptions.ts'

// Identify faces by geometry within a single rebuild. Select the same face
// along a loop. For a single rim prefer its flat support, then the face
// closest to horizontal. Use a geometric tie-break instead of a topology ID.
type Support = { face: Face; score: number[] }
function rank(face: Face, count: number) {
  const planar = face.geomType === 'PLANE'
  const normal = planar ? face.normalAt() : undefined
  const c = face.center
  try {
    const [x, y, z] = normal?.toTuple() ?? [0, 0, 0]
    return [count, planar ? 1 : 0, Math.abs(z), z, Math.abs(y), -y, x, ...c.toTuple()].map((n) =>
      Math.round(n * 1e6),
    )
  } finally {
    normal?.delete()
    c.delete()
  }
}
function compare(a: Support, b: Support) {
  for (let i = 0; i < a.score.length; i++) if (b.score[i] !== a.score[i]) return b.score[i] - a.score[i]
  return 0
}
export function advancedFinish(shape: Shape3D, spec: EdgeFinish, keys: Map<number, string>) {
  const d = spec.detail
  if (!d || !edgeOptionsValid(spec)) throw Error('Check the selected edges and finish values.')
  const picks = new Set(spec.keys)
  const ids = new Set([...keys].filter(([, key]) => picks.has(key)).map(([id]) => id))
  if (!ids.size || ids.size !== picks.size) throw Error('The edge selection is incomplete.')
  if (d.mode === 'variable') {
    const radii: [number, number] = d.flip ? [d.value, spec.size] : [spec.size, d.value]
    return shape.fillet((edge) => (ids.has(edge.hashCode) ? radii : null))
  }
  const faces = shape.faces
  const supports = new Map<number, Support[]>()
  try {
    for (const face of faces) {
      const edges = face.edges
      try {
        const shared = edges.filter((e) => ids.has(e.hashCode))
        if (!shared.length) continue
        const support = { face, score: rank(face, shared.length) }
        for (const edge of shared) {
          const list = supports.get(edge.hashCode) ?? []
          if (!list.includes(support)) list.push(support)
          supports.set(edge.hashCode, list)
        }
      } finally {
        for (const edge of edges) edge.delete()
      }
    }
    for (const id of ids) {
      const pair = supports.get(id)
      if (pair?.length !== 2) throw Error('Choose a sharp edge between two faces.')
      pair.sort(compare)
    }
    return shape.chamfer((edge) => {
      if (!ids.has(edge.hashCode)) return null
      const picked = supports.get(edge.hashCode)![d.flip ? 1 : 0].face
      if (d.mode === 'distances')
        return {
          distances: [spec.size, d.value] as [number, number],
          selectedFace: (finder) => finder.inList([picked]),
        }
      return { distance: spec.size, angle: d.value, selectedFace: (finder) => finder.inList([picked]) }
    })
  } finally {
    for (const face of faces) face.delete()
  }
}
