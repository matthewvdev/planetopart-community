import type { Manifold } from 'manifold-3d'
import { matrixOf } from './planes.ts'
import { buildSolids } from './kernel.ts'
import { expand, type Drawing, type Plane, round } from './model.ts'
import { fitCircle, circle, polygon, distance, line, arcThrough, type Pt, type Curve } from './sketchTools.ts'

export type Trace = { id: string; plane: Plane; level: number; slice: boolean; arcs: boolean }

function readPlane(part: Manifold, { plane, level, slice }: Trace) {
  // Bring the solid into the sketch, the inverse of how the sketch lies in the model.
  const view = part.transform(matrixOf(plane, true))
  try {
    const section = slice ? view.slice(level) : view.project()
    try {
      const clean = section.simplify(0.0001)
      try {
        return clean.toPolygons()
      } finally {
        clean.delete()
      }
    } finally {
      section.delete()
    }
  } finally {
    view.delete()
  }
}
function fit(points: Pt[]) {
  const f = fitCircle(points)
  if (!f || f.r < 0.001 || f.r > 100000 || f.error > 0.0002) return
  let way = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    if (Math.abs(distance(f.c, a) - f.r) > 0.0005) return
    if (!i) continue
    const b = points[i - 1]
    if (distance(a, b) > 0.4 * f.r) return
    const sign = Math.sign((a[0] - f.c[0]) * (b[1] - f.c[1]) - (a[1] - f.c[1]) * (b[0] - f.c[0]))
    if (sign === 0 || (way && sign !== way)) return
    way = sign
  }
  return f
}
function traceLoop(loop: Pt[], arcs: boolean): Curve[] {
  if (!arcs || loop.length < 8) return polygon(loop)
  const complete = loop.length >= 20 && fit([...loop, loop[0]])
  if (complete) return [circle([round(complete.c[0]), round(complete.c[1])], round(complete.r))]
  // Start at the end of a long edge so a rounded corner is never split at the seam.
  let i = 0,
    span = 0
  for (let j = 0; j < loop.length; j++) {
    const d = distance(loop[j], loop[(j + 1) % loop.length])
    if (d > span) {
      i = (j + 1) % loop.length
      span = d
    }
  }
  const points = [...loop.slice(i), ...loop.slice(0, i + 1)]
  const curves: Curve[] = []
  for (let j = 0; j + 1 < points.length;) {
    let end = j + 6
    if (end < points.length && fit(points.slice(j, end + 1))) {
      while (end + 1 < points.length && end - j < 256 && fit(points.slice(j, end + 2))) end++
      const a = points[j],
        b = points[end],
        c = arcThrough(a, points[(j + end) >> 1], b)
      if (
        c.kind === 'arc' &&
        Math.abs(c.sweep) >= 15 &&
        points.slice(j, end + 1).every((p) => Math.abs(distance(c.c, p) - c.r) < 0.0005)
      ) {
        curves.push(c)
        j = end
        continue
      }
    }
    curves.push(line(points[j], points[j + 1]))
    j++
  }
  return curves
}

export function traceBody(doc: Drawing, trace: Trace, available = 512) {
  let loops: Pt[][] = []
  buildSolids(expand(doc.features), doc.combines, false, undefined, {
    id: trace.id,
    read: (part) => {
      loops = readPlane(part, trace)
    },
  })
  if (!loops.length)
    throw Error(
      trace.slice ? 'The plane misses the solid. Move it inside the body.' : 'The projection is empty.',
    )
  if (loops.reduce((s, p) => s + p.length, 0) > 12000) throw Error('The outline is too detailed for one path.')
  const curves = loops.flatMap((loop) => traceLoop(loop, trace.arcs))
  if (curves.length > available)
    throw Error('The projection needs ' + curves.length + ' curves. This path has room for ' + available + '.')
  if (!curves.length) throw Error('The projection is empty.')
  return curves
}
