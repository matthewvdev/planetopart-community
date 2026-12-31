import test from 'node:test'
import assert from 'node:assert/strict'
import { type Feature, type Drawing, sample, modify, expand, readDrawing } from '../src/model.ts'
import { type WireSketch } from '../src/pathTypes.ts'
import { chain, pathRegions, startSweep, sweepFeature, sweepScene } from '../src/paths.ts'
import { independentEdits, rebuildPaths } from '../src/pathLinks.ts'
import { PathUI } from '../src/pathUI.ts'
import { line, arc, circle, rectangle, reverse, lengthOf, type Curve } from '../src/sketchTools.ts'
import * as K from '../src/sketch.ts'
import { extrudeRegions } from '../src/regionTool.ts'
import { buildSolids, initKernel } from '../src/kernel.ts'
import { exportSTEP, importSTEP } from '../src/step.ts'
import { exportDXF, importDXF } from '../src/dxf.ts'
import { importSTEP as readShape, measureVolume } from 'replicad'
import { boundingBox } from '../src/measurements.ts'

await initKernel()
const close = (actual: number, expected: number, err = 1e-6) =>
  assert.ok(Math.abs(actual / expected - 1) < err, actual + ' expected ' + expected)
const exact = async (features: Feature[]) => {
  const blob = await exportSTEP(features)
  const solid = await readShape(blob)
  try {
    return measureVolume(solid)
  } finally {
    solid.delete()
  }
}
function wire(list: Curve[]): WireSketch {
  const sketch = K.add(K.newSketch(), list)
  return {
    id: 'wire1',
    hidden: false,
    name: 'Route',
    plane: 'xy',
    level: 0,
    curves: K.curves(sketch),
    sketch,
    guides: [],
  }
}
const doc = (s: WireSketch): Drawing => ({ ...sample(), features: [], selected: '', paths: [s] })
const route = [line([-20, 0], [20, 0]), arc([20, 25], 25, -90, 90), line([45, 25], [45, 50])]

