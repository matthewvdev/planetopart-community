import { projectBlob } from './projectIO.ts'
import { base, uid, expand, round, type Drawing, type Feature, type SolidMesh } from './model.ts'
import { place, solidHistory, encodeBytes } from './edgeFinish.ts'
import { planeSign, type SectionView } from './section.ts'
import { targetFor } from './timeline.ts'
import { buildSolids } from './kernel.ts'

export function problem(view: SectionView, meshes: SolidMesh[]) {
  const split = view.split
  if (!split) return 'Choose a body to split.'
  const part = view.parts.find((p) => p.id === split.id)
  if (!part || !Number.isFinite(view.offset)) return 'Choose a visible solid.'
  const { min, max } = part.bounds
  if (view.offset - min[view.axis] < 0.09999 || max[view.axis] - view.offset < 0.09999)
    return 'Leave at least 0.1 mm of material on each side.'
  if (!Number.isFinite(split.gap) || split.gap < 0 || split.gap > 10000) return 'Check the separation distance.'
  if (
    meshes.length !== (split.both ? 2 : 1) ||
    meshes.some(
      (m) => m.id !== part.id || !m.section?.area || m.volume < 1e-7 || m.volume >= part.volume - 1e-7,
    )
  )
    return 'Slide the plane until it cuts through material.'
  return ''
}

// The finite half-space safely extends past the displayed bounding box.
// It intersects the combined result, including features added after a Union.
function limit(doc: Drawing, root: Feature, view: SectionView, positive: boolean): Feature {
  const { axis, bounds, offset } = view
  const low = bounds.min.map((a) => a - 5),
    high = bounds.max.map((a) => a + 5)
  if (positive) low[axis] = offset
  else high[axis] = offset
  return {
    ...base,
    ...targetFor(doc, root),
    id: uid(),
    op: 'intersect',
    name: 'Cutting plane',
    radius: 0,
    size: 0,
    x: (low[0] + high[0]) / 2,
    y: (low[1] + high[1]) / 2,
    z: low[2],
    w: high[0] - low[0],
    d: high[1] - low[1],
    h: high[2] - low[2],
  }
}

export function isMeshOnly(features: Feature[]) {
  return features.some((f) => !f.hidden && f.h && f.mesh && !f.sourceSTEP && !f.loft && !f.sweep)
}

export async function splitBody(doc: Drawing, view: SectionView) {
  const options = view.split
  if (!options) throw Error('Choose a body to split.')
  const root = doc.features.find((f) => f.id === options.id && f.op === 'new' && !f.hidden)
  if (!root) throw Error('Select a visible solid.')
  if (doc.features.length + (options.both ? 2 : 1) > 500) throw Error('This split would exceed 500 items.')
  const group = solidHistory(doc, root)
  const meshes = buildSolids(expand(group.features), group.steps, false, view)
  const error = problem(view, meshes)
  if (error) throw Error(error)
  const asMesh = isMeshOnly(group.features)
  const items: Feature[] = []
  for (const mesh of meshes) {
    const sign = planeSign(view) * (mesh.otherSide ? -1 : 1)
    let positions = mesh.positions
    let sourceSTEP: string | undefined
    if (!asMesh) {
      const { exportSTEP, importSTEP } = await import('./step.ts')
      const clip = limit(doc, root, view, sign > 0)
      const file = await exportSTEP([...group.features, clip], group.steps)
      if (file.size > 16 * 1024 * 1024) throw Error('Each split piece must be under 16 MB.')
      positions = (await importSTEP(file)).positions
      sourceSTEP = 'data:application/step;base64,' + encodeBytes(new Uint8Array(await file.arrayBuffer()))
    }
    if (positions.length > 1350000) throw Error('One piece exceeds 150,000 triangles. Choose a simpler body.')
    const direction = (sign > 0 ? ['Right', 'Back', 'Upper'] : ['Left', 'Front', 'Lower'])[view.axis]
    const piece: Feature = {
      ...place(positions, mesh.otherSide ? '#6398d9' : root.color),
      sourceSTEP,
      name: (direction + ' · ' + root.name).slice(0, 48),
    }
    if (options.both && options.gap) {
      const key = (['x', 'y', 'z'] as const)[view.axis]
      piece[key] += (sign * options.gap) / 2
    }
    items.push(piece)
  }
  const result = buildSolids(items)
  if (
    result.length !== items.length ||
    result.some((m, i) => Math.abs(m.volume - meshes[i].volume) > 0.02 * meshes[i].volume + 0.01)
  )
    throw Error('The split preview and new bodies differ. Move the plane and try again.')
  const features = [
    ...doc.features.map((f) => (group.sources.has(f.id) ? { ...f, hidden: true } : f)),
    ...items,
  ]
  const large =
    items.reduce((n, f) => n + f.mesh!.positions.length, 0) > 200000 || doc.features.some((f) => f.mesh)
  if (large) projectBlob({ ...doc, features })
  return { features, selected: items[0].id }
}
