import { onFace, type Face } from './faces.ts'
import { base, type Feature, constrain, round, uid, validLoop } from './model.ts'
import { featureCurves, toPoints, toShape, loopArea, reverse, type Curve, type Pt } from './sketchTools.ts'
import { offsetLoop, roundLoop, roundLimit } from './curveEdit.ts'
import { localWire } from './pathLinks.ts'
import { fitVertices } from './profileEdit.ts'

function shapesOf(f: Feature, d: number, rounding: boolean, face?: Face) {
  if (Math.abs(d) < 0.001) throw Error('Choose a nonzero distance.')
  if (f.revolve || ((f.mesh || f.pattern) && !face)) throw Error('Select a single sketch or extrusion.')
  if (f.outlines && !face) throw Error('Select a profile with a single outline.')
  const original = face?.outline || featureCurves(f)
  const loops = offsetLoop(original, d, { corners: rounding ? 'round' : 'sharp' })
  if (!loops.length) throw Error('No outline remains. Reduce the inward distance.')
  return { original, loops }
}
export function offsetProfiles(f: Feature, d: number, rounding: boolean, support?: Feature, face?: Face) {
  if (face && face.of.split('~')[0] !== support?.id) throw Error('Choose a face from the selected solid.')
  const { original, loops } = shapesOf(f, d, rounding, face)
  const profiles = loops.map((loop, i) => {
    const contour =
      loopArea(loop) < 0
        ? loop
            .slice()
            .reverse()
            .map((c) => reverse(c))
        : loop
    const s = toShape(contour)
    if (!s || s.w < 0.1 || s.d < 0.1 || s.w > 10000 || s.d > 10000 || (s.points && !validLoop(s.points)))
      throw Error('The offset is too small or complex. Adjust the distance.')
    const id = uid()
    return constrain({
      ...base,
      ...s,
      curveLoop: localWire(s, contour),
      id,
      op: support ? 'join' : 'new',
      body: support?.body || id,
      plane: f.plane,
      z: support ? round(support.z + support.h) : f.z,
      support: support?.id,
      ...(face ? onFace(face) : {}),
      name: ('Offset ' + (i + 1) + ' · ' + f.name).slice(0, 48),
      h: 0,
      size: 0,
      rim: 'top',
      color: f.color,
    })
  })
  return { profiles, paths: previewPaths([original, ...loops]) }
}
function previewPaths(loops: Curve[][]) {
  const paths = loops.map((l) => toPoints(l, 0.05))
  const width = (axis: 0 | 1) => {
    let min = Infinity,
      max = -Infinity
    for (const path of paths)
      for (const pt of path) {
        min = Math.min(min, pt[axis])
        max = Math.max(max, pt[axis])
      }
    return { center: (min + max) / 2, size: max - min }
  }
  const x = width(0),
    y = width(1)
  const scale = Math.min(260 / x.size, 130 / y.size)
  const draw = ([u, v]: Pt) => round(150 + (u - x.center) * scale) + ',' + round(80 - (v - y.center) * scale)
  return paths.map((path) => 'M' + path.map(draw).join('L') + 'Z')
}
export function roundAll(f: Feature, r: number) {
  if (f.shape !== 'polygon' || !f.points || f.outlines || f.pattern)
    throw Error('Select an individual polygon.')
  if (f.rules?.length) throw Error('Release the sketch constraints before replacing all corners.')
  const curves = featureCurves(f)
  const max = roundLimit(curves)
  if (r <= 0 || max < 0.001) throw Error('There are no sharp corners to round.')
  if (r > max + 1e-7) throw Error('Use a radius of ' + Math.floor(max * 1000) / 1000 + ' mm or less.')
  return fitVertices(f, toPoints(roundLoop(curves, r)))
}
