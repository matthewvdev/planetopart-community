import { motionBetween, move, type Vec3 } from './planes.ts'
import type { Feature } from './model.ts'
import type { EdgeTrace } from './edgePick.ts'
import { exactSeed } from './edgeGroups.ts'

// Saved STEP keys and tessellation coordinates belong to the part before
// placement. Reconstruct the chosen edges at the part's current position.
// Keep the kernel key order intact when moving the grip toward a tapped face.
export function resumeTraces(f: Feature, edges: EdgeTrace[], hit?: Vec3) {
  if (!f.mesh || !f.edgeFinish || f.edgeFinish.detail) throw Error('Use Edit edges for this finish.')
  const [x, y, z] = f.mesh.center
  const motion = motionBetween(
    { x, y, z, rotation: 0 },
    { plane: f.plane, x: f.x, y: f.y, z: f.z + f.h / 2, rotation: f.rotation },
  )
  const byKey = new Map(edges.map((e) => [e.key, e]))
  const selected = f.edgeFinish.keys.map((key) => {
    const src = byKey.get(key)?.points
    if (!src || src.length < 6 || src.length % 6)
      throw Error('This saved edge could not be identified. Choose Edit edges.')
    const points = new Float64Array(src.length)
    for (let i = 0; i < src.length; i += 3) points.set(move(motion, [src[i], src[i + 1], src[i + 2]]), i)
    return { key, points }
  })
  if (!selected.length || new Set(f.edgeFinish.keys).size !== selected.length)
    throw Error('The saved finish has invalid edges.')
  const picks = selected.map((e) => exactSeed(f.id, e))
  let best = Infinity
  let anchor = picks.at(-1)!.point
  if (hit)
    for (const { points: p } of selected) {
      for (let i = 0; i < p.length; i += 6) {
        const dx = p[i + 3] - p[i],
          dy = p[i + 4] - p[i + 1],
          dz = p[i + 5] - p[i + 2]
        const len = dx * dx + dy * dy + dz * dz
        if (len < 1e-16) continue
        const t = Math.max(
          0,
          Math.min(1, ((hit[0] - p[i]) * dx + (hit[1] - p[i + 1]) * dy + (hit[2] - p[i + 2]) * dz) / len),
        )
        const point: Vec3 = [p[i] + t * dx, p[i + 1] + t * dy, p[i + 2] + t * dz]
        const dist = Math.hypot(point[0] - hit[0], point[1] - hit[1], point[2] - hit[2])
        if (dist < best) {
          best = dist
          anchor = point
        }
      }
    }
  return { selected, picks, anchor }
}
