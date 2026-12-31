import { carryFeature, carryPath } from './attachments.ts'
import { faceOf, facing, reference, type Face, type FaceRef } from './faces.ts'
import { appendDrawing } from './files.ts'
import { buildSolids, coverageOf, flatPatch } from './kernel.ts'
import { expand, readDrawing, uid, type Drawing, type SolidMesh } from './model.ts'
import { motionAround, opposite, toPlane, toWorld, type Motion, type Plane } from './planes.ts'
import { projectBlob } from './projectIO.ts'
import type { FaceSelection } from './selection.ts'
import { ringArea } from './outlines.ts'
import type { Pt } from './sketchTools.ts'

export type StampFace = {
  face: FaceRef
  body: string
  plane: Plane
  level: number
  center: Pt
  width: number
  height: number
  contours: Pt[][]
}
export type StampOperation = 'sketch' | 'raise' | 'engrave'
export interface StampPosition {
  x: number
  y: number
  angle: number
}
const nothing = 'This face has changed. Select a flat face again.'
function footprint(mesh: SolidMesh, plane: Plane, level: number, patch?: number) {
  const triangles: Pt[][] = []
  const vertices = mesh.positions
  const onPlane = (i: number) => toPlane(plane, [vertices[i], vertices[i + 1], vertices[i + 2]])
  const tol = Math.max(0.000015, Math.abs(level) * 2e-7)
  for (let i = 0; i < vertices.length; i += 9) {
    if (patch !== undefined && mesh.patches?.[i / 9] !== patch) continue
    const corners = [onPlane(i), onPlane(i + 3), onPlane(i + 6)]
    if (patch === undefined && corners.some((p) => Math.abs(p[2] - level) > tol)) continue
    triangles.push(corners.map(([x, y]): Pt => [x, y]))
  }
  return triangles.length ? flatPatch(triangles) : []
}

// Work in a frame looking at the outside of the part. The preview comes from the
// connected visible patch, including any cuts made after the original sketch.
export function stampFace(face?: Face, pick?: FaceSelection): StampFace | undefined {
  if (!face || !pick?.flat) return
  const outside = face.side === 1 ? face : facing(face, opposite(face.plane))
  if (!outside) return
  const { plane, level } = outside
  const contours = footprint(pick.mesh, plane, level, pick.patch)
  if (!contours.length) return
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  for (const c of contours)
    for (const [x, y] of c) {
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
    }
  if (Math.min(x1 - x0, y1 - y0) < 1e-5) return
  return {
    face: reference(outside),
    body: pick.mesh.id,
    plane,
    level,
    center: [(x0 + x1) / 2, (y0 + y1) / 2],
    width: x1 - x0,
    height: y1 - y0,
    contours,
  }
}

export function stampMotion(surface: StampFace, at: StampPosition, into: boolean): Motion {
  const { x, y, angle } = at
  if (
    ![x, y, angle].every(Number.isFinite) ||
    Math.max(Math.abs(x), Math.abs(y)) > 10000 ||
    Math.abs(angle) > 360
  )
    throw Error('Check the offsets and rotation.')
  const { plane, center, level } = surface
  const turn = motionAround([0, 0, 1], angle).turn
  // The imported Y coordinate is reversed for a cut. Reversing the normal
  // at the same time keeps the image readable while depth grows into the face.
  const sign = into ? -1 : 1
  return {
    turn: {
      x: toWorld(plane, turn.x),
      y: toWorld(plane, [sign * turn.y[0], sign * turn.y[1], 0]),
      z: toWorld(plane, [0, 0, sign]),
    },
    by: toWorld(plane, [center[0] + x, center[1] + y, level]),
  }
}

export function stampArtwork(
  doc: Drawing,
  source: Drawing,
  surface: StampFace,
  at: StampPosition,
  op: StampOperation,
): Partial<Drawing> {
  const live = faceOf(doc.features, surface.face, surface.plane)
  const target = doc.features.find((f) => f.id === surface.body && !f.hidden)
  if (!live || live.side !== 1 || !target || Math.abs(live.level - surface.level) > 1e-6) throw Error(nothing)
  if (op === 'sketch' ? source.features.length : !source.features.length)
    throw Error('Select a filled region or use Sketch.')
  const motion = stampMotion(surface, at, op === 'engrave')
  const placed: Drawing = {
    ...source,
    paths: source.paths?.map((p) => {
      const moved = carryPath(p, motion)
      if (!moved) throw Error('This drawing cannot be rotated. Try a different angle.')
      return moved
    }),
    features: source.features.map((f) => {
      const moved = carryFeature(f, motion)
      const label = op === 'raise' ? 'Relief' : 'Engraving'
      return f.op === 'new' ? { ...moved, name: (label + ' · ' + f.name).slice(0, 48) } : moved
    }),
  }
  const add = appendDrawing(doc, placed)
  if (op === 'sketch') {
    add.paths = add.paths?.map((p, i) =>
      i < (doc.paths?.length || 0)
        ? p
        : {
            ...p,
            support: surface.face.of.split('~')[0],
            on: surface.face,
            level: surface.level,
          },
    )
    readDrawing({ ...doc, ...add })
    projectBlob({ ...doc, ...add })
    return add
  }
  // Every color is a complete extrusion with all its islands and openings.
  // Use the existing solid operations so a ring never drills through its base,
  // and undo rolls back the whole import, including its linked paths, together.
  const fs = add.features!
  const tools = fs.slice(doc.features.length)
  const roots = tools.filter((f) => f.op === 'new')
  if (!roots.length || roots.length + (doc.combines?.length || 0) > 500)
    throw Error('This would exceed the 500 operation limit. Choose fewer filled regions.')
  const solids = buildSolids(expand(tools))
  if (solids.length !== roots.length)
    throw Error('A filled shape could not form a solid. Adjust the artwork.')
  for (const mesh of solids) {
    const cap = footprint(mesh, surface.plane, surface.level)
    // Each island by itself. One that is beside the face would hang in the air.
    const islands = cap.filter((ring) => ringArea(ring) > 0)
    if (!islands.length || islands.some((ring) => coverageOf([ring], surface.contours) < 1e-5))
      throw Error('A filled shape misses the selected face. Drag it onto the material or turn off its color.')
  }
  const combines = [
    ...(doc.combines || []),
    ...roots.map((f) => ({
      id: uid(),
      a: surface.body,
      b: f.id,
      op: op === 'raise' ? ('join' as const) : ('cut' as const),
      hidden: false,
    })),
  ]
  const change = { ...add, combines, selected: '' }
  const checked = readDrawing({ ...doc, ...change })
  projectBlob(checked)
  const before = buildSolids(expand(doc.features), doc.combines).find((m) => m.id === surface.body)
  const after = buildSolids(expand(checked.features), checked.combines).find((m) => m.id === surface.body)
  if (!before) throw Error(nothing)
  if (!after || !(after.volume > 0)) throw Error('This would remove the whole part. Try a smaller depth.')
  const difference = (after.volume - before.volume) * (op === 'raise' ? 1 : -1)
  if (!(difference > Math.max(1e-8, before.volume * 1e-12)))
    throw Error('The artwork did not change the part. Check its position and depth.')
  return change
}
