import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  add,
  areas,
  addEllipse,
  addLine,
  addPoint,
  addSpline,
  areaAt,
  axesOf,
  constrain,
  curves,
  dragCurve,
  dragPoint,
  dropPoint,
  erase,
  move,
  newSketch,
  offers,
  offsetArea,
  otherAxis,
  pickOf,
  profiles,
  readSketch,
  setLong,
  setSize,
  trimAt,
  trimPieces,
  under,
  type SketchDoc,
} from '../src/sketch.ts'
import { pathOf } from '../src/constraints.ts'
import { findRegions } from '../src/regions.ts'
import {
  bezierArcs,
  cubicAt,
  densePath,
  ellipseArcs,
  ellipseOf,
  FINE,
  isRun,
  onEllipse,
  ownerOf,
  polesOf,
  refit,
  runs,
  splineArcs,
  splineCubics,
  type Cubic,
  type Path,
  type Run,
} from '../src/smooth.ts'
import {
  circle,
  distance,
  endOf,
  lengthOf,
  line,
  loopArea,
  nearest,
  pointAt,
  startOf,
  tangentAt,
  type Curve,
  type Pt,
} from '../src/sketchTools.ts'

let seed = 7
const rnd = (a: number, b: number) => {
  seed = (Math.imul(seed, 48271) >>> 0) % 0x7fffffff
  return a + ((b - a) * seed) / 0x7fffffff
}
const near = (a: number, b: number, tol: number, why = '') =>
  assert.ok(Math.abs(a - b) <= tol, `${why} ${a} should be ${b}`)
/** Points along a spline, straight from its cubics. */
const dense = (path: Path, n = 40) =>
  splineCubics(path).flatMap((c) => Array.from({ length: n + 1 }, (_, i) => cubicAt(c, i / n)))
const off = (points: Pt[], list: Curve[]) =>
  Math.max(...points.map((p) => Math.min(...list.map((c) => nearest(c, p).d))))
/** Every joint of a chain closes and has no corner. */
function joined(list: Curve[], closed = false) {
  list.forEach((c, i) => {
    if (!i && !closed) return
    const before = list.at(i - 1)!
    assert.ok(distance(endOf(before), startOf(c)) < 1e-9, 'gap')
    const [u, v] = [tangentAt(before, 1), tangentAt(c, 0)]
    assert.ok(Math.abs(u[0] * v[1] - u[1] * v[0]) < 1e-6 && u[0] * v[0] + u[1] * v[1] > 0, 'corner')
  })
}
const wild = (n: number): Pt[] => {
  const out: Pt[] = []
  while (out.length < n) {
    const p: Pt = [rnd(0, 120), rnd(0, 80)]
    if (out.every((q) => distance(p, q) > 8)) out.push(p)
  }
  return out
}

