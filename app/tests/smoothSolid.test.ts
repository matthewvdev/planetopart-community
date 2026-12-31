import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getOC, importSTEP, measureVolume, type Shape3D } from 'replicad'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { exportSTEP } from '../src/step.ts'
import { expand, readDrawing, sample, type Drawing, type Feature } from '../src/model.ts'
import {
  add,
  addEllipse,
  addLine,
  addSpline,
  curves,
  dragPoint,
  newSketch,
  trimAt,
  type SketchDoc,
} from '../src/sketch.ts'
import { pathRegions } from '../src/paths.ts'
import { extrudeRegions } from '../src/regionTool.ts'
import { rebuildPaths } from '../src/pathLinks.ts'
import { findRegions } from '../src/regions.ts'
import { mirror } from '../src/patterns.ts'
import { transformBodies } from '../src/transform.ts'
import { attachedChanges } from '../src/attachments.ts'
import { offsetProfiles } from '../src/offset.ts'
import { cubicAt, splineCubics, trueEdges, runs, isRun, ownerOf, type Cubic, type Path } from '../src/smooth.ts'
import { circle, line, loopArea, type Pt } from '../src/sketchTools.ts'
import type { WireSketch } from '../src/pathTypes.ts'
import { dot, frameOf } from '../src/planes.ts'
import { importDXF } from '../src/dxf.ts'
import { readSVG } from '../src/svg.ts'
import { svgSketches } from '../src/svgSketch.ts'

await initKernel()
const near = (a: number, b: number, tol: number, why = '') =>
  assert.ok(Math.abs(a - b) <= tol, `${why} ${a} should be ${b}`)
const wire = (sketch: SketchDoc): WireSketch => ({
  id: 'w1',
  name: 'Path 1',
  hidden: false,
  plane: 'xy',
  level: 0,
  sketch,
  curves: curves(sketch),
  guides: [],
})
const doc = (sketch: SketchDoc): Drawing => ({
  ...sample(),
  features: [],
  combines: undefined,
  selected: '',
  paths: [wire(sketch)],
})
const again = (d: Drawing) => readDrawing(JSON.parse(JSON.stringify(d)))
/** Pull the areas that hold these points, 10 mm high. */
function pull(d: Drawing, ...at: Pt[]) {
  const draft = pathRegions(d, d.paths![0])
  draft.areas.forEach((a, i) => {
    if (at.some((p) => Math.hypot(a.inside[0] - p[0], a.inside[1] - p[1]) < 40)) draft.picked.add(i)
  })
  assert.equal(draft.picked.size, at.length)
  return again({ ...d, ...extrudeRegions(d, draft) })
}
/**
 * The area of a flat face from points along its edges, whichever way it lies. OpenCascade's own numbers for a face with
 * one long smooth edge can be a percent off.
 */
function flat(face: Shape3D['faces'][number]) {
  type Wire = ReturnType<typeof face.outerWire>
  const far = (a: number[], b: number[]) => Math.hypot(...a.map((v, k) => v - b[k]))
  const around = (wire: Wire, n: number) => {
    const rows = wire.edges.map((e) =>
      Array.from({ length: n + 1 }, (_, i): number[] => e.pointAt(i / n).toTuple()),
    )
    // Put the edges in a row, each the right way round.
    const chain = [rows.shift()!]
    while (rows.length) {
      const end = chain.at(-1)![n],
        i = rows.reduce(
          (b, r, k) =>
            Math.min(far(end, r[0]), far(end, r[n])) < Math.min(far(end, rows[b][0]), far(end, rows[b][n]))
              ? k
              : b,
          0,
        ),
        [r] = rows.splice(i, 1)
      chain.push(far(end, r[n]) < far(end, r[0]) ? r.reverse() : r)
    }
    const p = chain.flatMap((r) => r.slice(0, -1)),
      sum = [0, 0, 0]
    p.forEach((a, i) => {
      const [u, v] = [a, p[(i + 1) % p.length]].map((q) => q.map((x, k) => x - p[0][k]))
      sum[0] += u[1] * v[2] - u[2] * v[1]
      sum[1] += u[2] * v[0] - u[0] * v[2]
      sum[2] += u[0] * v[1] - u[1] * v[0]
    })
    return Math.hypot(...sum) / 2
  }
  const area = (w: Wire) => (4 * around(w, 800) - around(w, 400)) / 3
  return (
    area(face.clone().outerWire()) -
    face
      .clone()
      .innerWires()
      .reduce((s, w) => s + area(w), 0)
  )
}
async function exact(d: Drawing | Feature[]) {
  const [features, combines] = Array.isArray(d) ? [d, undefined] : [d.features, d.combines],
    up = frameOf(features[0].plane).z,
    file = await exportSTEP(features, combines),
    shape = (await importSTEP(file)) as Shape3D,
    oc = getOC(),
    check = new oc.BRepCheck_Analyzer(shape.wrapped)
  try {
    assert.ok(check.IsValid(), 'a valid solid')
    const flats = shape.faces
      .filter((f) => f.geomType === 'PLANE' && Math.abs(dot(f.normalAt().toTuple(), up)) > 0.999999)
      .map(flat)
      .sort((a, b) => b - a)
    assert.equal(flats.length, 2)
    near(flats[0], flats[1], 1e-6, 'top and bottom')
    near(measureVolume(shape), flats[0] * 10, 0.03 * flats[0] * 10)
    return {
      volume: flats[0] * 10,
      faces: shape.faces.map((f) => f.geomType),
      edges: shape.edges.map((e) => e.geomType),
      text: await file.text(),
    }
  } finally {
    check.delete()
    shape.delete()
  }
}
const shown = (d: Drawing | Feature[]) =>
  Array.isArray(d)
    ? buildSolids(expand(d)).reduce((s, m) => s + m.volume, 0)
    : buildSolids(expand(d.features), d.combines).reduce((s, m) => s + m.volume, 0)
