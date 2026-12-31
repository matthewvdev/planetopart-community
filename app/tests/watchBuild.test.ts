import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readDrawing, expand } from '../src/model.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { watchSteps } from '../src/watchSteps.ts'
import {
  watchCheckpoint,
  watchDone,
  watchTargets,
  watchCopies,
  watchProfiles,
  watchPart,
} from '../src/watchModel.ts'
import { packedDrawing } from '../src/projectIO.ts'

before(() => initKernel())

test('the watch starts as an empty grid and requires two-point sketches including a real recessed dial', () => {
  const empty = watchCheckpoint('watch-outline')
  assert.equal(empty.features.length, 0)
  assert.deepEqual(watchTargets('watch-outline', empty, 'circle'), [
    [0, 0],
    [21, 0],
  ])
  assert.deepEqual(watchTargets('watch-outline', empty, 'rect'), [])
  const circle = watchCheckpoint('watch-raise')
  assert.equal(circle.features.length, 1)
  assert.equal(circle.features[0].h, 0)
  assert.equal(circle.features[0].w, 42)
  assert.ok(watchDone('watch-outline', circle))
  const pocket = watchCheckpoint('watch-insert')
  assert.deepEqual(watchTargets('watch-insert', pocket, 'circle'), [
    [0, 0],
    [17.8, 0],
  ])
  assert.equal(pocket.features[0].h, 6)
  assert.equal(pocket.features[1].body, pocket.features[0].id)
  assert.equal(pocket.features[1].op, 'cut')
  assert.equal(pocket.features[1].h, 2)
  const reference = readDrawing(
    JSON.parse(readFileSync(new URL('../examples/files/11-Watch.planetopart', import.meta.url), 'utf8')),
  )
  for (const { id } of watchSteps) assert.equal(watchDone(id, reference), false)
})

test('watch checkpoints validate learner geometry, survive project round-trip and never finish their own task', () => {
  assert.equal(watchSteps.length, 27)
  for (const [i, { id }] of watchSteps.entries()) {
    const doc = watchCheckpoint(id)
    const another = watchCheckpoint(id)
    assert.notEqual(doc.id, another.id)
    assert.equal(watchDone(id, doc), false, id)
    const reloaded = readDrawing(JSON.parse(JSON.stringify(packedDrawing(doc))))
    assert.equal(watchDone(id, reloaded), false, id)
    if (watchProfiles[id]) assert.equal(watchTargets(id, doc, watchProfiles[id]!.shape).length, 2)
    if (!i) continue
    const prior = watchSteps[i - 1].id
    assert.notEqual(reloaded.features[0].id, another.features[0].id)
    assert.ok(watchDone(prior, reloaded), prior)
    reloaded.features[0].w += 2
    assert.equal(watchDone(prior, reloaded), false, prior)
  }
})

test('actual CAD kernel resolves all finished watch bodies, owner cuts, hand pivots, patterns and mirrored straps', () => {
  const doc = watchCheckpoint('watch-hole-row')
  const seed = watchPart('watch-hole', doc)!
  assert.equal(seed.body, watchPart('watch-reflect-strap', doc)!.id)
  const copies = watchCopies('watch-hole-row', doc)
  assert.deepEqual(
    copies.map((f) => f.y),
    [-47, -54],
  )
  assert.ok(copies.every((f) => f.body === seed.body))
  doc.features.push(...copies)
  const complete = readDrawing(JSON.parse(JSON.stringify(packedDrawing(doc))))
  assert.equal(complete.features.length, 97)
  assert.equal(new Set(complete.features.map((f) => f.id)).size, 97)
  const solids = buildSolids(expand(complete.features), complete.combines)
  assert.equal(solids.length, complete.features.filter((f) => f.op === 'new').length)
  assert.ok(solids.every((s) => Number.isFinite(s.volume) && s.volume > 0))
  for (const { id } of watchSteps) assert.equal(watchDone(id, complete), true, id)
  complete.features.at(-1)!.body = complete.features[0].id
  assert.equal(watchDone('watch-hole-row', complete), false)
})
