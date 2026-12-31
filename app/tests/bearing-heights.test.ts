import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { sample, repairBearingDemo, readDrawing, expand, type Drawing } from '../src/model.ts'
import { resize } from '../src/faces.ts'
import { exportSTEP } from '../src/step.ts'
import { importSTEP, measureVolume, type Shape3D } from 'replicad'
await initKernel()
const raised = (d: Drawing, plate: number, collar: number) => ({
  ...d,
  features: resize(
    resize(d.features, { of: 'plate', key: 'top' }, plate),
    { of: 'boss', key: 'top' },
    collar,
  ),
})
const old = () => {
  const doc = structuredClone(sample())
  for (const f of doc.features) delete f.through
  return doc
}
// Intersect a vertical line at a point strictly inside each bore with all
// triangles. A cap covering any part of the bore would yield a surface hit.
function levels(d: Drawing, x: number, y: number) {
  const p = buildSolids(expand(d.features), d.combines)[0].positions
  const hits: number[] = []
  for (let i = 0; i < p.length; i += 9) {
    const dx = p[i + 3] - p[i],
      dy = p[i + 4] - p[i + 1],
      ex = p[i + 6] - p[i],
      ey = p[i + 7] - p[i + 1]
    const det = dx * ey - dy * ex
    if (Math.abs(det) < 1e-9) continue
    const u = ((x - p[i]) * ey - (y - p[i + 1]) * ex) / det,
      v = ((y - p[i + 1]) * dx - (x - p[i]) * dy) / det
    if (u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9)
      hits.push(p[i + 2] + (p[i + 5] - p[i + 2]) * u + (p[i + 8] - p[i + 2]) * v)
  }
  return hits.sort((a, b) => a - b)
}
function clear(d: Drawing) {
  const [plate, boss] = d.features
  const edge = plate.h + plate.z
  assert.equal(boss.z, edge)
  assert.deepEqual(levels(d, 0.31, 0.21), [])
  for (const x of [-44, 44])
    for (const y of [-26, 26]) {
      assert.deepEqual(levels(d, x + 0.31, y + 0.21), [])
      const seat = levels(d, x + 6, y + 0.31)
      assert.equal(seat.length, 2)
      assert.ok(Math.abs(seat[1] - (edge - 5)) < 0.001, 'Recess is still five mm deep')
    }
}
test('The earlier finite cuts cap the bore and then the mounting pattern. Existing demo copies repair on load.', () => {
  const a = raised(old(), 27, 18),
    b = raised(old(), 54, 18)
  assert.ok(levels(a, 0.31, 0.21).length)
  assert.deepEqual(levels(a, 44.31, 26.21), [])
  assert.ok(levels(b, 44.31, 26.21).length)
  for (const d of [a, b]) {
    const snapshot = structuredClone(d)
    const repaired = repairBearingDemo(d)
    clear(repaired)
    clear(readDrawing(JSON.parse(JSON.stringify(d))))
    assert.deepEqual(d, snapshot)
    assert.equal(repaired.id, d.id)
    assert.equal(repairBearingDemo(repaired), repaired)
  }
  const incoming = old()
  incoming.features[2].h = 49
  clear(repairBearingDemo(raised(incoming, 67, 30)))
})
test('Through holes stay open for plate and collar edits above and below both former limits', () => {
  let d = sample()
  for (const [plate, collar] of [
    [15, 18],
    [15, 23],
    [15, 24],
    [20, 18],
    [21, 18],
    [38, 18],
    [43, 18],
    [44, 18],
    [70, 73],
    [150, 150],
    [400, 15],
    [15, 18],
  ]) {
    d = raised(d, plate, collar)
    clear(d)
    clear(readDrawing(d))
  }
})
test('An old bottom pull keeps the top and screw seats where they were and restores all five openings', () => {
  const d = old()
  const under = { ...d, features: resize(d.features, { of: 'plate', key: 'bottom' }, 70) }
  assert.equal(under.features[0].z, -55)
  assert.deepEqual(levels(under, 44.31, 26.21), [-55, -2])
  const repaired = readDrawing(JSON.parse(JSON.stringify(under)))
  clear(repaired)
  assert.equal(repaired.features[0].z, -55)
  assert.equal(repaired.features[1].z, 15)
  assert.equal(repaired.features[4].z, 10)
  assert.equal(under.features[2].through, undefined)
  assert.equal(repairBearingDemo(repaired), repaired)
  const different = structuredClone(under)
  different.features[3].h = 37
  assert.equal(repairBearingDemo(different), different)
  const blind = structuredClone(under)
  blind.features[2].through = false
  assert.equal(repairBearingDemo(blind), blind)
})
test('Pulling the underside from 324 to 433 mm leaves the entire top untouched', () => {
  const d = raised(sample(), 324, 92)
  const under = { ...d, features: resize(d.features, { of: 'plate', key: 'bottom' }, 433) }
  assert.equal(under.features[0].z, -109)
  assert.deepEqual(under.features.slice(1), d.features.slice(1))
  clear(under)
  clear(readDrawing(JSON.parse(JSON.stringify(under))))
})
test('A deliberate blind cut, a custom depth, or different project is never converted to Through all', () => {
  const d = old()
  d.features[2].through = false
  d.features[3].h = 16
  assert.equal(repairBearingDemo(d), d)
  const other = { ...old(), name: 'Blind holes' }
  assert.equal(repairBearingDemo(other), other)
  const fork = old()
  fork.features[3].through = false
  const out = repairBearingDemo(fork)
  assert.equal(out.features[2].through, true)
  assert.equal(out.features[3].through, false)
  assert.equal(out.features[4].through, undefined)
})
test('STEP preserves the five open passages and the same 5 mm seats after resizing', async () => {
  async function size(d: Drawing) {
    const part = (await importSTEP(await exportSTEP(d.features))) as Shape3D
    try {
      return measureVolume(part)
    } finally {
      part.delete()
    }
  }
  const d = sample(),
    first = await size(d)
  const plateArea = 116 * 80 - (4 - Math.PI) * 12 * 12 - Math.PI * (15.5 ** 2 + 4 * 4.5 ** 2)
  const collarArea = Math.PI * (28 ** 2 - 15.5 ** 2)
  const larger = raised(d, 64, 54)
  const final = await size(larger)
  assert.ok(Math.abs(final - (first + 49 * plateArea + 36 * collarArea)) < 0.01)
})
