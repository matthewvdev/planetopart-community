import { measureArea, type Edge, type Wire, type Face } from 'replicad'
import { buildParts } from './step.ts'
import { resolvePlanarFace } from './faceEngine.ts'
import type { Combine, Feature } from './model.ts'
import { planeFacing, toPlane, type Plane, type Vec3 } from './planes.ts'
import {
  degrees,
  firstOf as startOf,
  lastOf as endOf,
  turnEdge as reverse,
  outlineArea as loopArea,
  type OutlineEdge as Curve,
  type OvalTrim,
} from './outlineGeometry.ts'
import {
  arcThrough,
  between,
  circleThrough,
  cross,
  distance,
  sub,
  line,
  nearest,
  type Pt,
} from './sketchTools.ts'
import type { FaceProfile, ProfilePick } from './faceProfile.ts'

// The face and its trims remain owned by the geometry thread. Transfer the
// ordered 2D contour data only, in the outward view of the chosen face.
const tolerance = 1e-5,
  tooMany = 'This face is too detailed. Choose a simpler face or use a section.'
function order(groups: Curve[][]) {
  groups = groups.filter((a) => a.length > 0)
  if (!groups.length) throw Error('An outline is too small to draw.')
  const loop = groups.shift()!
  // TopExp_Explorer does not promise traversal order. Match both possible
  // endpoints of each topological edge, preserving the samples within it.
  while (groups.length) {
    const p = endOf(loop[loop.length - 1])
    let best = Infinity,
      index = -1,
      flip = false
    for (let i = 0; i < groups.length; i++) {
      const a = groups[i]
      const d = distance(startOf(a[0]), p),
        r = distance(endOf(a[a.length - 1]), p)
      if (Math.min(d, r) < best) {
        index = i
        flip = r < d
        best = Math.min(d, r)
      }
      if (best <= 1e-10) break
    }
    if (index < 0 || best > tolerance) throw Error('This outline has a gap. Check the source face.')
    const part = groups.splice(index, 1)[0]
    loop.push(...(flip ? part.reverse().map((c) => reverse(c)) : part))
  }
  if (distance(startOf(loop[0]), endOf(loop[loop.length - 1])) > tolerance)
    throw Error('The face contour is open.')
  return loop
}
type Budget = { curves: number; approximated: number }
function fromEdge(e: Edge, plane: Plane, budget: Budget): Curve[] {
  if (e.length < 1e-7) return []
  const curve = e.curve
  const point = (t: number): Pt => {
    const p = curve.pointAt(t)
    try {
      const [x, y] = toPlane(plane, p.toTuple())
      return [x, y]
    } finally {
      p.delete()
    }
  }
  const result: Curve[] = []
  const add = (c: Curve) => {
    if (++budget.curves > 12000) throw Error(tooMany)
    result.push(c)
  }
  try {
    const a = point(0),
      b = point(1)
    if (e.geomType === 'LINE') add(line(a, b))
    else if (e.geomType === 'CIRCLE') {
      if (distance(a, b) < 1e-8) {
        const circle = circleThrough(a, point(1 / 3), point(2 / 3))
        if (!circle) throw Error('A circular boundary could not be read.')
        add(circle)
      } else add(arcThrough(a, point(0.5), b))
    } else if (e.geomType === 'ELLIPSE') {
      const adaptor = curve.wrapped
      const at = (v: number): Pt => {
        const q = adaptor.Value(v)
        try {
          const [x, y] = toPlane(plane, [q.X(), q.Y(), q.Z()])
          return [x, y]
        } finally {
          q.delete()
        }
      }
      // Read the exact parametric axes in the chosen plane, even if this
      // edge starts halfway through a quadrant or is seen from the back.
      const tip = at(0),
        center = between(tip, at(Math.PI)),
        right = at(Math.PI / 2)
      const sign = cross(sub(tip, center), sub(right, center)) >= 0 ? 1 : -1
      const start = adaptor.FirstParameter(),
        last = adaptor.LastParameter()
      const oval: OvalTrim = {
        kind: 'ellipse',
        c: center,
        tip,
        other: distance(center, right),
        start: (sign * start) / degrees,
        sweep: (sign * (last - start)) / degrees,
      }
      if (
        !(oval.other > 1e-7 && distance(center, tip) + 1e-8 >= oval.other) ||
        distance(startOf(oval), a) > tolerance ||
        distance(endOf(oval), b) > tolerance ||
        Math.abs(oval.sweep) > 360.000001
      )
        throw Error('This elliptical edge could not be resolved in the face plane.')
      add(oval)
    } else {
      // Spline edges can bound planar STEP faces. Sample each
      // interval adaptively, checking each quarter as well as the midpoint.
      budget.approximated++
      const interval = (u: number, v: number, p: Pt, q: Pt, depth = 0) => {
        const l = line(p, q),
          h = (v - u) / 4,
          mid = point(u + h * 2)
        if ([point(u + h), mid, point(v - h)].some((pt) => nearest(l, pt).d > 0.005)) {
          if (depth >= 15) throw Error(tooMany)
          interval(u, u + 2 * h, p, mid, depth + 1)
          interval(u + 2 * h, v, mid, q, depth + 1)
        } else if (distance(p, q) > 1e-7) add(l)
      }
      let p = a
      for (let i = 1; i <= 8; i++) {
        const q = i === 8 ? b : point(i / 8)
        interval((i - 1) / 8, i / 8, p, q)
        p = q
      }
    }
    return result
  } finally {
    curve.delete()
  }
}
function traceWire(w: Wire, plane: Plane, budget: Budget) {
  const edges = w.edges
  try {
    if (edges.length > 4000) throw Error(tooMany)
    return order(edges.map((e) => fromEdge(e, plane, budget)))
  } finally {
    for (const e of edges) e.delete()
  }
}
function project(face: Face, name: string): FaceProfile {
  const normal = face.normalAt()
  const center = face.center
  try {
    const n = normal.toTuple() as Vec3
    const plane = planeFacing(n),
      level = toPlane(plane, center.toTuple())[2]
    const outer = face.clone().outerWire()
    const wires = face.wires
    const budget = { curves: 0, approximated: 0 }
    try {
      const loops = [
        traceWire(outer, plane, budget),
        ...wires.filter((w) => !outer.isSame(w)).map((w) => traceWire(w, plane, budget)),
      ]
      const area = measureArea(face)
      const projectedArea = loops.reduce((a, loop, i) => a + (i ? -1 : 1) * Math.abs(loopArea(loop)), 0)
      if (!(projectedArea > 0) || !Number.isFinite(projectedArea)) throw Error('This face has no usable area.')
      if (!budget.approximated && Math.abs(projectedArea - area) > Math.max(0.00001, area * 0.000001))
        throw Error('The traced area differs from the face. Select a different face.')
      return { name, plane, level, loops, area, approximated: budget.approximated }
    } finally {
      outer.delete()
      for (const wire of wires) wire.delete()
    }
  } finally {
    normal.delete()
    center.delete()
  }
}
export async function faceProfile(
  features: Feature[],
  combines: Combine[],
  pick: ProfilePick,
  notify?: (value: string) => void,
) {
  let previous = -1
  return buildParts(
    features,
    combines,
    (n, total) => {
      const pct = Math.floor((n * 100) / total)
      if (previous !== pct) notify?.(pct >= 98 ? 'Reading the face outline…' : 'Building solid · ' + pct + '%')
      previous = pct
    },
    (parts) => {
      const part = parts.find((p) => p.id === pick.id)
      if (!part) throw Error('Select a visible solid.')
      const f = resolvePlanarFace(part.shape, pick)
      try {
        return project(f, part.name)
      } finally {
        f.delete()
      }
    },
  )
}
