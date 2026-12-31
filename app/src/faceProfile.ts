import { base, uid, type Feature } from './model.ts'
import { validSketch, type WireSketch } from './pathTypes.ts'
import type { Plane, Vec3 } from './planes.ts'
import {
  firstOf as startOf,
  lastOf as endOf,
  wholeOval,
  ovalPoint,
  degrees,
  outlineBounds as boundsOf,
  outlineArea as loopArea,
  outlineLength as lengthOf,
  type OutlineEdge as Curve,
} from './outlineGeometry.ts'
import { distance, type Curve as Basic, type Pt } from './sketchTools.ts'
import { add, addEllipse, curves, newSketch } from './sketch.ts'
import { exportDXF } from './dxf.ts'

export type ProfilePick = { id: string; point: Vec3; normal: Vec3 }
export type FaceProfile = {
  name: string
  plane: Plane
  level: number
  loops: Curve[][]
  area: number
  approximated: number
}
export function profileMetrics(loops: Curve[][]) {
  const all = loops.flat()
  const [left, bottom, right, top] = boundsOf(all)
  return {
    left,
    bottom,
    top,
    right,
    width: right - left,
    height: top - bottom,
    area: loops.reduce((sum, l, i) => sum + (i ? -1 : 1) * Math.abs(loopArea(l)), 0),
    length: all.reduce((sum, c) => sum + lengthOf(c), 0),
    count: all.length,
  }
}
export function profileSketch(face: FaceProfile, loops = face.loops) {
  const all = loops.flat()
  if (all.length > 512) throw Error('A sketch holds 512 segments. Try the outer boundary or save a DXF.')
  let sketch = add(
    newSketch(),
    all.filter((e): e is Basic => e.kind !== 'ellipse'),
    { rules: false },
  )
  for (const e of all)
    if (e.kind === 'ellipse') {
      const ends: [Pt, Pt] | undefined = wholeOval(e)
        ? undefined
        : e.sweep > 0
          ? [startOf(e), endOf(e)]
          : [endOf(e), startOf(e)]
      sketch = addEllipse(sketch, e.c, e.tip, e.other, { rules: false, ends })
    }
  const path: WireSketch = {
    id: uid(),
    name: (face.name.slice(0, 39) + ' outline').trim(),
    hidden: false,
    plane: face.plane,
    level: face.level,
    curves: curves(sketch),
    guides: [],
    sketch,
  }
  if (!validSketch(path) || Object.keys(sketch.curves).length !== all.length)
    throw Error('Some curves are too small to edit. Save this outline as DXF instead.')
  return path
}
export function outlineDXF(loops: Curve[][], atOrigin = false) {
  const { left, bottom } = profileMetrics(loops)
  const x = atOrigin ? -left : 0,
    y = atOrigin ? -bottom : 0
  const exact = new Map<string, Curve[]>()
  const features: Feature[] = loops.map((loop, i) => {
    const id = 'boundary' + i
    const f: Feature = {
      ...base,
      id,
      body: id,
      name: i ? 'Opening ' + i : 'Outer contour',
      rotation: 0,
      x,
      y,
      w: 1,
      d: 1,
      radius: 0,
      size: 0,
      h: 0,
    }
    if (loop.some((c) => c.kind === 'ellipse')) {
      exact.set(id, loop)
      return f
    }
    const circle = loop.length === 1 && loop[0].kind === 'circle' ? loop[0] : undefined
    if (circle)
      return { ...f, x: x + circle.c[0], y: y + circle.c[1], w: 2 * circle.r, d: 2 * circle.r, shape: 'circle' }
    return { ...f, shape: 'polygon', curveLoop: loop as Basic[] }
  })
  return exportDXF(features, [], exact)
}
function fmt(n: number) {
  if (!Number.isFinite(n)) throw Error('This edge has no finite coordinates.')
  return String(Number(n.toFixed(9)))
}
// SVG's Y axis points down. The CAD geometry here is in millimetres with
// Y pointing up. Preserve the true arc directions when changing coordinates.
export function contourData(loops: Curve[][]) {
  const point = ([x, y]: Pt) => fmt(x) + ' ' + fmt(-y)
  return loops
    .map((loop) => {
      const path = ['M' + point(startOf(loop[0]))]
      for (const c of loop) {
        if (c.kind === 'line') path.push('L' + point(c.b))
        else if (c.kind === 'ellipse') {
          const rotation = -Math.atan2(c.tip[1] - c.c[1], c.tip[0] - c.c[0]) / degrees
          const a = 'A' + fmt(distance(c.c, c.tip)) + ' ' + fmt(c.other) + ' ' + fmt(rotation) + ' '
          const direction = c.sweep > 0 ? '0 ' : '1 '
          if (wholeOval(c))
            path.push(
              a + '0 ' + direction + point(ovalPoint(c, c.start + c.sweep / 2)),
              a + '0 ' + direction + point(startOf(c)),
            )
          else path.push(a + (Math.abs(c.sweep) > 180 ? '1 ' : '0 ') + direction + point(endOf(c)))
        } else {
          const r = fmt(c.r),
            a = 'A' + r + ' ' + r + ' 0 '
          if (c.kind === 'circle') {
            path.push(a + '1 0 ' + point([c.c[0] - c.r, c.c[1]]), a + '1 0 ' + point([c.c[0] + c.r, c.c[1]]))
          } else
            path.push(
              a + (Math.abs(c.sweep) > 180 ? 1 : 0) + ' ' + (c.sweep > 0 ? 0 : 1) + ' ' + point(endOf(c)),
            )
        }
      }
      path.push('Z')
      return path.join(' ')
    })
    .join(' ')
}
export function outlineSVG(loops: Curve[][]) {
  const { left, top, width, height } = profileMetrics(loops)
  const margin = 0.5,
    w = fmt(width + 2 * margin),
    h = fmt(height + 2 * margin)
  const box = [fmt(left - margin), fmt(-top - margin), w, h].join(' ')
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="' +
    w +
    'mm" height="' +
    h +
    'mm" viewBox="' +
    box +
    '">\n<path fill="none" stroke="#000" stroke-width="0.05" stroke-linejoin="round" d="' +
    contourData(loops) +
    '"/>\n</svg>\n'
  return new Blob([xml], { type: 'image/svg+xml' })
}
