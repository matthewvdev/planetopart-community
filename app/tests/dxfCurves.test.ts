import { test } from 'node:test'
import assert from 'node:assert/strict'
import { importDXF } from '../src/dxf.ts'
import { dxfReport } from '../src/dxfBlocks.ts'
import type { WireSketch } from '../src/pathTypes.ts'
import type { Feature } from '../src/model.ts'
import { cubicAt, splineCubics, type Cubic } from '../src/smooth.ts'
import { loopArea, nearest, type Pt } from '../src/sketchTools.ts'

/** Group codes and values in one line, as in '0 LINE 10 5'. */
const read = (entities: string, blocks = '', unit = 4) => {
  const paths: WireSketch[] = [],
    report = dxfReport(),
    text = `0 SECTION 2 HEADER 9 $INSUNITS 70 ${unit} 0 ENDSEC 0 SECTION 2 BLOCKS ${blocks} 0 ENDSEC 0 SECTION 2 ENTITIES ${entities} 0 ENDSEC 0 EOF`,
    features = importDXF(text.trim().split(/\s+/).join('\n'), paths, report)
  return { features, paths, report }
}
const spline = (degree: number, knots: number[], poles: Pt[], weights: number[] = [], z = 0) =>
  ` 0 SPLINE 8 Cam 70 8 71 ${degree} 72 ${knots.length} 73 ${poles.length} 74 0 ` +
  [
    ...knots.map((k) => `40 ${k}`),
    ...weights.map((w) => `41 ${w}`),
    ...poles.map(([x, y], i) => `10 ${x} 20 ${y} 30 ${i * z}`),
  ].join(' ')
const line = (a: Pt, b: Pt) => ` 0 LINE 8 Cam 10 ${a[0]} 20 ${a[1]} 11 ${b[0]} 21 ${b[1]} `
const near = (a: number, b: number, tol: number, why = '') =>
  assert.ok(Math.abs(a - b) <= tol, `${why} ${a} should be ${b}`)
const at = (p: Pt, q: Pt) => assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-9, `${p} is not ${q}`)
/** The splines of a feature as cubics, where it stands. */
const cubics = (f: Feature) =>
  Object.values(f.splines ?? {}).flatMap((p) =>
    splineCubics(p).map((c) => c.map(([x, y]): Pt => [x + f.x, y + f.y]) as Cubic),
  )
/** How far a place is from the outline of a feature. */
const off = (f: Feature, [x, y]: Pt) => Math.min(...f.curveLoop!.map((c) => nearest(c, [x - f.x, y - f.y]).d))
const P: Pt[] = [
  [0, 0],
  [10, 25],
  [30, 30],
  [40, 5],
  [60, 20],
  [70, 0],
]

