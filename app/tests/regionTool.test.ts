import test from 'node:test'
import assert from 'node:assert/strict'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { regionDraft, extrudeRegions } from '../src/regionTool.ts'
import { regionAt } from '../src/regions.ts'
import { type Feature, base, readDrawing, expand, modify } from '../src/model.ts'
await initKernel()
const sketch = (id: string, x = 0, y = 0, p: Partial<Feature> = {}): Feature => ({
  ...base,
  id,
  body: id,
  x,
  y,
  w: 30,
  d: 20,
  h: 0,
  radius: 0,
  size: 0,
  ...p,
})
const doc = (...features: Feature[]) => readDrawing({ name: 'Sketch', features, selected: features[0].id })
function select(r: ReturnType<typeof regionDraft>, ...pts: [number, number][]) {
  for (const p of pts) {
    const area = regionAt(r.areas, p)
    assert.ok(area)
    r.picked.add(r.areas.indexOf(area))
  }
}
test('overlap selection produces exact separate, combined and common volumes', () => {
  const drawing = doc(sketch('a'), sketch('b', 20), sketch('c', 80))
  for (const [points, expected, count] of [
    [[[-5, 0]], 4000, 1],
    [[[10, 0]], 2000, 1],
    [
      [
        [-5, 0],
        [10, 0],
        [27, 0],
      ],
      10000,
      1,
    ],
    [
      [
        [-5, 0],
        [27, 0],
      ],
      8000,
      2,
    ],
  ] as [[number, number][], number, number][]) {
    const r = regionDraft(drawing)
    assert.equal(r.areas.length, 4)
    select(r, ...points)
    const result = readDrawing({ ...drawing, ...extrudeRegions(drawing, r) })
    const meshes = buildSolids(expand(result.features))
    assert.equal(meshes.length, count)
    assert.equal(Math.round(meshes.reduce((s, m) => s + m.volume, 0)), expected)
    assert.deepEqual(
      result.features.slice(0, 3).map((f) => f.hidden),
      [true, true, false],
    )
    assert.equal(drawing.features.filter((f) => f.hidden).length, 0)
  }
})
test('side plane with nested round holes and a separate island follows height changes', () => {
  const disc = (id: string, w: number) => sketch(id, 0, 0, { shape: 'circle', w, d: w, plane: 'yz', z: 12 })
  const drawing = doc(disc('large', 50), disc('middle', 30), disc('small', 10), sketch('floor'))
  const r = regionDraft(drawing)
  assert.equal(r.areas.length, 3)
  select(r, [20, 0], [0, 0])
  r.height = 8
  const result = readDrawing({ ...drawing, ...extrudeRegions(drawing, r) })
  assert.equal(result.features[3].hidden, false)
  const [root, cutter, island] = result.features.slice(4)
  assert.equal(cutter.through, true)
  assert.equal(root.plane, 'yz')
  assert.equal(cutter.body, root.id)
  assert.equal(island.op, 'new')
  assert.equal(island.w, 10)
  const meshes = buildSolids(expand(modify(result.features, root.id, { h: 40 })))
  assert.equal(meshes.length, 2)
  assert.ok(Math.abs(meshes.find((m) => m.id === root.id)!.volume - Math.PI * 400 * 40) < 100)
})
test('supported disjoint profiles cut exact pockets and follow the supporting face', () => {
  const root = sketch('root', 0, 0, { h: 15, w: 90, d: 60 })
  const tool = (id: string, x: number) => sketch(id, x, 0, { op: 'join', support: 'root', body: 'root', z: 15 })
  const drawing = doc(root, tool('a', -20), tool('b', 20))
  const r = regionDraft(drawing)
  assert.equal(r.op, 'join')
  r.op = 'cut'
  r.height = 3
  select(r, [20, 0], [-20, 0])
  const result = readDrawing({ ...drawing, ...extrudeRegions(drawing, r) })
  const moved = modify(result.features, 'root', { h: 20 })
  assert.equal(moved.at(-1)!.z, 17)
  assert.equal(Math.round(buildSolids(expand(moved))[0].volume), 90 * 60 * 20 - 2 * 30 * 20 * 3)
})
test('blocked operations never alter the sketches', () => {
  const drawing = doc(sketch('a'))
  const r = regionDraft(drawing)
  assert.throws(() => extrudeRegions(drawing, r), /Tap/)
  select(r, [2, 2])
  assert.throws(
    () => extrudeRegions({ ...drawing, features: modify(drawing.features, 'a', { h: 1 }) }, r),
    /changed/,
  )
  assert.equal(drawing.features[0].hidden, false)
})
test('all regions where a circle overlaps a rectangle survive project export and reimport', () => {
  const drawing = doc(sketch('plate'), sketch('disc', 15, 0, { w: 12, d: 12, shape: 'circle' }))
  const r = regionDraft(drawing)
  assert.equal(r.areas.length, 3)
  for (let i = 0; i < r.areas.length; i++) {
    r.picked = new Set([i])
    const result = readDrawing(JSON.parse(JSON.stringify({ ...drawing, ...extrudeRegions(drawing, r) })))
    const selected = result.features.at(-1)!
    assert.ok(selected.curveLoop?.some((c) => c.kind === 'arc'))
    assert.equal(modify([selected], selected.id, { w: selected.w + 1 })[0].curveLoop, undefined)
    assert.ok(buildSolids(expand(result.features))[0].volume > 0)
  }
})
