import type { EdgeSeed, EdgeTrace } from './edgePick.ts'
import type { Vec3 } from './measurements.ts'
import { edgeLength } from './edgePick.ts'

export type Rim = { name: string; keys: string[] }
export type FacePlane = [number, number, number, number]
export type Adjacency = { sharp?: boolean; rims?: Rim[]; plane?: FacePlane }
export type EdgeSet = { name: string; edges: EdgeTrace[] }
function parallel(u: Vec3, v: Vec3) {
  return Math.abs(u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) > 0.99999999
}
function onPlane(a?: FacePlane, b?: FacePlane) {
  return a && b && a.every((v, i) => Math.abs(v - b[i]) < 0.0001)
}
function ring(edge: EdgeTrace) {
  const [type, , , a, b] = edge.key.split(':')
  return type === 'CIRCLE' && !!a && a === b
}
function lineDirection({ points: p }: EdgeTrace): Vec3 {
  const x = p[3] - p[0],
    y = p[4] - p[1],
    z = p[5] - p[2],
    length = Math.hypot(x, y, z)
  return [x / length, y / length, z / length]
}
export function edgeGroups(edges: EdgeTrace[], picked: EdgeTrace) {
  const options: EdgeSet[] = []
  function offer(name: string, group: EdgeTrace[]) {
    if (group.length < 2 || group.length > 128 || !group.includes(picked) || group.some((e) => !e.sharp)) return
    if (options.some((o) => o.edges.length === group.length && o.edges.every((e) => group.includes(e)))) return
    options.push({ name, edges: group })
  }
  if (!picked.sharp) return options
  if (picked.rims?.length) {
    const indexed = new Map(edges.map((e) => [e.key, e]))
    for (const loop of picked.rims) {
      const complete = loop.keys.flatMap((k) => indexed.get(k) ?? [])
      if (complete.length === loop.keys.length) offer(loop.name, complete)
    }
  }
  if (picked.key.startsWith('LINE:')) {
    const dir = lineDirection(picked)
    offer(
      'Parallel',
      edges.filter((e) => e.sharp && e.key.startsWith('LINE:') && parallel(dir, lineDirection(e))),
    )
  }
  if (ring(picked)) {
    const size = edgeLength(picked)
    const alike = edges.filter((e) => e.sharp && ring(e) && Math.abs(edgeLength(e) - size) < 0.00005)
    offer(
      'Same plane & Ø',
      alike.filter((e) => onPlane(picked.plane, e.plane)),
    )
    offer('Same diameter', alike)
  }
  return options
}

// A synthetic selection comes directly from the kernel, even if the edge
// is on the back of the part. Retain the initial finger location as the grip.
export function exactSeed(id: string, edge: EdgeTrace): EdgeSeed {
  const p = edge.points
  const tangent = lineDirection(edge)
  return {
    id,
    index: -1,
    point: [(p[0] + p[3]) / 2, (p[1] + p[4]) / 2, (p[2] + p[5]) / 2],
    tangent,
    tolerance: 0.0001,
    points: Float32Array.from(p),
    length: edgeLength(edge),
    diameter: ring(edge) ? edgeLength(edge) / Math.PI : undefined,
    exactKey: edge.key,
  }
}