test('a spline runs through its points without a jump in direction or curvature', () => {
  for (let k = 0; k < 40; k++) {
    const points = wild(3 + (k % 6)),
      path: Path = { points, closed: k % 2 === 1 }
    const list = splineCubics(path)
    assert.equal(list.length, points.length - (path.closed ? 0 : 1))
    list.forEach((c, i) => {
      assert.deepEqual(c[0], points[i])
      const b = list[(i + 1) % list.length]
      if (i === list.length - 1 && !path.closed) return
      const [h, g] = [c, b].map((q) => Math.sqrt(distance(q[0], q[3])))
      for (const x of [0, 1]) {
        near((3 * (c[3][x] - c[2][x])) / h, (3 * (b[1][x] - b[0][x])) / g, 1e-9, 'speed')
        near(
          (6 * (c[3][x] - 2 * c[2][x] + c[1][x])) / h ** 2,
          (6 * (b[2][x] - 2 * b[1][x] + b[0][x])) / g ** 2,
          1e-9,
          'bend',
        )
      }
    })
    // Without a direction the ends are not bent.
    if (!path.closed) for (const x of [0, 1]) near(list[0][2][x] - 2 * list[0][1][x] + list[0][0][x], 0, 1e-9)
  }
})
test('arcs never leave the curve by more than the tolerance, and join smoothly', () => {
  for (let k = 0; k < 40; k++) {
    const path: Path = { points: wild(2 + (k % 7)), closed: k % 3 === 1 },
      list = splineArcs(path, 's1')
    joined(list, path.closed && path.points.length > 2)
    assert.ok(off(dense(path), list) <= FINE * 1.15)
    assert.ok(list.every((c) => ownerOf(c.id) === 's1'))
    assert.equal(new Set(list.map((c) => c.id)).size, list.length)
  }
  for (const [a, b] of [
    [40, 20],
    [5, 3],
    [400, 100],
    [2, 0.5],
    [40, 39.9],
    [100, 1],
  ]) {
    const list = ellipseArcs([3, 4], [3 + a * 0.8, 4 + a * 0.6], b, 'e1')
    joined(list, true)
    for (const c of list)
      for (const t of [0, 0.3, 0.6, 1]) {
        const [x, y] = pointAt(c, t),
          u = ((x - 3) * 0.8 + (y - 4) * 0.6) / a,
          v = ((y - 4) * 0.8 - (x - 3) * 0.6) / b,
          n = Math.hypot(u, v)
        // First order distance to the ellipse.
        assert.ok(Math.abs(n - 1) / Math.hypot(u / a / n, v / b / n) < FINE * 1.3)
      }
    near(loopArea(list), Math.PI * a * b, 0.4 * FINE * 2 * Math.PI * Math.max(a, b))
  }
  // Round is round.
  assert.deepEqual(ellipseArcs([1, 2], [1, 12], 10, 'e1'), [circle([1, 2], 10, 'e1~0')])
})
test('a chain gives the one smooth curve back, for STEP and for editing', () => {
  for (let k = 0; k < 30; k++) {
    const path: Path = { points: wild(3 + (k % 5)), closed: k % 2 === 1 },
      [run, ...rest] = runs(splineArcs(path, 's1'), path.closed) as Run[],
      points = dense(path)
    assert.equal(rest.length, 0)
    assert.equal(run.closed, path.closed)
    near(off(points, splineArcs(densePath(run), 'x', 2e-4)), 0, 0.012, 'STEP')
    const few = refit(run)
    const far = off(points, splineArcs(few, 'x', 2e-4))
    assert.ok(
      few.points.length <= 130 && far < 3 * FINE + 1e-3,
      `refit ${few.points.length} points, ${far} off`,
    )
  }
  // Poles and knots are the same curve.
  const path: Path = { points: wild(6), start: [1, 0], end: [0, -1] },
    { poles, knots, mults } = polesOf(path)!,
    all = knots.flatMap((k, i) => Array<number>(mults[i]).fill(k))
  assert.equal(poles.length, path.points.length + 2)
  splineCubics(path).forEach((c, i) => {
    for (const t of [0.1, 0.5, 0.8]) {
      const u = knots[i] + (knots[i + 1] - knots[i]) * t,
        k = 3 + i,
        d = [0, 1, 2, 3].map((j) => [...poles[j + k - 3]])
      for (let r = 1; r <= 3; r++)
        for (let j = 3; j >= r; j--) {
          const a = (u - all[j + k - 3]) / (all[j + 1 + k - r] - all[j + k - 3])
          d[j] = d[j].map((v, x) => (1 - a) * d[j - 1][x] + a * v)
        }
      assert.ok(distance(d[3] as Pt, cubicAt(c, t)) < 1e-9)
    }
  })
  const oval = runs(ellipseArcs([3, 4], [23, 14], 7, 'e1'))[0] as Run,
    e = ellipseOf(oval)!
  near(distance(e.c, [3, 4]), 0, 1e-9)
  near(e.other, 7, 1e-9)
  near(Math.min(distance(e.tip, [23, 14]), distance(e.tip, [-17, -6])), 0, 1e-8)
  assert.equal(ellipseOf(runs(splineArcs({ points: wild(5), closed: true }, 's1'))[0] as Run), undefined)
})
test('Bézier curves with handles on their points, straight ones and one with a sharp turn', () => {
  const list: Cubic[] = [
    [
      [0, 0],
      [0, 0],
      [30, 40],
      [60, 0],
    ],
    [
      [60, 0],
      [90, -40],
      [100, 0],
      [100, 0],
    ],
  ]
  const arcs = bezierArcs(list, 'b1')
  joined(arcs)
  assert.ok(
    off(
      list.flatMap((c) => Array.from({ length: 50 }, (_, i) => cubicAt(c, i / 49))),
      arcs,
    ) <
      FINE * 1.15,
  )
  const flat: Cubic = [
    [0, 0],
    [10, 10],
    [20, 20],
    [30, 30],
  ]
  assert.deepEqual(bezierArcs([flat], 'b1'), [line([0, 0], [30, 30], 'b1~0')])
  const cusp: Cubic = [
    [0, 0],
    [100, 100],
    [0, 100],
    [100, 0],
  ]
  assert.ok(
    off(
      Array.from({ length: 80 }, (_, i) => cubicAt(cusp, i / 79)),
      bezierArcs([cusp], 'b1'),
    ) < 0.02,
  )
})

