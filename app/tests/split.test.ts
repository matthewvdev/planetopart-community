import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { measureVolume, importSTEP } from 'replicad'
import { sample, base, expand, readDrawing, type Drawing, type Feature } from '../src/model.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { exportSTEP } from '../src/step.ts'
import { boundingBox } from '../src/measurements.ts'
import { sectionView, splitView, inspectView, planeSign } from '../src/section.ts'
import { splitBody } from '../src/split.ts'
import { place } from '../src/edgeFinish.ts'
await initKernel()
const a: Feature = { ...base, x: 16, y: -14, z: 4, w: 48, d: 36, h: 24, radius: 0, size: 0 }
const doc: Drawing = { ...sample(), features: [a] }
const solids = (d: Drawing) => buildSolids(expand(d.features), d.combines)
async function exact(d: Drawing) {
  const shape = await importSTEP(await exportSTEP(d.features, d.combines))
  try {
    return measureVolume(shape)
  } finally {
    shape.delete()
  }
}
const reloaded = (d: Drawing, p: Partial<Drawing>) => readDrawing(JSON.parse(JSON.stringify({ ...d, ...p })))
const close = (a: number, b: number, err = 0.0001) => assert.ok(Math.abs(a - b) < err, a + ' vs ' + b)
test('all split planes, retained side, physical gap and exact STEP restoration', async () => {
  const axes = [0, 1, 2] as const
  for (const axis of axes)
    for (const flip of [false, true]) {
      const start = sectionView(solids(doc), axis)
      const view = splitView({ ...start, offset: start.offset + 4, flip }, a.id)
      const { bounds } = start
      const sign = planeSign(view)
      const side = bounds.size[axis] / 2 - sign * 4
      const keep = side * bounds.size[(axis + 1) % 3] * bounds.size[(axis + 2) % 3]
      view.split!.gap = 10
      const both = reloaded(doc, await splitBody(doc, view))
      const parts = solids(both)
      assert.equal(parts.length, 2)
      assert.equal(both.features[0].hidden, true)
      assert.equal(doc.features[0].hidden, false)
      close(parts[0].volume, keep)
      close(await exact(both), 48 * 36 * 24)
      close(boundingBox(parts[0].positions)[sign === 1 ? 'min' : 'max'][axis], view.offset + 5 * sign)
      close(boundingBox(parts[1].positions)[sign === 1 ? 'max' : 'min'][axis], view.offset - 5 * sign)
      view.split!.both = false
      const single = reloaded(doc, await splitBody(doc, view))
      close(await exact(single), keep)
      assert.equal(solids(single).length, 1)
      close(boundingBox(solids(single)[0].positions)[sign === 1 ? 'min' : 'max'][axis], view.offset)
      assert.deepEqual(inspectView(view).bounds, start.bounds)
    }
})
test('split an assembled bracket with dependent holes. Unrelated stock remains untouched', async () => {
  const d = readDrawing(JSON.parse(readFileSync('examples/files/02-Angle-bracket.planetopart', 'utf8')))
  d.features.push({ ...a, x: 200 })
  const full = solids(d)
  const view = splitView(sectionView(full, 0), 'foot', true)
  assert.equal(view.offset, 0)
  const pieces = reloaded(d, await splitBody(d, view))
  const now = solids(pieces)
  assert.equal(now.length, 3)
  assert.ok(pieces.features.find((f) => f.id === a.id && !f.hidden))
  assert.equal(pieces.features.filter((f) => f.op === 'new' && f.hidden).length, 4)
  assert.ok(pieces.features.slice(-2).every((f) => f.sourceSTEP))
  close(await exact(pieces), await exact(d), 0.02)
})
test('a real closed STL remains a mesh after splitting', async () => {
  const raw = place(solids(doc)[0].positions, a.color)
  const d = { ...doc, features: [raw] }
  const view = splitView(sectionView(solids(d), 0), raw.id)
  const data = reloaded(d, await splitBody(d, view))
  assert.ok(!data.features.some((f) => f.sourceSTEP))
  const halves = solids(data)
  assert.equal(halves.length, 2)
  close(
    halves.reduce((n, m) => n + m.volume, 0),
    48 * 36 * 24,
  )
  await assert.rejects(() => exact(data), /mesh/)
})
test('miss, coincident outside face, invalid gap and item budget reject without changing source', async () => {
  const view = splitView(sectionView(solids(doc), 0), a.id)
  for (const offset of [view.bounds.min[0], view.bounds.max[0], 800, NaN])
    await assert.rejects(() => splitBody(doc, { ...view, offset }))
  await assert.rejects(() => splitBody({ ...doc, features: Array(499).fill(a) }, view), /500/)
  await assert.rejects(() => splitBody(doc, { ...view, split: { ...view.split!, gap: -5 } }), /distance/)
  assert.deepEqual(doc.features, [a])
})
test('fractional split with zero separation keeps mating faces coincident through project reloads', async () => {
  const view = splitView({ ...sectionView(solids(doc), 0), offset: 12.731 }, a.id)
  const change = await splitBody(doc, view)
  const d = reloaded(doc, change)
  const [left, right] = solids(d)
    .map((m) => boundingBox(m.positions))
    .sort((a, b) => a.center[0] - b.center[0])
  close(left.max[0], view.offset, 0.00001)
  close(right.min[0], left.max[0], 0.00001)
  close(await exact(d), 48 * 36 * 24)
})
