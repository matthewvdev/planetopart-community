import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkAssembly } from '../src/sculpt/assembly.ts'
import { reviewRecipe } from '../src/agent/review.ts'
import { starters } from '../src/agent/templates.ts'
import { initKernel } from '../src/kernel.ts'
import { boundingBox } from '../src/measurements.ts'
await initKernel()
const { doc } = await reviewRecipe(starters.find((s) => s.id === 'pebble')!.model)
const edited = doc.features[0]
test('The unaltered speaker shows both cuts, its neighboring parts and no interference', () => {
  const original = JSON.stringify(doc)
  const r = checkAssembly(doc, edited, new Set())
  assert.deepEqual(
    r.cuts.map((c) => c.id),
    ['speakerSeat', 'knobSeat'],
  )
  assert.ok(r.cuts.every((c) => c.visible))
  assert.deepEqual(
    r.pairs.map((p) => p.kind),
    ['none', 'none'],
  )
  assert.equal(r.delta, 0)
  assert.equal(JSON.stringify(doc), original)
})
test('A control inside the grip has a visible overlap region. Excluded parts stay excluded.', () => {
  const moved = {
    ...doc,
    features: doc.features.map((f) => (f.id === 'control' ? { ...f, x: 0, y: 0, z: 14 } : f)),
  }
  const result = checkAssembly(moved, edited, new Set())
  const pair = result.pairs.find((p) => p.id === 'control')!
  assert.equal(pair.kind, 'overlap')
  assert.ok(pair.volume! > 1)
  assert.ok(pair.highlight!.length > 0)
  assert.equal(pair.highlight!.length % 9, 0)
  const a = boundingBox(pair.highlight!)
  assert.ok(a.min[2] >= 13.99)
  assert.ok(result.pairs[0] === pair)
  const skip = checkAssembly(moved, edited, new Set(['control']))
  assert.equal(skip.pairs.length, 1)
  assert.equal(skip.after.meshes.length, 2)
  assert.equal(skip.before.meshes.length, 2)
  assert.equal(skip.pairs[0].kind, 'none')
})
test('A cut that misses the body is listed and an invisible target refuses a misleading comparison', () => {
  const changed = { ...doc, features: doc.features.map((f) => (f.id === 'knobSeat' ? { ...f, x: 430 } : f)) }
  const result = checkAssembly(changed, edited, new Set())
  assert.equal(result.cuts.find((c) => c.id === 'knobSeat')?.visible, false)
  assert.throws(() => checkAssembly(doc, edited, new Set(['shell'])), /visible body/)
  assert.throws(() => checkAssembly(doc, doc.features.at(-1)!, new Set()), /Reopen/)
})