/** The area under a closed row of cubics, exactly. */
const areaOf = (path: Path) => areaUnder(splineCubics(path))
function areaUnder(list: Cubic[]) {
  let twice = 0
  for (const [a, b, c, d] of list) {
    const x = (p: Pt, q: Pt) => p[0] * q[1] - p[1] * q[0]
    // Three tenths and so on: the integral of the products of Bernstein polynomials.
    twice += (6 * x(a, b) + 3 * x(a, c) + x(a, d) + 3 * x(b, c) + 3 * x(b, d) + 6 * x(c, d)) / 10
  }
  return Math.abs(twice / 2)
}
const P: Pt[] = [
  [0, 0],
  [20, 30],
  [50, 10],
  [80, 40],
  [100, 0],
]

test('an ellipse is an ellipse in STEP, whole and cut, whichever half is the longer one', async () => {
  for (const [tip, other] of [
    [[40, 0], 15],
    [[12, 9], 31],
  ] as [Pt, number][]) {
    const long = Math.hypot(...tip),
      d = pull(doc(addEllipse(newSketch(), [0, 0], tip, other)), [0, 0]),
      { volume, faces, edges, text } = await exact(d)
    near(volume, Math.PI * long * other * 10, 1e-4)
    assert.equal(faces.length, 3)
    assert.equal(edges.filter((e) => e === 'ELLIPSE').length, 2)
    assert.match(text, /ELLIPSE/)
    near(shown(d), volume, 0.0025 * volume)
    // Half of it, from the flat side and from the other one.
    const u: Pt = [tip[0] / long, tip[1] / long]
    for (const w of [
      [u[0], u[1]],
      [-u[1], u[0]],
      [Math.cos(1), Math.sin(1)],
    ] as Pt[])
      for (const side of [1, -1]) {
        let s = add(addEllipse(newSketch(), [0, 0], tip, other), [
          line([-80 * w[0], -80 * w[1]], [80 * w[0], 80 * w[1]]),
        ])
        const n: Pt = [-w[1] * side, w[0] * side],
          far = Math.hypot(n[0] * tip[0] + n[1] * tip[1], other * (n[0] * -u[1] + n[1] * u[0]))
        // Tap the far side of the ellipse to take it away.
        const spot = curves(s)
          .filter((c) => c.kind === 'arc')
          .map((c) =>
            c.kind === 'arc'
              ? ([
                  c.c[0] + c.r * Math.cos((c.start * Math.PI) / 180),
                  c.c[1] + c.r * Math.sin((c.start * Math.PI) / 180),
                ] as Pt)
              : ([0, 0] as Pt),
          )
          .reduce((a, b) => (b[0] * n[0] + b[1] * n[1] > a[0] * n[0] + a[1] * n[1] ? b : a))
        assert.ok(far > 0)
        s = trimAt(s, spot, 0.1)
        assert.equal(Object.values(s.curves)[0].kind, 'ellipse')
        const half = doc(s),
          draft = pathRegions(half, half.paths![0])
        assert.equal(draft.areas.length, 1)
        draft.picked.add(0)
        const cut = await exact(again({ ...half, ...extrudeRegions(half, draft) }))
        near(cut.volume, (Math.PI * long * other * 10) / 2, 1e-3, 'half')
        assert.ok(cut.edges.filter((e) => e === 'ELLIPSE').length >= 2)
      }
  }
})
test('a spline is one curve in STEP with a pole for each point, and the volume is that of the curve itself', async () => {
  const path: Path = { points: P, closed: true },
    d = pull(doc(addSpline(newSketch(), P, { closed: true })), [50, 20])
  const { volume, faces, edges, text } = await exact(d)
  near(volume, areaOf(path) * 10, 1e-4)
  assert.equal(faces.length, 3)
  assert.equal(edges.filter((e) => e === 'BSPLINE_CURVE').length, 2)
  // Five points and the first one again: eight poles.
  const poles = /B_SPLINE_CURVE_WITH_KNOTS\('',3,\(([^)]*)\)/.exec(text)!
  assert.equal(poles[1].split(',').length, 8)
  near(shown(d), volume, 0.002 * volume)
  // One face to click, not a hundred slivers.
  const [mesh] = buildSolids(expand(d.features))
  assert.equal(new Set(mesh.patches).size, 3)

  // Closed by a line, with a round hole in it, drawn in one sketch.
  let s = addLine(addSpline(newSketch(), P), [100, 0], [0, 0])
  s = add(s, [circle([22, 14], 5)])
  const open = doc(s),
    draft = pathRegions(open, open.paths![0])
  draft.picked.add(0)
  const plate = again({ ...open, ...extrudeRegions(open, draft) })
  assert.equal(plate.features.length, 2)
  const under: Path = { points: P },
    solid = await exact(plate)
  near(solid.volume, (areaOf(under) - Math.PI * 25) * 10, 1e-3)
  assert.equal(solid.faces.length, 5)
})
test('corners on a spline are where the drawn curves really cross', async () => {
  // Two lines, a circle and another spline across it. Every area adds up to the true one.
  const s = add(
    addSpline(addSpline(newSketch(), P, { closed: true }), [
      [-20, 12],
      [30, 22],
      [60, 17],
      [130, 25],
    ]),
    [line([35, -30], [35, 80]), line([70, -30], [74, 80]), circle([90, 10], 12)],
  )
  const d = doc(s),
    draft = pathRegions(d, d.paths![0]),
    inside = draft.areas
      .map((a, i) => i)
      .filter((i) => {
        const [x, y] = draft.areas[i].inside
        const [loop] = findRegions(curves(addSpline(newSketch(), P, { closed: true })))
        let odd = false
        const pts = splineCubics({ points: P, closed: true }).flatMap((c) =>
          Array.from({ length: 60 }, (_, k) => cubicAt(c, k / 60)),
        )
        pts.forEach((a, k) => {
          const b = pts[(k + 1) % pts.length]
          if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) odd = !odd
        })
        return !!loop && odd
      })
  assert.ok(inside.length >= 7, inside.length + ' areas')
  let sum = 0
  for (const i of inside) {
    const one = { ...draft, picked: new Set([i]) },
      { volume } = await exact(again({ ...d, ...extrudeRegions(d, one) }))
    near(volume / 10, draft.areas[i].area, 0.4)
    sum += volume
  }
  near(sum, areaOf({ points: P, closed: true }) * 10, 2e-3, 'all areas together')
})
test('spline outlines stay exact when they are edited, turned, mirrored and moved out', async () => {
  let s = addLine(addSpline(newSketch(), P), [100, 0], [0, 0], { rules: false })
  let d = pull(doc(s), [50, 12])
  const id = Object.keys(s.curves).find((k) => s.curves[k].kind === 'spline')!
  // The solid follows its sketch.
  s = dragPoint(s, (s.curves[id] as { via: string[] }).via[2], [50, 22])
  const item = wire(s)
  d = again({ ...d, paths: [item], features: rebuildPaths(d, item, findRegions(item.curves)) })
  const Q = P.map((p, i): Pt => (i === 2 ? [50, 22] : p)),
    want = areaOf({ points: Q }) * 10
  near((await exact(d)).volume, want, 1e-3, 'edited')
  const root = d.features[0]
  const spun = again({
    ...d,
    ...attachedChanges(d, transformBodies(d, [root], { by: [5, 6, 7], angle: 33, axis: [1, 2, 0.4] })),
  })
  near((await exact(spun)).volume, want, 1e-3, 'turned in space')
  for (const plane of ['yz', 'xz'] as const) {
    const { features } = mirror([{ ...root, pathLink: undefined }], { plane, offset: 150 })
    assert.equal(features.length, 1)
    const solid = await exact(features)
    near(solid.volume, want, 1e-3, 'mirrored')
    assert.equal(solid.faces.length, 4)
  }
  // Moved out by 2 mm there is no drawn curve behind it. It is still smooth, and one face.
  const { profiles } = offsetProfiles(root, 2, false),
    wide = profiles.map((f) => ({ ...f, h: 10 })),
    solid = await exact(wide)
  near(solid.volume / 10, Math.abs(loopArea(wide[0].curveLoop!)), 0.2)
  assert.ok(solid.faces.length <= 5, solid.faces.length + ' faces')
})
test('an outline without its splines, and one that belongs to another curve, fall back to the arcs', () => {
  const s = addLine(addSpline(newSketch(), P), [100, 0], [0, 0]),
    [area] = findRegions(curves(s)),
    id = ownerOf(area.outer.find((c) => c.id!.includes('~'))!.id)
  assert.equal(runs(area.outer).filter(isRun).length, 1)
  const kinds = (splines?: Record<string, Path>) =>
    trueEdges(area.outer, splines).map((e) => (e.kind === 'spline' ? e.poles.length : e.kind))
  assert.ok(kinds({ [id]: { points: P } }).includes(P.length + 2))
  for (const wrong of [
    undefined,
    {},
    { [id]: { points: P.map(([x, y]): Pt => [x, y + 1]) } },
    { other: { points: P } },
  ])
    assert.ok(Math.max(...kinds(wrong).filter((k): k is number => typeof k === 'number')) > 30)
})

