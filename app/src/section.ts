import type { Manifold, Vec3, Mat4 } from 'manifold-3d'
import { base, uid, validLoop, type SolidMesh, type Feature } from './model.ts'
import { boundingBox, mergeBoundingBoxes, type BoundingBox } from './measurements.ts'
import { polygon, toShape } from './sketchTools.ts'
import { exportDXF } from './dxf.ts'

export interface CutPlane {
  axis: 0 | 1 | 2
  offset: number
  flip: boolean
  split?: SplitView
}
export type SplitView = { id: string; both: boolean; gap: number; spread: boolean }
export type SectionView = CutPlane & {
  bounds: BoundingBox
  parts: { id: string; bounds: BoundingBox; volume: number }[]
}
export function planeSign({ axis, flip }: CutPlane) {
  return (axis === 1 ? 1 : -1) * (flip ? -1 : 1)
}
export function splitView(view: SectionView, id: string, center = false): SectionView {
  const { bounds } = view.parts.find((p) => p.id === id) || view.parts[0]
  const { axis, offset } = view
  return {
    ...view,
    bounds,
    offset: center || offset <= bounds.min[axis] || offset >= bounds.max[axis] ? bounds.center[axis] : offset,
    split: {
      both: true,
      gap: 0,
      spread: true,
      ...view.split,
      id: view.parts.find((p) => p.id === id)?.id || view.parts[0].id,
    },
  }
}
export function inspectView(view: SectionView): SectionView {
  return { ...view, split: undefined, bounds: mergeBoundingBoxes(view.parts.map((p) => p.bounds)) }
}
export function sectionView(meshes: SolidMesh[], axis: CutPlane['axis'] = 1): SectionView {
  const parts = meshes.map((m) => ({ id: m.id, bounds: boundingBox(m.positions), volume: m.volume }))
  const bounds = mergeBoundingBoxes(parts.map((p) => p.bounds))
  if (bounds.empty) throw Error('Show a solid to inspect a section.')
  return { bounds, axis, parts, offset: bounds.center[axis], flip: false }
}
export function faceName({ axis, flip }: CutPlane) {
  return (flip ? ['left', 'back', 'bottom'] : ['right', 'front', 'top'])[axis]
}
export function sectionMesh(solid: Manifold, view: CutPlane, render: (solid: Manifold) => SolidMesh) {
  const { axis, offset, flip } = view
  const sign = planeSign(view)
  const n: Vec3 = [0, 0, 0]
  n[axis] = sign
  const trimmed = solid.trimByPlane(n, sign * offset)
  try {
    if (trimmed.status() !== 'NoError') throw Error('Cannot calculate this section.')
    if (trimmed.isEmpty()) return
    const mesh = render(trimmed)
    // Transform the cutting plane to the XY plane with the retained material
    // facing +Z. Slice includes the low side of each solid at a discontinuity.
    const a = flip ? 1 : -1
    const mat: Mat4 =
      axis === 0
        ? [0, 0, sign, 0, a, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1]
        : axis === 1
          ? [a, 0, 0, 0, 0, 0, sign, 0, 0, 1, 0, 0, 0, 0, 0, 1]
          : [a, 0, 0, 0, 0, 1, 0, 0, 0, 0, sign, 0, 0, 0, 0, 1]
    const oriented = solid.transform(mat)
    try {
      const slice = oriented.slice(sign * offset)
      try {
        const clean = slice.simplify(1e-6)
        try {
          const loops = clean.toPolygons()
          if (a < 0)
            for (const loop of loops) {
              for (const p of loop) p[0] = -p[0]
              loop.reverse()
            }
          mesh.section = { loops, area: slice.area() }
        } finally {
          clean.delete()
        }
      } finally {
        slice.delete()
      }
    } finally {
      oriented.delete()
    }
    return mesh
  } finally {
    trimmed.delete()
  }
}
export function markFace(selected: Float32Array, m: SolidMesh, { axis, offset, flip }: CutPlane) {
  const p = m.positions,
    level = Math.fround(offset)
  const side = (axis === 1 ? -1 : 1) * (flip ? -1 : 1)
  for (let i = axis, k = 0; i < p.length; i += 9, k += 3) {
    if (Math.abs(p[i] - level) > 1e-6 || Math.abs(p[i + 3] - level) > 1e-6 || Math.abs(p[i + 6] - level) > 1e-6)
      continue
    const u = ((axis + 1) % 3) - axis,
      v = ((axis + 2) % 3) - axis
    const area =
      (p[i + 3 + u] - p[i + u]) * (p[i + 6 + v] - p[i + v]) -
      (p[i + 3 + v] - p[i + v]) * (p[i + 6 + u] - p[i + u])
    if (area * side > 0) selected.fill(2, k, k + 3)
  }
}

export function sectionDXF(meshes: SolidMesh[]) {
  return exportDXF(
    meshes.flatMap((m, i) =>
      (m.section?.loops ?? []).map((points, j): Feature => ({
        ...base,
        id: 's' + i + '~' + j,
        body: 's' + i + '~' + j,
        shape: 'polygon',
        name: 'Section ' + (i + 1),
        w: 1,
        d: 1,
        points,
      })),
    ),
  )
}
export function traceSection(meshes: SolidMesh[], view: CutPlane, count: number) {
  const { axis, offset } = view
  const plane = (['yz', 'xz', 'xy'] as const)[axis]
  const loops = meshes.flatMap((m) => m.section?.loops ?? [])
  if (!loops.length) throw Error('Move the section plane into the part.')
  if (loops.length + count > 500) throw Error('Too many contours. Export a DXF instead.')
  return loops.map((loop, i): Feature => {
    const id = uid()
    const shape = loop.length <= 2048 ? toShape(polygon(loop)) : undefined
    if (!shape || shape.w < 0.1 || shape.d < 0.1 || (shape.points && !validLoop(shape.points)))
      throw Error('Contours are too fine or complex. Export a DXF instead.')
    return {
      ...base,
      size: 0,
      ...shape,
      id,
      body: id,
      plane,
      h: 0,
      z: axis === 1 ? -offset : offset,
      name: 'Section ' + plane.toUpperCase() + ' · ' + (count + i + 1),
    }
  })
}
