import { expand, type Drawing, type Feature } from '../model.ts'
import { toWorld, toPlane, type Vec3 } from '../planes.ts'
import type { SculptDraft } from './draft.ts'

// Respect the feature that made the hole or pocket. A mask applies to the
// editable vertices, never to the adjacent bodies or the CAD operations.
export function openingTools(doc: Drawing, draft: SculptDraft) {
  const body = draft.source?.id || draft.copiedFrom?.id
  if (!body) return []
  return doc.features.filter(
    (f) =>
      f.body === body &&
      f.op === 'cut' &&
      !f.hidden &&
      f.h > 0 &&
      (f.shape === 'circle' || f.shape === 'rect') &&
      !f.revolve &&
      !f.mesh &&
      !f.after &&
      !f.outlines &&
      !f.draft,
  )
}

// Compose the source frame, cutting plane and local sketch rotation once per
// cutter. Copied solids already use world axes and the original bounds center.
function projection(draft: SculptDraft, tool: Feature) {
  const angle = ((draft.source?.rotation || 0) * Math.PI) / 180
  const u = Math.cos(angle),
    v = Math.sin(angle)
  const turn = (tool.rotation * Math.PI) / 180,
    c = Math.cos(turn),
    s = Math.sin(turn)
  const transform = (p: Vec3): Vec3 => {
    const [x, y, z] = toPlane(tool.plane, toWorld(draft.source?.plane, p))
    return [c * x + s * y, -s * x + c * y, z]
  }
  const center = transform(draft.copiedFrom?.center || draft.origin)
  center[0] -= c * tool.x + s * tool.y
  center[1] -= -s * tool.x + c * tool.y
  center[2] -= tool.z
  return { center, x: transform([u, v, 0]), y: transform([-v, u, 0]), z: transform([0, 0, 1]) }
}

export function openingMask(doc: Drawing, draft: SculptDraft, feature: string, band: number) {
  if (!Number.isFinite(band) || band <= 0 || band > 10000) throw Error('Set a positive margin in millimeters.')
  const ids = new Set(
    openingTools(doc, draft)
      .filter((f) => !feature || f.id === feature)
      .map((f) => f.id),
  )
  if (!ids.size) throw Error('Choose an existing round or rectangular cut.')
  const tools = expand(doc.features).filter((f) => f.op === 'cut' && ids.has(f.id.split('~')[0]))
  if (tools.length > 192) throw Error('Choose a smaller hole pattern or paint the mask by hand.')
  const { positions: p, triangles: faces } = draft.surface
  const mask = new Float32Array(p.length / 3)
  for (const f of tools) {
    const { center: o, x: a, y: b, z: c } = projection(draft, f)
    // An outer envelope protects both the bore and the shoulder of a drill.
    const head = f.drill && f.drill.style !== 'plain' ? f.drill.head : 0
    const halfX = Math.max(f.w, head) / 2
    const circle = f.shape === 'circle'
    const halfY = circle ? halfX : f.d / 2
    const r = circle ? halfX : Math.max(0, Math.min(f.radius, halfX, halfY))
    for (let n = 0, j = 0; n < mask.length; n++, j += 3) {
      if (mask[n] === 1) continue
      const x = p[j],
        y = p[j + 1],
        z = p[j + 2]
      const height = o[2] + x * a[2] + y * b[2] + z * c[2]
      const dz = Math.max(0, -height, height - f.h)
      if (dz > band * 2) continue
      const dx = Math.abs(o[0] + x * a[0] + y * b[0] + z * c[0]) - halfX
      if (dx > band * 2) continue
      const dy = Math.abs(o[1] + x * a[1] + y * b[1] + z * c[1]) - halfY
      if (dy > band * 2) continue
      const px = Math.max(0, dx + r),
        py = Math.max(0, dy + r)
      const radial = Math.max(0, Math.sqrt(px * px + py * py) - r)
      const distance = Math.sqrt(radial * radial + dz * dz)
      const t = Math.max(0, Math.min(1, 2 - distance / band))
      mask[n] = Math.max(mask[n], t * t * (3 - 2 * t))
    }
  }
  // Lock the first ring of adjacent vertices, too. A triangle crossing the
  // rim otherwise bends when the brush moves its unprotected outer corner.
  const result = mask.slice()
  for (let i = 0; i < faces.length; i += 3) {
    const a = faces[i],
      b = faces[i + 1],
      c = faces[i + 2]
    const w = Math.max(mask[a], mask[b], mask[c])
    result[a] = Math.max(result[a], w)
    result[b] = Math.max(result[b], w)
    result[c] = Math.max(result[c], w)
  }
  if (!result.some((w) => w > 0))
    throw Error('No vertices are near this cut. Increase the margin or paint the mask by hand.')
  return result
}
