import { restoreLayers } from './layers.ts'
import { toWorld } from '../planes.ts'
import { visibleGeometry } from '../visibleGeometry.ts'
import { buildSolids, exampleSolids } from '../kernel.ts'
import { expand, round, type Feature, type Drawing } from '../model.ts'
import { boundingBox, mergeBoundingBoxes, type Vec3 } from '../measurements.ts'
import { newForm, seed, weldSurface, maxTriangles, tooDense, type Surface } from './surface.ts'
import type { SoftShape } from '../agent/recipe.ts'

export type SculptDraft = {
  kind: 'add' | 'edit' | 'copy'
  source?: Feature
  copiedFrom?: { id: string; center: Vec3 }
  shape?: SoftShape
  surface: Surface
  name: string
  color: string
  origin: Vec3
  detail?: number
}
export const presets: Record<SoftShape, { title: string; size: Vec3 }> = {
  sphere: { title: 'Sphere', size: [54, 54, 54] },
  pebble: { title: 'Pebble', size: [84, 58, 36] },
  cushion: { title: 'Cushion', size: [68, 52, 38] },
  egg: { title: 'Egg', size: [46, 46, 65] },
}
export function startForm(shape: SoftShape = 'pebble', detail = 24, size = presets[shape].size): SculptDraft {
  return {
    kind: 'add',
    name: presets[shape].title,
    shape,
    detail,
    color: '#cc764f',
    origin: [0, 0, size[2] / 2],
    surface: seed(shape, size, detail),
  }
}

// Refine long planar triangles where a CAD tessellation has only its corner
// vertices. Work from the final result, including cuts, leaving every original
// feature and formula intact.
function copySurface(doc: Drawing, id: string, span: number) {
  let surface: Surface | undefined
  buildSolids(expand(doc.features), doc.combines, false, undefined, {
    id,
    read: (solid) => {
      const count = solid.numTri()
      if (count > maxTriangles) throw Error(tooDense)
      let target = solid
      if (count < 16000) {
        const divisions = count > 5000 ? 8 : count > 1000 ? 14 : count > 120 ? 20 : 32
        const refined = solid.refineToLength(span / divisions)
        if (refined.status() === 'NoError' && refined.numTri() <= maxTriangles) target = refined
        else refined.delete()
      }
      try {
        const { triVerts, vertProperties, numProp } = target.getMesh()
        const triangles = new Float32Array(triVerts.length * 3)
        for (let i = 0; i < triVerts.length; i++)
          for (let j = 0; j < 3; j++) triangles[3 * i + j] = vertProperties[triVerts[i] * numProp + j]
        surface = weldSurface(triangles, boundingBox(triangles).center)
      } finally {
        if (target !== solid) target.delete()
      }
    },
  })
  if (!surface) throw Error('Select a visible solid to sculpt a copy.')
  return surface
}

export function startBody(doc: Drawing, body: string, copy = false): SculptDraft {
  const f = doc.features.find((x) => x.op === 'new' && x.id === body && !x.hidden)
  if (!f) throw Error('Select a visible body first.')
  if (f.sculpted && f.mesh && !copy)
    return {
      kind: 'edit',
      source: f,
      name: f.name,
      color: f.color,
      origin: [f.x, f.y, f.z + f.h / 2],
      surface: restoreLayers(weldSurface(f.mesh.positions, f.mesh.center), f.mesh.layers),
    }
  const meshes = buildSolids(expand(doc.features), doc.combines)
  const bounds = mergeBoundingBoxes(meshes.map((m) => boundingBox(m.positions)))
  const result = meshes.find((m) => m.id === body)
  if (!result) throw Error('The selected part has no material to sculpt.')
  const box = boundingBox(result.positions)
  const span = Math.max(...box.size)
  const surface = copySurface(doc, body, span)
  return {
    kind: 'copy',
    copiedFrom: { id: f.id, center: box.center },
    name: f.name.slice(0, 51) + ' · Sculpt',
    color: f.color,
    surface,
    origin: [round(bounds.max[0] + box.size[0] * 0.5 + Math.max(4, span * 0.1)), box.center[1], box.center[2]],
  }
}

export function sculptResult(draft: SculptDraft, name: string, color: string, origin: Vec3 = draft.origin) {
  if (!name.trim() || name.length > 64) throw Error('Give the body a short name.')
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw Error('Choose a body color.')
  if (origin.some((x) => !Number.isFinite(x) || Math.abs(x) > 10000))
    throw Error('Keep the center within 10,000 mm of the origin.')
  const f = newForm(name.trim(), color, draft.surface, origin, draft.source)
  const [body] = exampleSolids([f])
  if (!body || !(body.volume > 0))
    throw Error('The form needs a closed surface. Undo the last stroke and try again.')
  return f
}

// The brush works in local coordinates. Transform the whole reference group
// once instead of copying or rewriting the neighboring parts' vertex arrays.
export function referenceParts(doc: Drawing, f: Feature, excluded: ReadonlySet<string>) {
  const a = (f.rotation * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a)
  const world = (x: number, y: number, z: number) => [...toWorld(f.plane, [x, y, z]), 0]
  const frame = [
    ...world(c, s, 0),
    ...world(-s, c, 0),
    ...world(0, 0, 1),
    ...toWorld(f.plane, [f.x, f.y, f.z + f.h / 2]),
    1,
  ]
  const colors = new Map(doc.features.map((item) => [item.id, item.color]))
  const parts = visibleGeometry(doc, excluded)
    .filter((m) => m.id !== f.id)
    .map((m) => ({ mesh: m, color: colors.get(m.id) }))
  return { frame, parts }
}
