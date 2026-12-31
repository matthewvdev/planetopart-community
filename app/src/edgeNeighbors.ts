import type { Shape3D } from 'replicad'
import type { Adjacency, FacePlane, Rim } from './edgeGroups.ts'
import type { Vec3 } from './measurements.ts'

function label([x, y, z]: Vec3) {
  const max = Math.max(Math.abs(x), Math.abs(y), Math.abs(z))
  if (max < 0.999999) return 'Face loop'
  return (
    (max === Math.abs(z)
      ? z > 0
        ? 'Top'
        : 'Bottom'
      : max === Math.abs(y)
        ? y < 0
          ? 'Front'
          : 'Back'
        : x > 0
          ? 'Right'
          : 'Left') + ' loop'
  )
}

// Topological neighbors do not depend on the view, zoom or display mesh.
// A seam or a smooth transition between two surfaces is not a crease, so
// never include either in automatic multi-edge selections.
export function edgeNeighbors(shape: Shape3D, keys: Map<number, string>) {
  const adjacent = new Map<string, Adjacency>()
  const normals = new Map<string, Vec3[]>()
  const faces = shape.faces
  try {
    for (const face of faces) {
      const flat = face.geomType === 'PLANE'
      const dir = flat ? face.normalAt() : undefined
      const normal = dir?.toTuple()
      dir?.delete()
      const wires = face.wires
      try {
        for (const wire of wires) {
          const edges = wire.edges
          try {
            const group: Rim = { name: normal ? label(normal) : '', keys: [] }
            for (const edge of edges) {
              const key = keys.get(edge.hashCode)
              if (!key) continue
              const entry = adjacent.get(key) ?? {}
              adjacent.set(key, entry)
              const midpoint = key
                .split(':')[2]
                .split(',')
                .map((v) => Number(v) / 1e5) as Vec3
              let n = normal
              if (n) {
                group.keys.push(key)
                const [x, y, z] = n
                entry.plane = [x, y, z, x * midpoint[0] + y * midpoint[1] + z * midpoint[2]] as FacePlane
                entry.rims ??= []
                entry.rims.push(group)
              } else {
                try {
                  const at = face.normalAt(midpoint)
                  n = at.toTuple()
                  at.delete()
                } catch {
                  continue
                }
              }
              const list = normals.get(key) ?? []
              list.push(n)
              normals.set(key, list)
            }
          } finally {
            for (const edge of edges) edge.delete()
          }
        }
      } finally {
        for (const wire of wires) wire.delete()
      }
    }
    for (const [key, entry] of adjacent) {
      const [a, b] = normals.get(key) ?? []
      entry.sharp = !!(a && b && Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) < 0.999999)
      if (entry.rims) entry.rims = entry.rims.filter((r) => r.keys.length >= 2 && r.keys.length <= 128)
    }
  } finally {
    for (const face of faces) face.delete()
  }
  return adjacent
}
