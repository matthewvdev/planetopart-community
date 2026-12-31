import {
  basicFaceExtrusion,
  Vector,
  makeVertex,
  measureDistanceBetween,
  measureVolume,
  getOC,
  type Face,
  type Shape3D,
} from 'replicad'
import { validFaceOperation, type FaceOperation } from './faceOperation.ts'
import type { Vec3 } from './measurements.ts'
const dot = (p: Vec3, n: Vec3) => p[0] * n[0] + p[1] * n[1] + p[2] * n[2]
const closed = 'This edit must leave one closed solid.'

/** Identify a planar face on the imported B-rep. A plane alone is ambiguous
 * for separated pads, so measure from the picked point to the trimmed face. */
export function resolvePlanarFace(shape: Shape3D, op: Pick<FaceOperation, 'point' | 'normal'>) {
  const target = makeVertex(op.point)
  const faces = shape.faces
  let best: Face | undefined
  try {
    let distance = Math.max(0.00002, Math.hypot(...op.point) * 2e-7)
    for (const f of faces) {
      if (f.geomType !== 'PLANE') continue
      const dir = f.normalAt()
      const n = dir.toTuple()
      dir.delete()
      if (dot(n, op.normal) < 0.999999) continue
      const center = f.center
      const offset = Math.abs(dot(n, center.toTuple()) - dot(n, op.point))
      center.delete()
      if (offset > distance) continue
      const d = measureDistanceBetween(target, f)
      if (d > distance) continue
      distance = d
      best = f
      if (d < 1e-8) break
    }
    if (!best) throw Error('Choose a flat face farther from its edge.')
    return best.clone()
  } finally {
    target.delete()
    for (const face of faces) face.delete()
  }
}

export function finishFace(shape: Shape3D, op: FaceOperation): Shape3D {
  if (!validFaceOperation(op)) throw Error('Check the face direction and distance.')
  const face = resolvePlanarFace(shape, op)
  let result: Shape3D | undefined
  try {
    if (op.kind === 'shell') {
      result = shape.shell(op.size, (ff) => ff.inList([face]), 0.0001)
    } else {
      // Extrude the actual trimmed surface, preserving arcs and inner wires.
      const n = face.normalAt()
      const travel = new Vector(n.toTuple().map((x) => x * op.size) as Vec3)
      n.delete()
      try {
        const prism = basicFaceExtrusion(face, travel)
        try {
          result = op.size > 0 ? shape.fuse(prism) : shape.cut(prism)
        } finally {
          prism.delete()
        }
      } finally {
        travel.delete()
      }
    }
    const oc = getOC()
    const check = new oc.BRepCheck_Analyzer(result.wrapped)
    try {
      if (!check.IsValid()) throw Error(closed)
    } finally {
      check.delete()
    }
    const solids = result.solids
    try {
      if (solids.length !== 1) throw Error(closed)
    } finally {
      for (const s of solids) s.delete()
    }
    const volume = measureVolume(result),
      change = volume - measureVolume(shape)
    if (!(volume > 1e-6) || !(op.kind === 'shell' || op.size < 0 ? change < -1e-7 : change > 1e-7))
      throw Error(closed)
    const output = result
    result = undefined
    return output
  } catch (error) {
    if (error instanceof Error && error.message === closed) throw error
    throw Error(
      op.kind === 'shell'
        ? 'Try a thinner wall or a different opening.'
        : 'Try a shorter distance or a different flat face.',
    )
  } finally {
    result?.delete()
    face.delete()
  }
}