const P: Pt[] = [
  [0, 0],
  [20, 30],
  [50, 10],
  [80, 40],
  [100, 0],
]
const round = (s: SketchDoc) => readSketch(JSON.parse(JSON.stringify(s)))
test('splines and ellipses in a sketch: areas, picking, saving and moving', () => {
  let s = addSpline(newSketch(), P)
  assert.deepEqual(
    Object.values(s.curves).map((c) => c.kind),
    ['spline'],
  )
  assert.equal(areas(s).length, 0)
  s = addLine(s, [100, 0], [0, 0])
  assert.equal(areas(s).length, 1)
  const before = areas(s)[0],
    [shape] = profiles(s, [pickOf(before)])
  assert.equal(shape.outer.shape, 'polygon')
  near(loopArea(before.outer), loopArea([...splineArcs({ points: P }, 'x')].map((c) => c)) || 0, Infinity)
  // The area keeps its name while the curve changes, however many arcs it takes.
  const id = Object.keys(s.curves)[0],
    moved = dragPoint(s, (s.curves[id] as { via: string[] }).via[2], [50, 25])
  assert.notEqual(curves(moved).length, 0)
  assert.equal(areas(moved)[0].id, before.id)
  assert.ok(areas(moved)[0].area > before.area + 100)
  assert.deepEqual(round(s), s)
  // One tap means the whole curve, a tap on a point of it that point.
  const on = pointAt(curves(s)[9], 0.5)
  assert.deepEqual(under(s, on, 1), { kind: 'curve', id })
  assert.equal(under(s, [50.5, 10], 2)?.kind, 'point')
  // Moving takes all its points along, and the line that ends there.
  const all = move(s, [id], [5, 7])
  near(areas(all)[0].area, before.area, 1e-6)
  assert.equal(erase(s, [id]).curves[id], undefined)
  // Closing where it began.
  const loop = addSpline(newSketch(), [...P, [0, 0]])
  assert.equal((Object.values(loop.curves)[0] as { closed?: boolean }).closed, true)
  assert.equal(areas(loop).length, 1)
  assert.deepEqual(round(loop), loop)

  let e = addEllipse(newSketch(), [10, 10], [50, 10], 15)
  assert.equal(areas(e).length, 1)
  near(areas(e)[0].area, Math.PI * 40 * 15, 0.2)
  assert.deepEqual(round(e), e)
  const oval = Object.keys(e.curves)[0]
  assert.deepEqual(axesOf(e, oval), { long: 80, other: 30 })
  e = setSize(e, oval, 44).sketch
  e = setLong(e, oval, 60).sketch
  near(axesOf(e, oval)!.long, 60, 1e-6)
  near(axesOf(e, oval)!.other, 44, 1e-6)
  near(areas(e)[0].area, Math.PI * 30 * 22, 0.2)
  assert.equal(addEllipse(newSketch(), [0, 0], [10, 0], 10).curves.c2?.kind, 'circle')
  near(otherAxis([0, 0], [10, 0], [6, 8]), 10, 1e-9)
  // Pulled at its flat side it gets wider there, pulled at its tip longer.
  const free = addEllipse(newSketch(), [0, 0], [40, 0], 15),
    k = Object.keys(free.curves)[0]
  near(axesOf(dragCurve(free, k, [0, 15], [0, 20]), k)!.other, 40, 1e-6)
  near(axesOf(dragCurve(free, k, [39, 3], [50, 0]), k)!.long, 100, 1e-6)
})
test('damaged splines and ellipses in a file are refused', () => {
  const s = addEllipse(addSpline(newSketch(), P), [0, -50], [30, -50], 10),
    [a, b] = Object.keys(s.curves)
  for (const [k, bad] of [
    [a, { via: ['p1'] }],
    [a, { via: ['p1', 'nope'] }],
    [a, { via: ['p1', 'p2', 'p1'] }],
    [a, { ends: [null] }],
    [a, { ends: [{ turn: 'x' }, null] }],
    [a, { ends: [{ turn: 5, pull: -1 }, null] }],
    [a, { closed: 'yes' }],
    [b, { r: 0 }],
    [b, { r: 1e9 }],
    [b, { a: 'nope' }],
  ] as [string, object][])
    assert.throws(
      () => round({ ...s, curves: { ...s.curves, [k]: { ...s.curves[k], ...bad } } } as SketchDoc),
      /cannot be opened/,
    )
})
test('a spline that is trimmed keeps its shape exactly', () => {
  for (let k = 0; k < 40; k++) {
    const closed = k % 2 === 1,
      points = wild(4 + (k % 4)),
      free = addSpline(newSketch(), points, { closed })
    // Two walls across it.
    const x = rnd(30, 50),
      y = rnd(60, 90)
    let s = add(free, [line([x, -100], [x, 200]), line([y, -100], [y, 200])])
    const id = Object.keys(s.curves)[0],
      whole = dense({ points, closed }),
      middle = whole.find((p) => p[0] > x + 0.5 && p[0] < y - 0.5)
    if (!middle) continue
    const cut = trimPieces(s, middle, 0.5)
    assert.ok(cut.length > 0 && cut.every((c) => ownerOf(c.id) === id))
    s = trimAt(s, middle, 0.5)
    const parts = Object.keys(s.curves).filter((c) => s.curves[c].kind === 'spline')
    assert.ok(parts.length > 0 && parts.length <= 2)
    assert.ok(parts.includes(id))
    const now = curves(s).filter((c) => s.curves[ownerOf(c.id)].kind === 'spline')
    // Nothing moved, and only the piece is missing.
    const exact = splineArcs({ points, closed }, 'x', 1e-5)
    for (const p of parts) {
      const cubics = splineCubics(pathOf(s, p))
      for (const c of cubics)
        for (const t of [0.2, 0.5, 0.8]) {
          const at = cubicAt(c, t)
          assert.ok(off([at], exact) < 2e-5, 'moved ' + off([at], exact))
        }
    }
    const total = (l: Curve[]) => l.reduce((sum, c) => sum + lengthOf(c), 0)
    near(total(now) + total(cut), total(splineArcs({ points, closed }, 'x')), 0.05)
    assert.deepEqual(round(s), s)
    assert.ok(off([middle], cut) < 0.006)
  }
})
test('half an ellipse stays one, and an outline moved out becomes splines again', () => {
  let s = add(addEllipse(newSketch(), [0, 0], [40, 0], 20), [line([-60, 0], [60, 0])])
  s = trimAt(s, [0, -20], 1)
  assert.deepEqual(
    Object.values(s.curves).map((c) => c.kind),
    ['ellipse', 'line'],
  )
  near(areas(s)[0].area, (Math.PI * 40 * 20) / 2, 0.3)
  assert.deepEqual(round(s), s)
  // With nothing across it, it goes as a whole.
  assert.deepEqual(trimAt(addEllipse(newSketch(), [0, 0], [40, 0], 20), [0, 20], 1).curves, {})

  const loop = addSpline(newSketch(), wild(5), { closed: true }),
    wide = offsetArea(loop, areas(loop)[0].id, 3)
  const made = Object.values(wide.curves).filter((c) => c.kind === 'spline')
  assert.ok(made.length >= 2, 'an outline of splines, not of a hundred arcs')
  assert.ok(Object.values(wide.curves).length < 12)
  assert.deepEqual(round(wide), wide)
})
test('smooth out of a line, points added and taken away', () => {
  let s = addLine(newSketch(), [-30, 0], [0, 0], { rules: false })
  s = addSpline(s, P)
  const [flat, id] = Object.keys(s.curves)
  assert.deepEqual(
    offers(s, [flat, id]).map((r) => r.type),
    ['tangent'],
  )
  const tied = constrain(s, offers(s, [flat, id])[0]).sketch
  const [first] = curves(tied).filter((c) => ownerOf(c.id) === id)
  near(tangentAt(first, 0)[1], 0, 1e-9)
  assert.deepEqual(round(tied), tied)
  // The line turns, and the spline follows it.
  const end = (tied.curves[flat] as { a: string }).a,
    turned = dragPoint(tied, end, [-30, -30]),
    [now] = curves(turned).filter((c) => ownerOf(c.id) === id)
  near(tangentAt(now, 0)[0], Math.SQRT1_2, 1e-6)
  assert.deepEqual(offers(tied, [flat, id]), [])

  const more = addPoint(s, id, [35, 25])
  assert.ok(more.point)
  assert.equal((more.sketch.curves[id] as { via: string[] }).via.length, 6)
  const less = dropPoint(more.sketch, more.point!)!
  assert.deepEqual(less.curves, s.curves)
  // The point a line hangs on stays.
  assert.equal(dropPoint(s, (s.curves[id] as { via: string[] }).via[0]), undefined)
})
test('two splines through the same points are two curves when they leave them another way', () => {
  const up: Cubic = [
      [0, 0],
      [5, 12],
      [25, 12],
      [30, 0],
    ],
    down: Cubic = [
      [30, 0],
      [25, -12],
      [5, -12],
      [0, 0],
    ]
  const s = add(newSketch(), [...bezierArcs([up], 'a'), ...bezierArcs([down], 'b')])
  assert.equal(Object.keys(s.curves).length, 2)
  assert.equal(areas(s).length, 1)
  // The same one again, also from the other end, is already there.
  const back = [...down].reverse() as Cubic
  assert.equal(add(s, bezierArcs([back], 'c')), s)
})
test('a curve this version does not know comes from a newer one', () => {
  const s = addSpline(newSketch(), [
    [0, 0],
    [10, 5],
    [20, 0],
  ])
  const [id] = Object.keys(s.curves)
  const as = (c: object) => ({ ...s, curves: { [id]: { ...s.curves[id], ...c } } })
  assert.throws(() => readSketch(as({ kind: 'clothoid' })), /newer version/)
  assert.throws(() => readSketch(as({ via: ['p1'] })), /damaged/)
})
test('an outline with specks in it still closes', () => {
  // Two halves of an ellipse that begin a hair beside its tips, and a line across.
  for (const off of [0, 1e-5, 1e-4, 1e-3, 0.004, 0.02]) {
    const { p } = onEllipse([0, 0], [30, 0], 12, (off * 180) / Math.PI / 12),
      q: Pt = [-p[0], -p[1]]
    const all = findRegions([
      ...ellipseArcs([0, 0], [30, 0], 12, 'e1', [p, q]),
      ...ellipseArcs([0, 0], [30, 0], 12, 'e2', [q, p]),
      line(p, q, 'l3'),
    ])
    assert.equal(all.length, 2, 'off ' + off)
    near(all[0].area + all[1].area, Math.PI * 30 * 12, 0.05)
  }
  // Short lines after each other, all of them shorter than what counts as a miss.
  for (const step of [0.0004, 0.0009, 0.0015, 0.0019]) {
    const row = Array.from({ length: 6 }, (_, i): Pt => [10 + step * i, step * (i % 2)]),
      loop = [[0, 10], [0, 0], ...row, [20, 10]] as Pt[]
    const all = findRegions(loop.map((p, i) => line(p, loop[(i + 1) % loop.length], 'l' + i)))
    assert.equal(all.length, 1, 'step ' + step)
    near(all[0].area, 150, 0.05)
  }
})
