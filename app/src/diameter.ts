import { attachedChanges } from './attachments.ts'
import { checkDrill } from './drill.ts'
import { buildSolids } from './kernel.ts'
import { pointToTrianglesDistance, type Vec3 } from './measurements.ts'
import {
  expand,
  localTranslation,
  modify,
  offsets,
  round,
  type Drawing,
  type Feature,
  type SolidMesh,
} from './model.ts'
import { faceSelection, type FaceSelection } from './selection.ts'
import { frameOf } from './planes.ts'

/** A diameter grip belongs to a cylindrical wall. Its direction is radial,
 * independent of the material side, so a drag away from the axis always
 * increases the diameter of a hole, post or counterbore. */
export type DiameterGrip = {
  id: string
  owner: string
  body: string
  mode: 'shaft' | 'head' | 'wall'
  size: number
  name: string
  center: Vec3
  direction: Vec3
  point: Vec3
  axis: Vec3
  count: number
}
const along = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const toWorld = (f: Feature, p: Vec3) => localTranslation(...p, f.plane, 'xy') as Vec3
export function diameterGrip(f: Feature, pick: FaceSelection): DiameterGrip | undefined {
  if (f.shape !== 'circle' || !f.h || f.revolve || f.mesh || f.draft || f.pathLink || pick.flat || pick.merged)
    return
  const owner = pick.mesh.owners[pick.patch]
  if (!owner || owner.split('~')[0] !== f.id) return
  const axis = frameOf(f.plane).z
  if (Math.abs(along(pick.normal, axis)) > 0.0001) return
  const placements = offsets(f),
    [dx, dy] = placements[f.pattern ? Number(owner.split('~')[1]) : 0] ?? []
  if (!Number.isFinite(dx)) return
  const [u, v, w] = localTranslation(...pick.point, 'xy', f.plane)
  const x = f.x + dx,
    y = f.y + dy
  const r = Math.hypot(u - x, v - y)
  if (r < 0.00001) return
  const dir = toWorld(f, [(u - x) / r, (v - y) / r, 0])
  if (Math.abs(along(dir, pick.normal)) < 0.992) return
  const inner = owner.endsWith('~wall') && f.shell
  const head = f.drill?.style === 'bore' && Math.abs(r * 2 - f.drill.head) < Math.abs(r * 2 - f.w)
  const size = inner ? round(f.w - 2 * inner.wall) : head ? f.drill!.head : f.w
  // Ruled, chamfered or tapering surfaces are deliberately excluded.
  if (Math.abs(size - r * 2) > Math.max(0.03, size * 0.009)) return
  const mode = inner ? 'wall' : head ? 'head' : 'shaft'
  const name = inner ? 'Inner diameter' : head ? 'Counterbore' : f.op === 'cut' ? 'Hole' : 'Diameter'
  return {
    id: f.id,
    owner,
    body: pick.mesh.id,
    mode,
    size,
    name,
    axis,
    center: toWorld(f, [x, y, w]),
    direction: dir,
    point: pick.point,
    count: placements.length,
  }
}
export function diameterPoint(grip: DiameterGrip, size: number): Vec3 {
  return grip.center.map((c, i) => c + (grip.direction[i] * size) / 2) as Vec3
}
// The old patch number becomes invalid after any remesh. Anchor the new
// pick on the same axial section and owner, rejecting a vanished wall.
function cylinderAt(mesh: SolidMesh, grip: DiameterGrip, size: number) {
  const p = mesh.positions,
    point = diameterPoint(grip, size)
  let closest: ReturnType<typeof pointToTrianglesDistance> | undefined
  let index = -1
  const axis = grip.axis
  let distance = Math.max(0.03, size * 0.009)
  const height = (i: number) => p[i] * axis[0] + p[i + 1] * axis[1] + p[i + 2] * axis[2]
  const base = along(grip.center, axis),
    level = along(point, axis)
  const radius = (i: number) => {
    const up = height(i) - base
    return Math.hypot(...axis.map((a, k) => p[i + k] - grip.center[k] - up * a))
  }
  for (let t = 0; t < mesh.owners.length; t++) {
    if (mesh.owners[t] !== grip.owner) continue
    const k = t * 9
    if (Math.abs(radius(k) - size / 2) > Math.max(0.02, size * 0.006)) continue
    const ends = [height(k), height(k + 3), height(k + 6)]
    if (level < Math.min(...ends) - distance || level > Math.max(...ends) + distance) continue
    const hit = pointToTrianglesDistance(point, p.subarray(k, k + 9))
    if (
      !hit ||
      hit.distance > distance ||
      Math.abs(along(hit.normal, axis)) > 0.0001 ||
      Math.abs(along(grip.direction, hit.normal)) < 0.992
    )
      continue
    index = t
    closest = hit
    distance = hit.distance
    if (distance < 1e-7) break
  }
  if (!closest || index < 0) return
  return faceSelection(mesh, index, closest.normal, closest.closest)
}

export function resizeDiameter(doc: Drawing, grip: DiameterGrip, requested: number) {
  const size = round(requested)
  if (!Number.isFinite(size) || size < 0.1 || size > 10000)
    throw Error('Use a diameter between 0.1 and 10,000 mm.')
  const f = doc.features.find((f) => f.id === grip.id)
  if (!f || f.hidden || f.shape !== 'circle') throw Error('Select the cylindrical wall again.')
  let patch: Partial<Feature> = { w: size }
  if (grip.mode === 'wall' && f.shell) patch = { shell: { ...f.shell, wall: round((f.w - size) / 2) } }
  if (grip.mode === 'head' && f.drill) patch = { drill: { ...f.drill, head: size } }
  const modified = modify(doc.features, grip.id, patch)
  const updated = modified.find((a) => a.id === grip.id)!
  if (f.shell && (!updated.shell || Math.abs(updated.shell.wall - (patch.shell ?? f.shell).wall) > 0.0001))
    throw Error('Keep enough material for the shell wall.')
  if (updated.size !== f.size) throw Error('Reduce the edge finish before making this diameter smaller.')
  if (updated.drill) {
    const problem = checkDrill(updated)
    if (problem) throw Error(problem)
  }
  const features = attachedChanges(doc, { features: modified }).features!
  const mesh = buildSolids(expand(features), doc.combines).find((m) => m.id === grip.body)
  const face = mesh && cylinderAt(mesh, grip, size)
  const revised = face && diameterGrip(updated, face)
  if (!face || !revised || revised.mode !== grip.mode || Math.abs(revised.size - size) > 0.0011)
    throw Error('This diameter would remove the selected wall. Try a smaller change.')
  return { features, face, grip: { ...grip, point: revised.point, size: revised.size } }
}
