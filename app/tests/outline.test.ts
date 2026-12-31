import { onEllipse } from '../src/smooth.ts'
import { addLine } from '../src/sketch.ts'
import { exportSTEP } from '../src/step.ts'
import { outlineLength, turnEdge, type OvalTrim } from '../src/outlineGeometry.ts'
import type { Pt } from '../src/sketchTools.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { base, sample, readDrawing, type Feature, type Drawing } from '../src/model.ts'
import { initKernel } from '../src/kernel.ts'
import { faceProfile } from '../src/outlineEngine.ts'
import { profileSketch, outlineDXF, outlineSVG, profileMetrics } from '../src/faceProfile.ts'
import { importDXF } from '../src/dxf.ts'
import { frameOf, toWorld, type Vec3 } from '../src/planes.ts'
import { addEllipse, newSketch, curves } from '../src/sketch.ts'
import { pathRegions } from '../src/paths.ts'
import { extrudeRegions } from '../src/regionTool.ts'
import { loopArea } from '../src/sketchTools.ts'

await initKernel()
const near = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, a + ' vs ' + b)
const make = (id: string, p: Partial<Feature> = {}): Feature => ({
  ...base,
  name: id,
  id,
  body: id,
  shape: 'rect',
  x: 0,
  y: 0,
  z: 0,
  w: 80,
  d: 52,
  h: 12,
  radius: 0,
  size: 0,
  ...p,
})
const top: Vec3 = [0, 0, 1]
const body = make('part', { x: 35, y: -64, radius: 4 })
const cut = make('drill', {
  op: 'cut',
  body: body.id,
  x: 54,
  y: -64,
  w: 10,
  d: 10,
  h: 16,
  z: -2,
  shape: 'circle',
})
test('A face with four corners and a bore goes to editable curves, a closed DXF and a 1:1 SVG', async () => {
  const p = await faceProfile([body, cut], [], { id: body.id, normal: top, point: [34, -63, 12] })
  assert.equal(p.loops.length, 2)
  assert.equal(p.loops[0].filter((c) => c.kind === 'arc').length, 4)
  assert.equal(p.loops[1][0].kind, 'circle')
  near(p.level, 12)
  const m = profileMetrics(p.loops)
  near(m.width, 80)
  near(m.height, 52)
  near(m.area, 80 * 52 - 16 * (4 - Math.PI) - 25 * Math.PI)
  near(m.area, p.area)
  const sketch = profileSketch(p)
  const file = readDrawing(JSON.parse(JSON.stringify({ ...sample(), features: [body, cut], paths: [sketch] })))
  assert.equal(file.paths![0].curves.length, 9)
  assert.equal(pathRegions(file, file.paths![0]).areas.length, 2)
  const d = await outlineDXF(p.loops, true).text()
  assert.ok(d.includes('CIRCLE') && d.includes('LWPOLYLINE'))
  const imported = importDXF(d)
  assert.equal(imported.length, 2)
  near(imported[0].x, 40)
  near(imported[0].y, 26)
  near(imported[1].x, 59)
  near(imported[1].w, 10)
  const svg = await outlineSVG(p.loops).text()
  assert.match(svg, /width="81mm" height="53mm"/)
  assert.equal((svg.match(/A[0-9]/g) || []).length, 6)
  assert.equal((svg.match(/Z/g) || []).length, 2)
})
test('A Boolean cut traced on a tilted support follows its actual surface, keeping the sketch on its plane', async () => {
  const part = { ...body, plane: '@32,61' as const }
  const drill = make('tool', { x: 54, y: -64, w: 10, d: 10, h: 16, z: -2, shape: 'circle', plane: part.plane })
  const p = await faceProfile([part, drill], [{ id: 'cut', a: 'part', b: 'tool', op: 'cut', hidden: false }], {
    id: 'part',
    normal: frameOf(part.plane).z,
    point: toWorld(part.plane, [34, -63, 12]),
  })
  const s = profileSketch(p)
  assert.equal(s.plane, part.plane)
  near(s.level, 12)
  near(profileMetrics(p.loops).width, 80)
  near(profileMetrics(p.loops).height, 52)
  assert.equal(importDXF(await outlineDXF(p.loops).text()).length, 2)
})
test('Tracing either side of a counterbore uses the correct opening and orientation', async () => {
  const f = make('p'),
    d = make('hole', {
      op: 'cut',
      body: 'p',
      w: 8,
      d: 8,
      shape: 'circle',
      through: true,
      z: 2,
      h: 10,
      drill: { style: 'bore', head: 15, depth: 3, side: 1, angle: 90 },
    })
  for (const side of [1, -1]) {
    const p = await faceProfile([f, d], [], {
      id: 'p',
      normal: [0, 0, side],
      point: [-15, 0, side === 1 ? 12 : 0],
    })
    assert.equal(p.loops[1][0].kind, 'circle')
    near(Math.abs(loopArea(p.loops[1])), Math.PI * (side === 1 ? 7.5 : 4) ** 2)
    near(frameOf(p.plane).z[2], side)
  }
})
test('Tracing an ellipse keeps the exact area, parametric sketch, DXF and SVG', async () => {
  const sketch = addEllipse(newSketch(), [0, 0], [25, 0], 11)
  const path = {
    id: 'path',
    name: 'Oval',
    plane: 'xy' as const,
    level: 0,
    hidden: false,
    curves: curves(sketch),
    sketch,
    guides: [],
  }
  const d: Drawing = { ...sample(), features: [], selected: '', paths: [path] }
  const region = pathRegions(d, path)
  region.picked.add(0)
  const { features } = extrudeRegions(d, region)
  assert.ok(features?.[0])
  const p = await faceProfile(features, [], { id: features[0].id, normal: top, point: [0, 0, features[0].h] })
  assert.equal(p.approximated, 0)
  near(profileMetrics(p.loops).area, Math.PI * 25 * 11, 1e-8)
  assert.equal(p.loops[0].length, 1)
  assert.equal(p.loops[0][0].kind, 'ellipse')
  const traced = profileSketch(p)
  assert.equal(Object.values(traced.sketch!.curves)[0].kind, 'ellipse')
  assert.match(await outlineDXF(p.loops).text(), /AcDbEllipse/)
  assert.match(await outlineSVG(p.loops).text(), /A25 11/)
  near(profileMetrics(p.loops).width, 50)
  near(profileMetrics(p.loops).height, 22)
})
test('A point in the center of a hole or on a missing part cannot trace its neighbor', async () => {
  await assert.rejects(
    faceProfile([body, cut], [], { id: body.id, normal: top, point: [54, -64, 12] }),
    /flat face/,
  )
  await assert.rejects(
    faceProfile([body, cut], [], { id: cut.id, normal: top, point: [34, -63, 12] }),
    /visible solid/,
  )
})

