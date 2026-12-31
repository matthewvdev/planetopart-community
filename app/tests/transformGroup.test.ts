import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformBodies, resultGroup, resultRoot } from '../src/transform.ts'
import { sample, expand, readDrawing, type Drawing, type Feature } from '../src/model.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { exportSTEP } from '../src/step.ts'
import { measureVolume, importSTEP } from 'replicad'
import { boundingBox } from '../src/measurements.ts'
import { attachedChanges } from '../src/attachments.ts'
import { newSketch, add, curves, setSize } from '../src/sketch.ts'
import { rectangle, circle } from '../src/sketchTools.ts'
import { pathRegions } from '../src/paths.ts'
import { extrudeRegions } from '../src/regionTool.ts'
import { rebuildPaths } from '../src/pathLinks.ts'
await initKernel()
const load = (name: string) =>
  readDrawing(JSON.parse(readFileSync('examples/files/' + name + '.planetopart', 'utf8')))
const save = (doc: Drawing, change: Partial<Drawing>) =>
  readDrawing(JSON.parse(JSON.stringify({ ...doc, ...attachedChanges(doc, change) })))
const meshes = (d: Drawing) => buildSolids(expand(d.features), d.combines)
const volume = async (d: Drawing) => {
  const shape = await importSTEP(await exportSTEP(d.features, d.combines))
  try {
    return measureVolume(shape)
  } finally {
    shape.delete()
  }
}
const close = (a: number, b: number, tol = 0.001) => assert.ok(Math.abs(a - b) < tol, a + ' vs ' + b)
test('moving an entire combined bracket carries all planes, copies keep editable history and matching STEP volume', async () => {
  const d = load('02-Angle-bracket')
  assert.equal(resultRoot(d, d.features.at(-1)), d.features[0])
  const target = d.features[0]
  const added = save(d, transformBodies(d, [target], { by: [150, -45, 11], copy: true }))
  assert.equal(added.combines!.length, d.combines!.length * 2)
  const [a, b] = meshes(added)
  const [x, y, z] = boundingBox(a.positions).center
  const ctr = boundingBox(b.positions).center
  close(ctr[0], x + 150)
  close(ctr[1], y - 45)
  close(ctr[2], z + 11)
  close(a.volume, b.volume, 0.1)
  close(await volume(added), 2 * (await volume(d)))
  const moving = added.features.find((f) => f.id === added.selected)!
  const shifted = save(added, transformBodies(added, [moving, target], { by: [20, 30, 40] }))
  const after = meshes(shifted)
  for (const i of [0, 1]) {
    const start = boundingBox([a, b][i].positions).center
    const center = boundingBox(after[i].positions).center
    for (const j of [0, 1, 2]) close(start[j] + [20, 30, 40][j], center[j])
  }
  // Turned as one piece, features on every plane included.
  const turned = save(d, transformBodies(d, [target], { by: [0, 0, 0], angle: 30 }))
  close(await volume(turned), await volume(d))
})
test('an in-plane turn rotates every cutter around the reference center', async () => {
  const initial = load('01-Overlap')
  const d = save(initial, { features: initial.features.map((f) => (f.id === 'slot' ? { ...f, x: 10 } : f)) })
  const r = save(d, transformBodies(d, [d.features[0]], { angle: 90, by: [-2, 4, 8] }))
  const slot = r.features.find((f) => f.id === 'slot')!
  assert.deepEqual([slot.x, slot.y, slot.z, slot.rotation], [-2, 14, 4, 120])
  close(await volume(r), await volume(d))
})
function linked() {
  const sketch = add(newSketch(), [...rectangle([-40, -35], [40, 35]), circle([0, 0], 7)], { rules: false })
  const item = {
    id: 'drawing',
    name: 'Path',
    hidden: true,
    guides: [],
    plane: 'xy' as const,
    level: 0,
    curves: curves(sketch),
    sketch,
  }
  const d: Drawing = { ...sample(), features: [], paths: [item] }
  const r = pathRegions(d, item)
  r.picked.add(r.areas.findIndex((a) => a.holes.length))
  return save(d, extrudeRegions(d, r))
}
test('body copies transport their own path and a later dimension edit only changes the copy', () => {
  const d = linked()
  const root = d.features[0]
  const moved = save(d, transformBodies(d, [root], { by: [110, 5, 2], copy: true }))
  assert.equal(moved.paths!.length, 2)
  const next = moved.features[2]
  const s = moved.paths![1]
  assert.equal(next.pathLink?.path, s.id)
  assert.equal(next.pathLink?.holes[0], moved.features[3].id)
  assert.equal(s.level, 2)
  assert.equal(s.sketch!.points.p1[0], 70)
  assert.equal(next.x, 110)
  const size = setSize(s.sketch!, s.curves.find((c) => c.kind === 'circle')!.id!, 20)
  assert.ok(size.ok)
  const updated = { ...s, sketch: size.sketch, curves: curves(size.sketch) }
  const fs = rebuildPaths(moved, updated, pathRegions(moved, updated).areas)
  assert.equal(fs[1].w, 14)
  assert.equal(fs[3].w, 20)
  assert.equal(fs[3].x, 110)
  assert.ok(!fs[2].pathLink?.stale)
})
test('moving one of two bodies driven by a shared sketch preserves both links', () => {
  const d = linked()
  const doubled = save(d, transformBodies(d, [d.features[0]], { by: [0, 0, 0], copy: true }))
  const shared = save(doubled, {
    paths: d.paths,
    features: doubled.features.map((f) =>
      f.pathLink ? { ...f, pathLink: { ...f.pathLink, path: d.paths![0].id } } : f,
    ),
  })
  const moved = save(shared, transformBodies(shared, [shared.features[0]], { by: [30, 7, 13] }))
  assert.equal(moved.paths!.length, 2)
  assert.equal(moved.features[0].pathLink?.path, moved.paths![1].id)
  assert.equal(moved.features[2].pathLink?.path, moved.paths![0].id)
  assert.equal(moved.paths![0].level, 0)
  assert.equal(moved.paths![1].level, 13)
})