test('a cubic spline and a line close an outline, and the spline stays exactly what it was', () => {
  const { features, paths, report } = read(spline(3, [0, 0, 0, 0, 1, 2, 3, 3, 3, 3], P) + line(P[5], P[0]))
  assert.deepEqual([features.length, paths.length, report.skipped.size, report.approximated], [1, 0, 0, 0])
  const [f] = features,
    [a, b, c, ...none] = cubics(f)
  assert.equal(none.length, 0)
  assert.equal(f.name, 'Cam')
  // Its first piece by hand: with a knot at 1 three times, the poles go half and a third of the way.
  at(a[0], P[0])
  at(a[1], P[1])
  at(a[2], [20, 27.5])
  at(a[3], b[0])
  at(b[3], c[0])
  at(c[3], P[5])
  // It runs on without a bend where one piece ends and the next begins, and as fast as before.
  for (const [p, q] of [
    [a, b],
    [b, c],
  ])
    at([p[3][0] - p[2][0], p[3][1] - p[2][1]], [q[1][0] - q[0][0], q[1][1] - q[0][1]])
  // The arcs for the display are close by, and all of them carry its name.
  assert.ok(f.curveLoop!.every((k) => k.kind === 'line' || /^s\d+~\d+[ab]?$/.test(k.id!)))
  for (const k of [a, b, c]) for (const t of [0.1, 0.35, 0.5, 0.8]) near(off(f, cubicAt(k, t)), 0, 0.0051)
})
test('the same in inches, turned over by a block that is stretched', () => {
  const [low, top, end]: Pt[] = [
    [0, 0],
    [1, 2],
    [2, 0],
  ]
  const { features } = read(
      ' 0 INSERT 8 Cam 2 B 10 3 20 1 41 -2 42 1 ',
      ` 0 BLOCK 2 B 10 0 20 0 ${spline(2, [0, 0, 0, 1, 1, 1], [low, top, end])} ${line(end, low)} 0 ENDBLK `,
      1,
    ),
    [f] = features,
    [c] = cubics(f)
  // A parabola: its area is two thirds of the box around it.
  near(Math.abs(loopArea(f.curveLoop!)), (2 / 3) * 4 * 1 * 25.4 ** 2, 0.02)
  assert.deepEqual(
    [c[0], c[3]].map((p) => p.map((v) => +v.toFixed(6))).sort((p, q) => p[0] - q[0]),
    [
      [-25.4, 25.4],
      [76.2, 25.4],
    ],
  )
})
test('a circle out of a spline with weights is a circle, and other weights are followed closely', () => {
  const h = Math.SQRT1_2,
    round = [1, 1, 0, -1, -1, -1, 0, 1, 1].map((x, i, all): Pt => [20 * x + 5, 20 * all[(i + 6) % 8]])
  const { features } = read(spline(2, [0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4], round, [1, h, 1, h, 1, h, 1, h, 1]))
  assert.deepEqual([features.length, features[0].shape], [1, 'circle'])
  near(features[0].w, 40, 1e-3)
  near(features[0].x, 5, 1e-3)
  // Part of a hyperbola with a line below: a curve that no cubic is.
  const [f] = read(
    spline(
      2,
      [0, 0, 0, 1, 1, 1],
      [
        [0, 0],
        [10, 30],
        [20, 0],
      ],
      [1, 3, 1],
    ) + line([20, 0], [0, 0]),
  ).features
  for (let t = 0; t <= 1; t += 0.05) {
    const w = [(1 - t) ** 2, 6 * t * (1 - t), t * t],
      s = w[0] + w[1] + w[2]
    near(off(f, [(10 * w[1] + 20 * w[2]) / s, (30 * w[1]) / s]), 0, 0.0062)
  }
})
test('ellipses, whole and in parts, whichever way they are seen', () => {
  const [f] = read(`0 ELLIPSE 8 Cam 10 5 20 6 11 30 21 0 40 0.4 41 0 42 ${2 * Math.PI}`).features
  near(Math.abs(loopArea(f.curveLoop!)), Math.PI * 30 * 12, 0.05)
  near(f.w, 60, 1e-2)
  assert.ok(f.curveLoop!.every((c) => c.id!.startsWith('e')))
  // Half of it with a line across, from above and from below.
  for (const side of [1, -1]) {
    const [g] = read(
      `0 ELLIPSE 8 Cam 10 0 20 0 11 30 21 0 40 0.4 41 0 42 ${Math.PI} 230 ${side}` + line([-30, 0], [30, 0]),
    ).features
    near(Math.abs(loopArea(g.curveLoop!)), (Math.PI * 30 * 12) / 2, 0.03)
    near(g.y, 6 * side, 1e-2)
  }
  // On its own a part of one is a path with one curve in it.
  const { paths } = read('0 ELLIPSE 8 Cam 10 0 20 0 11 30 21 0 40 0.4 41 1 42 3' + line([90, 0], [99, 0]))
  assert.deepEqual(
    Object.values(paths[0].sketch!.curves).map((c) => c.kind),
    ['ellipse', 'line'],
  )
})
test('a spline that only says where it goes through, and what cannot be read', () => {
  const four = P.slice(0, 4),
    knots = [0, 0, 0, 0, 1, 1, 1, 1]
  const { paths } = read(
    '0 SPLINE 8 Cam 70 8 71 3 74 4 ' + four.map(([x, y]) => `11 ${x} 21 ${y} 31 0`).join(' '),
  )
  assert.equal(Object.keys(paths[0].sketch!.curves).length, 3)
  for (const p of four) near(Math.min(...paths[0].curves.map((c) => nearest(c, p).d)), 0, 1e-6)
  const { report } = read(
    spline(3, knots, four, [], 1) +
      spline(3, knots.slice(1), four) +
      spline(3, knots, four, [1, -1, 1, 1]) +
      ' 0 ELLIPSE 8 Cam 10 0 20 0 11 0 21 0 40 0.4' +
      line([0, 0], [10, 0]),
  )
  assert.deepEqual(Object.fromEntries(report.skipped), {
    '3D spline': 1,
    'Invalid spline': 2,
    'Invalid ellipse': 1,
  })
})