test('A trimmed ellipse on an inclined face stays analytic from both sides, including across zero', async () => {
  const plane = '@32,61' as const
  const c: Pt = [9, -11],
    tip: Pt = [29, 4]
  for (const [t, sweep] of [
    [300, 210],
    [32, 180],
    [100, 125],
  ]) {
    const other = 11
    const a = onEllipse(c, tip, other, t).p,
      b = onEllipse(c, tip, other, t + sweep).p
    const sketch = addLine(addEllipse(newSketch(), c, tip, other, { ends: [a, b], rules: false }), b, a, {
      rules: false,
    })
    const path = {
      id: 'arc',
      name: 'Lens',
      plane,
      level: 0,
      hidden: false,
      curves: curves(sketch),
      sketch,
      guides: [],
    }
    const d: Drawing = { ...sample(), features: [], selected: '', paths: [path] }
    const region = pathRegions(d, path)
    assert.equal(region.areas.length, 1)
    region.picked.add(0)
    const { features } = extrudeRegions(d, region)
    const theta = (sweep * Math.PI) / 180
    const exactArea = (25 * other * (theta - Math.sin(theta))) / 2
    const [x, y] = region.areas[0].inside
    for (const side of [1, -1]) {
      const normal = frameOf(plane).z.map((x) => x * side) as Vec3
      const p = await faceProfile(features!, [], {
        id: features![0].id,
        normal,
        point: toWorld(plane, [x, y, side === 1 ? features![0].h : 0]),
      })
      assert.equal(p.approximated, 0)
      assert.deepEqual(p.loops[0].map((e) => e.kind).sort(), ['ellipse', 'line'])
      const m = profileMetrics(p.loops)
      near(m.area, exactArea, 1e-5)
      const restored = profileSketch(p)
      const saved = readDrawing({ ...d, paths: [restored] }).paths![0]
      const oval = Object.values(saved.sketch!.curves).find((c) => c.kind === 'ellipse')
      assert.ok(oval?.from && oval?.to)
      const areas = pathRegions({ ...d, paths: [saved] }, saved)
      assert.equal(areas.areas.length, 1)
      areas.picked.add(0)
      const result = extrudeRegions({ ...d, paths: [saved] }, areas)
      assert.match(await (await exportSTEP(result.features!)).text(), /ELLIPSE/)
      const svg = await outlineSVG(p.loops).text()
      assert.match(svg, /A25 11 /)
      const dxf = await outlineDXF(p.loops, true).text()
      assert.match(dxf, /AcDbEllipse/)
      assert.match(dxf, /AcDbLine/)
      assert.doesNotMatch(dxf, /LWPOLYLINE/)
      const imports = importDXF(dxf)
      assert.equal(imports.length, 1)
      near(imports[0].x, m.width / 2, 0.03)
      near(imports[0].y, m.height / 2, 0.03)
    }
  }
})
test('Quarter, three-quarter and reversed ovals use the same lengths and exact rotated extrema', () => {
  const o: OvalTrim = { kind: 'ellipse', c: [1, -3], tip: [21, 12], other: 11, start: 0, sweep: 90 }
  const wide = { ...o, start: 90, sweep: 270 },
    full = { ...o, sweep: 360 }
  const m = profileMetrics([[full]])
  near(m.width, 2 * Math.hypot(20, (11 * 15) / 25))
  near(m.height, 2 * Math.hypot(15, (11 * 20) / 25))
  near(m.length, outlineLength(o) * 4)
  near(m.length, outlineLength(o) + outlineLength(turnEdge(wide)))
  near(m.area, Math.PI * 25 * 11)
  near(profileMetrics([[turnEdge(full)]]).area, m.area)
})