test('a logo from an SVG file: every color a solid of its own, and as exact as the file', async () => {
  const d = readSVG(
    `<svg width="80mm" height="60mm" viewBox="0 0 80 60">
      <path fill="#1d4ed8" d="M10 30C10 10 40 5 50 25C60 45 30 55 10 30Z"/><circle cx="28" cy="28" r="6" fill="white"/>
      <ellipse cx="66" cy="42" rx="10" ry="5" fill="#f97316" transform="rotate(30 66 42)"/></svg>`,
    { center: false },
  )
  const [{ path, painted }, more] = svgSketches(d, 'Leaf'),
    drawing = readDrawing(
      JSON.parse(
        JSON.stringify({ ...sample(), features: [], combines: undefined, selected: '', paths: [path] }),
      ),
    )
  assert.equal(more, undefined)
  assert.deepEqual(
    painted.map((k) => k.color),
    ['#1d4ed8', '#f97316', '#ffffff'],
  )
  const blob = areaUnder([
    [
      [10, 30],
      [10, 50],
      [40, 55],
      [50, 35],
    ],
    [
      [50, 35],
      [60, 15],
      [30, 5],
      [10, 30],
    ],
  ])
  for (const [i, want] of [blob - 36 * Math.PI, 50 * Math.PI, 36 * Math.PI].entries()) {
    const draft = pathRegions(drawing, drawing.paths![0]),
      { picks } = painted[i]
    draft.areas.forEach((a, k) => picks.some((p) => p.id === a.id) && draft.picked.add(k))
    assert.equal(draft.picked.size, 1)
    const solid = again({ ...drawing, ...extrudeRegions(drawing, draft) }),
      { volume, edges } = await exact(solid)
    near(volume, want * 10, 2e-3, painted[i].color)
    near(shown(solid), volume, 0.003 * volume)
    assert.deepEqual(
      [...new Set(edges)].filter((e) => e !== 'LINE').sort(),
      [['BSPLINE_CURVE', 'CIRCLE'], ['ELLIPSE'], ['CIRCLE']][i],
    )
  }
})

