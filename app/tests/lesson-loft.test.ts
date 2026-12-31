import test from 'node:test'
import assert from 'node:assert/strict'
import { compileRecipe } from '../src/agent/recipe.ts'
import { lessonSurface } from '../src/agent/lessonLoft.ts'
import { reviewRecipe } from '../src/agent/review.ts'
import { starters } from '../src/agent/templates.ts'
import { initKernel } from '../src/kernel.ts'
import { loftGeometry } from '../src/step.ts'
import { readDrawing } from '../src/model.ts'
import { startLoft, setSection } from '../src/loft.ts'
import { projectBlob, unpackDrawing } from '../src/projectIO.ts'

const lamp = () => structuredClone(starters.find((v) => v.id === 'lamp')!.model)
test('the six-profile starter uses the exact OpenCascade triangles and stays a native loft', async () => {
  await initKernel()
  const model = lamp()
  const baked = await lessonSurface(model)
  assert.ok(baked)
  const spec = compileRecipe(model).lofts.get('shade')!
  const exact = await loftGeometry(spec)
  assert.ok(exact.length === baked.positions.length)
  assert.ok(
    exact.every((v, i) => Object.is(v, baked.positions[i])),
    'Run node scripts/bake-shade.mjs after intentionally updating the CAD kernel or shade.',
  )
  const preview = await reviewRecipe(model, baked)
  const reopened = readDrawing(unpackDrawing(JSON.parse(await projectBlob(preview.doc).text())))
  const shade = reopened.features.find((v) => v.id === 'shade')!
  assert.deepEqual(shade.loft, spec)
  assert.equal(shade.z, 58)
  assert.equal(shade.mesh?.positions.length, exact.length)
  const draft = startLoft(shade)
  assert.equal(draft.existing?.loft, draft.spec)
  assert.notEqual(setSection(draft, 1, { w: 109, d: 109 }).spec, draft.spec)
  model.variables![0].formula = '60 mm'
  const moved = await reviewRecipe(model, await lessonSurface(model))
  const lifted = moved.doc.features.find((f) => f.id === 'shade')!
  assert.equal(lifted.z, 70)
  assert.deepEqual(lifted.mesh, shade.mesh)
  assert.deepEqual(moved.notices, [])
})

test('any changed profile, multiple different lofts and ruled surfaces use the normal CAD path', async () => {
  assert.equal(await lessonSurface(starters[0].model), undefined)
  for (const key of ['diameter', 'z', 'x', 'y', 'rotation'] as const) {
    const changed = lamp()
    const section = changed.features.at(-1)!.sections![2]
    section[key] = (section[key] || 0) + 0.1
    assert.equal(await lessonSurface(changed), undefined, key)
  }
  const ruled = lamp()
  ruled.features.at(-1)!.ruled = true
  assert.equal(await lessonSurface(ruled), undefined)
  const mix = lamp()
  mix.features.push({
    id: 'bonus',
    name: 'Ring',
    shape: 'loft',
    sections: [
      { z: 0, diameter: 7 },
      { z: 2, diameter: 5 },
    ],
  })
  assert.equal(await lessonSurface(mix), undefined)
  const bad = { ...lamp(), mesh: { positions: [0, 0, 0] } }
  await assert.rejects(lessonSurface(bad), /unsupported/)
})