test('open paths and circular arcs cross DXF, preserve length, reject branching, crossing and disconnected sweeps', async () => {
  const s = wire([...route, line([0, 0], [0, 45])])
  s.guides = [s.curves[3].id!]
  assert.equal(startSweep(s).spec.path.length, 3)
  const mixed = chain([reverse(route[1]), route[2], reverse(route[0])])
  assert.deepEqual(
    mixed.map((c) => c.kind),
    ['line', 'arc', 'line'],
  )
  const list: WireSketch[] = []
  const dxf = await exportDXF([], [s])
  assert.equal(importDXF(await dxf.text(), list).length, 0)
  assert.equal(list[0].curves.length, 3)
  const bend = list[0].curves.find((c) => c.kind === 'arc')!
  close(lengthOf(bend), (25 * Math.PI) / 2)
  assert.throws(() => chain([...route, line([20, 0], [20, 55])]))
  assert.throws(() => chain([...route, line([77, 85], [22, 33])]))
  assert.throws(() => chain([...route, line([45, 50], [0, -15])]))
  const broken = [{ ...s, curves: s.curves.map((c) => ({ ...c, id: 'X' })) }]
  assert.throws(() => readDrawing({ ...doc(s), paths: broken }))
  assert.throws(() => readDrawing({ ...doc(s), paths: [{ ...s, sketch: { ...s.sketch, version: 2 } }] }))
})
test('hollow round sweep on all planes uses analytic path length for exact STEP volume and preserves placement', async () => {
  for (const plane of ['xy', 'xz', 'yz'] as const) {
    const s = { ...wire(route), plane, level: 20 }
    const draft = startSweep(s)
    Object.assign(draft.spec, { width: 10, depth: 10, wall: 2 })
    const part = await sweepFeature(draft)
    const expected = (65 + (25 * Math.PI) / 2) * Math.PI * 16
    const features = sweepScene(doc(s), draft, part)
    const saved = readDrawing(JSON.parse(JSON.stringify({ ...doc(s), features })))
    const meshes = buildSolids(saved.features)
    close(meshes[0].volume, expected, 0.002)
    close(await exact(saved.features), expected)
    const a = boundingBox(meshes[0].positions)
    close(a.center[plane === 'xy' ? 2 : plane === 'xz' ? 1 : 0], plane === 'xz' ? -20 : 20, 0.0002)
    const exported = await importSTEP(await exportSTEP(saved.features))
    const b = boundingBox(exported.positions)
    assert.ok(a.center.every((v, i) => Math.abs(v - b.center[i]) < 0.03))
  }
})
test('mitered rectangular rail can move, rotate, reopen and change size without losing the route or its identifier', async () => {
  const draft = startSweep(wire(rectangle([-40, -20], [40, 20])))
  Object.assign(draft.spec, { profile: 'rectangle', width: 4, depth: 8, wall: 1 })
  const f = await sweepFeature(draft)
  close(await exact([f]), 240 * (32 - 12))
  const moved = modify([f], f.id, { x: 12, y: 4, z: 10, rotation: 90 })[0]
  const next = startSweep(moved)
  next.spec = { ...next.spec, width: 6, depth: 10 }
  const rail = await sweepFeature(next)
  assert.equal(rail.id, moved.id)
  assert.deepEqual(boundingBox(buildSolids([rail])[0].positions).center, [12, 4, 14])
  close(await exact([rail]), 240 * (60 - 32))
  await assert.rejects(sweepFeature({ ...next, spec: { ...next.spec, wall: 3 } }))
  await assert.rejects(sweepFeature({ ...next, spec: { ...next.spec, path: [arc([0, 0], 2, 0, 90)] } }))
})
test('curved areas retain exact arcs in STEP including a hole, and linked path edits preserve feature and opening IDs', async () => {
  let s = wire([line([-25, 0], [25, 0]), arc([0, 0], 25, 0, 180), circle([0, 10], 3)])
  let drawing = doc(s)
  const draft = pathRegions(drawing, s)
  draft.picked.add(0)
  const plan = extrudeRegions(drawing, draft)
  drawing = readDrawing({ ...drawing, ...plan })
  const root = drawing.features[0],
    hole = drawing.features[1]
  assert.equal(root.curveLoop?.length, 2)
  assert.equal(root.pathLink?.path, s.id)
  assert.equal(root.pathLink?.holes[0], hole.id)
  close(await exact(drawing.features), 10 * Math.PI * (25 ** 2 / 2 - 9))
  close(buildSolids(expand(drawing.features))[0].volume, 10 * Math.PI * (25 ** 2 / 2 - 9), 0.002)
  const id = s.curves.find((c) => c.kind === 'circle')!.id!
  const change = K.setSize(s.sketch!, id, 10)
  assert.ok(change.ok)
  s = { ...s, sketch: change.sketch, curves: K.curves(change.sketch) }
  const edited = rebuildPaths(drawing, s, pathRegions(drawing, s).areas)
  assert.equal(edited[0].pathLink?.stale, false)
  assert.equal(edited[1].id, hole.id)
  close(await exact(edited), 10 * Math.PI * (25 ** 2 / 2 - 25))
  const interrupted = rebuildPaths(drawing, s, [])
  assert.equal(interrupted[0].pathLink?.stale, true)
  assert.equal(interrupted[0].points, root.points)
  const manual = independentEdits(edited, modify(edited, root.id, { w: 65 }))
  assert.equal(manual[0].pathLink, undefined)
  assert.equal(manual[0].curveLoop, undefined)
})
test('drawing controller joins lines, extends them, maintains automatic constraints and detects construction geometry', () => {
  const ui = new PathUI(wire([]), { refresh() {}, warn: (msg) => assert.fail(msg), save() {} })
  ui.hit([0, 0], 1)
  ui.hit([10, 0], 1)
  ui.stop()
  ui.hit([20, -10], 1)
  ui.hit([20, 10], 1)
  ui.stop()
  ui.choose('extend')
  ui.hit([9, 0], 1)
  assert.equal(lengthOf(ui.item.curves[0]), 20)
  ui.choose('select')
  ui.hit([5, 0], 1)
  ui.size(25)
  assert.ok(ui.data.constraints.some((c) => c.type === 'length' && c.value === 25))
  ui.construction()
  assert.equal(ui.item.guides.length, 1)
  assert.equal(startSweep(ui.item).spec.path.length, 1)
  const copy = readDrawing(JSON.parse(JSON.stringify(doc(ui.item))))
  assert.equal(copy.paths?.[0].guides[0], ui.item.curves[0].id)
})
test('semicircular and concave arc profiles retain exact DXF bulges and re-export to STEP after rotation', async () => {
  for (const sweep of [180, -180]) {
    const outline = wire(
      sweep > 0
        ? [line([-15, 0], [15, 0]), arc([0, 0], 15, 0, 180)]
        : [
            line([-15, 0], [15, 0]),
            line([15, 0], [15, 30]),
            arc([0, 30], 15, 0, -180),
            line([-15, 30], [-15, 0]),
          ],
    )
    const drawing = doc(outline)
    const r = pathRegions(drawing, outline)
    r.picked.add(0)
    const f = extrudeRegions(drawing, r).features[0]
    const moved = modify([f], f.id, { rotation: 37, x: 25, y: 12 })
    const text = await exportDXF(moved).text()
    assert.ok(text.includes('\r\n42\r\n' + (sweep > 0 ? 1 : -1) + '\r\n'))
    const saved = readDrawing({ ...doc(outline), features: importDXF(text) })
    const profile = saved.features[0]
    assert.equal(profile.curveLoop?.filter((c) => c.kind === 'arc').length, 1)
    close(await exact([{ ...profile, h: 10 }]), 10 * (sweep > 0 ? 112.5 * Math.PI : 900 - 112.5 * Math.PI))
  }
})
