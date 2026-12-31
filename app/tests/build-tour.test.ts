import test from 'node:test'
import assert from 'node:assert/strict'
import { explainStep, featureStage } from '../src/agent/buildSteps.ts'
import { reviewRecipe } from '../src/agent/review.ts'
import { starters } from '../src/agent/templates.ts'
import { initKernel } from '../src/kernel.ts'
import { compileRecipe } from '../src/agent/recipe.ts'
await initKernel()

for (const { id, model } of starters) {
  test('Replay the full ' + id + ' draft without modifying it', async () => {
    const { doc, meshes } = await reviewRecipe(model)
    const original = JSON.stringify(doc)
    const final = meshes.reduce((n, m) => n + m.volume, 0)
    let volume = 0
    for (const [i, source] of model.features.entries()) {
      const { before, after, delta, marked } = featureStage(doc, i)
      assert.equal(before?.doc.features.length || 0, i)
      assert.equal(after.doc.features.length, i + 1)
      const previous = before?.meshes.reduce((n, m) => n + m.volume, 0) || 0
      assert.ok(Math.abs(previous - volume) < 0.02)
      assert.ok(marked, source.id + ' should generate a visible face')
      if (doc.features[i].op === 'cut') assert.ok(delta < 0)
      else assert.ok(delta > 0)
      volume += delta
      const detail = explainStep(doc, i, source)
      assert.doesNotMatch(JSON.stringify(detail), /undefined|NaN|object Object/)
      if (i === model.features.length - 1) {
        assert.deepEqual(
          after.meshes.map((m) => m.id),
          meshes.map((m) => m.id),
        )
        assert.ok(Math.abs(volume - final) < 0.02)
      }
      if (id === 'dial' && source.id === 'mounts') {
        assert.match(detail.instruction, /4 Ø5.5 mm holes/)
        assert.match(detail.instruction, /counterbore, Ø10 mm and 3 mm deep/)
      }
      if (id === 'dial' && source.id === 'socket') {
        assert.equal(detail.links[0].value, '30.5 mm')
        assert.equal(detail.links[0].variable?.formula, 'Shaft + 2 * Gap')
        assert.deepEqual(detail.links[0].related, ['fit'])
      }
      if (source.shape === 'loft') assert.match(detail.instruction, /sections/)
      if (source.shape === 'form') assert.match(detail.instruction, /9 brush marks/)
    }
    assert.equal(JSON.stringify(doc), original)
  })
}
test('Bad step indices and mismatched descriptions are rejected', () => {
  const { doc, recipe } = compileRecipe(starters[0].model)
  for (const i of [-1, 0.1, NaN, doc.features.length])
    assert.throws(() => featureStage(doc, i), /existing step/)
  assert.throws(() => explainStep(doc, 0, recipe.features[1]), /no longer matches/)
})
test('A cut that misses has no marked surfaces and reports zero volume change', async () => {
  const model = structuredClone(starters[0].model)
  model.features[2].x = 400
  const { doc } = await reviewRecipe(model)
  const step = featureStage(doc, 2)
  assert.equal(step.marked, false)
  assert.ok(Math.abs(step.delta) < 0.001)
})
