import type { LessonSurface } from './lessonLoft.ts'
import type { Manifold } from 'manifold-3d'
import { throughSeats, seatMessage } from '../drillCheck.ts'
import { buildSolids } from '../kernel.ts'
import { loftFeature } from '../loft.ts'
import { boundingBox, mergeBoundingBoxes, type Vec3 } from '../measurements.ts'
import { expand, readDrawing, type Drawing, type SolidMesh } from '../model.ts'
import { sculptedBody } from './sculptedBody.ts'
import { compileRecipe } from './recipe.ts'

export type Review = {
  doc: Drawing
  meshes: SolidMesh[]
  size: Vec3
  volume: number
  notices: string[]
  checked: number
}

// Edits and export use the same geometry as this preview. Never accept a mesh,
// identifier for a saved project, URL or code from the caller.
export async function reviewRecipe(input: unknown, lesson?: LessonSurface): Promise<Review> {
  const plan = compileRecipe(input)
  const features = []
  for (const f of plan.doc.features) {
    const spec = plan.lofts.get(f.id),
      form = plan.forms.get(f.id)
    if (spec) {
      try {
        const reuse =
          lesson && JSON.stringify(spec) === lesson.profile ? async () => lesson.positions : undefined
        const shape = await loftFeature(
          {
            id: f.id,
            plane: f.plane || 'xy',
            origin: [f.x, f.y, f.z],
            sources: [],
            angle: f.rotation,
            spec,
          },
          reuse,
        )
        features.push({ ...shape, name: f.name, color: f.color, support: f.support })
      } catch {
        throw Error('Could not loft ' + f.name + '. Use simpler sections or try ruled surfaces.')
      }
    } else features.push(form ? sculptedBody(f, form, plan.strokes.get(f.id)) : f)
  }
  const doc = readDrawing({ ...plan.doc, features })
  const expanded = expand(doc.features)
  const meshes = buildSolids(expanded)
  const notices: string[] = []
  const present = new Set(meshes.flatMap((m) => m.owners))
  const names = new Map(features.map((f) => [f.id, f.name]))
  const boxes = meshes.map((m) => boundingBox(m.positions))
  const seat = seatMessage(throughSeats(features, meshes))
  if (seat) notices.push(seat)
  const missing = new Set<string>()
  for (const f of expanded) {
    if (f.op === 'new' && !meshes.some((m) => m.id === f.id && Number.isFinite(m.volume) && m.volume > 0))
      throw Error('“' + f.name + '” has no solid left. Check the cuts and intersections.')
    const source = f.id.split('~')[0]
    if (f.op !== 'new' && !present.has(f.id) && !missing.has(source)) {
      notices.push(
        'Check ' + names.get(source) + '. At least one operation leaves no visible face and may miss its body.',
      )
      missing.add(source)
    }
  }
  let checked = 0
  // Use the cached Manifold results during this synchronous visit only. Each
  // temporary intersection and connected component has its own WASM lifetime.
  const solids = new Map<string, Manifold>()
  buildSolids(expanded, [], false, undefined, {
    read: (solid, id) => {
      const pieces = solid.decompose()
      try {
        if (pieces.filter((p) => p.volume() > 1e-6).length > 1)
          notices.push(names.get(id) + ' has disconnected pieces. Check the join or use separate bodies.')
      } finally {
        for (const p of pieces) p.delete()
      }
      solids.set(id, solid)
    },
  })
  let tests = 0
  for (let i = 0; i < meshes.length; i++)
    for (let j = 0; j < i; j++) {
      const a = boxes[i],
        b = boxes[j]
      if (a.max.some((n, k) => n <= b.min[k] + 0.00001 || b.max[k] <= a.min[k] + 0.00001)) {
        checked++
        continue
      }
      if (++tests > 64) continue
      const left = meshes[i].id,
        right = meshes[j].id
      const common = solids.get(left)!.intersect(solids.get(right)!)
      try {
        const volume = common.volume()
        if (common.status() !== 'NoError' || !Number.isFinite(volume)) continue
        checked++
        if (volume > 0.0001)
          notices.push(
            names.get(left) +
              ' and ' +
              names.get(right) +
              ' overlap by ' +
              (volume < 0.01 ? '<0.01' : Number(volume.toFixed(2))) +
              ' mm³. Check that this is intentional.',
          )
      } finally {
        common.delete()
      }
    }
  if (checked < (meshes.length * (meshes.length - 1)) / 2)
    notices.push('Some pairs still need a fit check. Inspect small groups after opening.')
  if (plan.forms.size)
    notices.push(
      'Sculpted forms are meshes. Save the project to keep editing them. GLB keeps separate objects. Use STL or 3MF for printing.',
    )
  return {
    doc,
    meshes,
    notices,
    size: mergeBoundingBoxes(boxes).size,
    volume: meshes.reduce((v, m) => v + m.volume, 0),
    checked,
  }
}