test('an outline of splines and an ellipse from a DXF file is as exact in STEP', async () => {
  const tags = (text: string) => text.trim().split(/\s+/).join('\n'),
    file = tags(`0 SECTION 2 ENTITIES
      0 SPLINE 8 0 70 8 71 3 72 9 73 5 ${[0, 0, 0, 0, 1, 2, 2, 2, 2].map((k) => '40 ' + k).join(' ')}
      ${P.map(([x, y]) => `10 ${x} 20 ${y} 30 0`).join(' ')}
      0 ELLIPSE 8 0 10 50 20 0 11 50 21 0 40 0.4 41 ${Math.PI} 42 ${2 * Math.PI} 0 ENDSEC 0 EOF`)
  const [f] = importDXF(file),
    { volume, edges } = await exact([{ ...f, h: 10 }]),
    // The same spline from its poles, by hand: its two halves meet at the middle of the third leg.
    [a, b, c, d, e] = P,
    mid = (p: Pt, q: Pt): Pt => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2],
    [l, r] = [mid(b, c), mid(c, d)],
    m = mid(l, r)
  near(
    volume,
    (areaUnder([
      [a, b, l, m],
      [m, r, d, e],
      [e, e, a, a],
    ]) +
      (Math.PI * 50 * 20) / 2) *
      10,
    5e-3,
  )
  assert.ok(edges.includes('BSPLINE_CURVE') && edges.includes('ELLIPSE'))
})
