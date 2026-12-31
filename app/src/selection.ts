import type { Feature, SolidMesh } from './model.ts'
import type { Face } from './faces.ts'
import { boundingBox, surfaceArea, pointToTrianglesDistance } from './measurements.ts'
import { frameOf, toPlane, toWorld } from './planes.ts'

// The topology here belongs to this particular tessellation. It is never
// saved as a feature reference or a constraint in a user's project.
export type FaceSelection = {
  kind: 'face'
  mesh: SolidMesh
  patch: number
  area: number
  flat: boolean
  merged: boolean
  normal: [number, number, number]
  point: [number, number, number]
}
export type BodySelection = {
  kind: 'body'
  mesh: SolidMesh
  size: [number, number, number]
  area: number
}
export type Selection = FaceSelection | BodySelection

// A rounded rectangle's side walls are tangent to its corner arcs. A fillet
// is tangent to both the cap and the wall. A crease test alone can flood all
// the way around such a solid. Classify those transitions in sketch space.
export function surfaceClass(f: Feature) {
  const angle = (f.rotation * Math.PI) / 180,
    cos = Math.cos(angle),
    sin = Math.sin(angle)
  const frame = frameOf(f.plane)
  const X = (n: Float32Array, i: number) => n[i] * frame.x[0] + n[i + 1] * frame.x[1] + n[i + 2] * frame.x[2],
    Y = (n: Float32Array, i: number) => n[i] * frame.y[0] + n[i + 1] * frame.y[1] + n[i + 2] * frame.y[2],
    Z = (n: Float32Array, i: number) => n[i] * frame.z[0] + n[i + 1] * frame.z[1] + n[i + 2] * frame.z[2]
  if (f.mesh || f.revolve)
    return (n: Float32Array, i: number) => {
      // Keep planar supports separate from tangential rounded shoulders.
      if (Math.abs(Z(n, i)) > 0.9999999) return 1
      return f.mesh && (Math.abs(X(n, i)) > 0.9999999 || Math.abs(Y(n, i)) > 0.9999999) ? 2 : 0
    }
  const rect = f.shape === 'rect'
  return (n: Float32Array, i: number) => {
    const z = Math.abs(Z(n, i))
    if (z > 0.9999999) return 1
    const rim = z > 0.0005 && !f.draft
    if (!rect) return rim ? 3 : 2
    const u = X(n, i),
      v = Y(n, i),
      x = u * cos + v * sin,
      y = v * cos - u * sin
    const side = Math.min(Math.abs(x), Math.abs(y)) <= 0.0005 * Math.hypot(x, y)
    if (side && !rim) return 1
    return rim ? (side ? 3 : 4) : 2
  }
}

// Share the kernel's welded half-edge walk. Labels require only four bytes
// per triangle and work across Boolean seams. Vertex-only contact never joins.
export class SurfaceGroups {
  labels: Uint32Array
  constructor(count: number) {
    this.labels = Uint32Array.from({ length: count }, (_, i) => i)
  }
  root(i: number) {
    const p = this.labels
    while (i !== p[i]) {
      p[i] = p[p[i]]
      i = p[i]
    }
    return i
  }
  join(a: number, b: number) {
    const x = this.root(a),
      y = this.root(b)
    if (x !== y) this.labels[Math.max(x, y)] = Math.min(x, y)
  }
  finish() {
    for (let i = 0; i < this.labels.length; i++) this.labels[i] = this.root(i)
    return this.labels
  }
}

export function faceSelection(
  mesh: SolidMesh,
  triangle: number,
  normal: FaceSelection['normal'],
  point: FaceSelection['point'],
): FaceSelection | undefined {
  const p = mesh.positions,
    patch = mesh.patches?.[triangle]
  if (patch === undefined) return
  let merged = false
  let area = 0,
    flat = true
  const [x, y, z] = normal
  for (let t = 0; t < mesh.owners.length; t++) {
    if (mesh.patches![t] !== patch) continue
    if (mesh.owners[t] !== mesh.owners[triangle]) merged = true
    const i = t * 9
    const a = p[i + 3] - p[i],
      b = p[i + 4] - p[i + 1],
      c = p[i + 5] - p[i + 2]
    const u = p[i + 6] - p[i],
      v = p[i + 7] - p[i + 1],
      w = p[i + 8] - p[i + 2]
    const nx = b * w - c * v,
      ny = c * u - a * w,
      nz = a * v - b * u
    const twice = Math.hypot(nx, ny, nz)
    if (nx * x + ny * y + nz * z < twice * 0.999999) flat = false
    area += twice / 2
  }
  return { kind: 'face', mesh, patch, area, flat, merged, normal, point }
}
export function bodySelection(mesh: SolidMesh): BodySelection {
  return { kind: 'body', mesh, size: boundingBox(mesh.positions).size, area: surfaceArea(mesh.positions) }
}
export function containsTriangle(pick: FaceSelection, mesh: SolidMesh, triangle: number) {
  return mesh === pick.mesh && mesh.patches?.[triangle] === pick.patch
}

// A live pull remeshes the part and can change every triangle index. Track
// the plane and the old pick location, never reuse a stale triangle number.
export function refreshFace(mesh: SolidMesh, previous: FaceSelection, support: Face) {
  const [x, y] = toPlane(support.plane, previous.point)
  const where = toWorld(support.plane, [x, y, support.level])
  const p = mesh.positions
  let best = Infinity,
    hit = -1,
    landed = where
  const out = frameOf(support.plane).z
  const normal = out.map((n) => n * support.side + 0) as FaceSelection['normal']
  const off = (k: number) =>
    Math.abs(p[k] * out[0] + p[k + 1] * out[1] + p[k + 2] * out[2] - support.level) > 0.002
  for (let i = 0; i < mesh.owners.length; i++) {
    if (mesh.owners[i] !== support.of) continue
    const k = i * 9
    if (off(k) || off(k + 3) || off(k + 6)) continue
    const a = pointToTrianglesDistance(where, p.subarray(i * 9, i * 9 + 9))
    if (
      !a ||
      a.distance >= best ||
      a.normal[0] * normal[0] + a.normal[1] * normal[1] + a.normal[2] * normal[2] < 0.99999
    )
      continue
    best = a.distance
    hit = i
    landed = a.closest
    if (best < 1e-6) break
  }
  if (hit >= 0) return faceSelection(mesh, hit, normal, landed)
}
