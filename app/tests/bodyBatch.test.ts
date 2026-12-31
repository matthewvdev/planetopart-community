import { test } from 'node:test'
import assert from 'node:assert/strict'
import { base, sample, readDrawing, expand, type Feature, type Drawing } from '../src/model.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { combineBatch, selectIds, firstTarget } from '../src/bodyBatch.ts'
import { exportGroup } from '../src/print.ts'
import { exportSTEP } from '../src/step.ts'
import { importSTEP, measureVolume } from 'replicad'
await initKernel()
const box = (id: string, x: number, w: number): Feature => ({
  ...base,
  id,
  name: id,
  body: id,
  size: 0,
  radius: 0,
  w,
  h: 20,
  d: 50,
  x,
})
const scene: Drawing = {
  ...sample(),
  selected: 'a',
  features: [box('a', 0, 80), box('b', -25, 40), box('c', 25, 40), box('d', 105, 10)],
}
const close = (n: number, want: number) => assert.ok(Math.abs(n - want) < 0.001, n + ' vs ' + want)
test('selection is ordered and switching targets preserves every tool', () => {
  assert.deepEqual(selectIds(['a', 'c'], 'b'), ['a', 'c', 'b'])
  assert.deepEqual(selectIds(['a', 'c'], 'a'), ['c'])
  assert.deepEqual(firstTarget(['a', 'c', 'b'], 'b'), ['b', 'a', 'c'])
})
test('one group creates two ordered editable operations and omits unselected parts on grouped export', async () => {
  const snapshot = structuredClone(scene)
  for (const op of ['cut', 'join'] as const) {
    const { preview, volume } = combineBatch(scene, ['a', 'b', 'c'], op)
    const result = readDrawing({ ...scene, ...preview })
    const remaining = buildSolids(expand(result.features), result.combines)
    assert.deepEqual(remaining.map((m) => m.id).sort(), ['a', 'd'])
    close(volume, op === 'cut' ? 10000 : 90000)
    const data = exportGroup(result, ['a', 'd'])
    const full = await importSTEP(await exportSTEP(data.features, data.combines))
    try {
      close(measureVolume(full), volume + 10000)
    } finally {
      full.delete()
    }
    assert.equal(result.combines?.length, 2)
  }
  const subset = exportGroup(scene, ['a', 'b'])
  assert.deepEqual(
    subset.features.map((f) => f.id),
    ['a', 'b'],
  )
  assert.deepEqual(scene, snapshot)
})
test('group cuts reject repeated bodies, invisible tools, disjoint cutters and empty results atomically', () => {
  const snapshot = structuredClone(scene)
  assert.throws(() => combineBatch(scene, ['a', 'a'], 'join'))
  assert.throws(() => combineBatch(scene, ['a', 'b', 'z'], 'join'))
  assert.throws(() => combineBatch(scene, ['a', 'b', 'd'], 'cut'), /does not cut/)
  assert.throws(() => combineBatch(scene, ['a', 'b', 'c'], 'intersect'), /Empty result/)
  assert.deepEqual(scene, snapshot)
})
test('Boolean results can become a later group target without losing post-combine features', () => {
  const { preview } = combineBatch(scene, ['a', 'b'], 'join')
  const child = {
    ...box('extra', -10, 8),
    body: 'a',
    h: 4,
    z: 20,
    op: 'join' as const,
    after: preview.combines[0].id,
  }
  const model = readDrawing({ ...scene, ...preview, features: [...preview.features, child] })
  const { preview: subtracted, volume } = combineBatch(model, ['a', 'c'], 'cut')
  close(volume, 50 * 50 * 20 + 8 * 50 * 4)
  assert.equal(subtracted.features.at(-1)?.after, preview.combines[0].id)
  assert.equal(subtracted.combines.length, 2)
  assert.throws(() => combineBatch(model, ['a', 'b'], 'join'), /visible/)
})
