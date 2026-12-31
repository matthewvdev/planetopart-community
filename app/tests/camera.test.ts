import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { checkProject, predict } from '../scripts/camera/check.mjs'
import { readDrawing } from '../src/model.ts'
import { initKernel } from '../src/kernel.ts'
import { variablePatch } from '../src/agent/variableRevision.ts'

const saved = (size: number) =>
  readDrawing(
    JSON.parse(readFileSync(new URL(`../examples/camera/Camera-${size}.planetopart`, import.meta.url), 'utf8')),
  )
async function edited(size = 32) {
  await initKernel()
  const source = saved(size)
  return { ...source, ...variablePatch(source, [{ name: 'Barrel', formula: '36 mm' }]) }
}

test('camera predictions accept arithmetic, explain radial clearance and reject incomplete input', () => {
  assert.equal(predict('36 + 2 * 0.2').ok, true)
  assert.equal(predict('36.4 mm').ok, true)
  assert.match(predict('36.2').hint, /sides/)
  assert.match(predict('36').hint, /no room/)
  for (const bad of ['', '36 *', '-1', 'NaN', '1/0']) assert.ok(!predict(bad).ok)
})
test('both original camera files need a real change, then pass all six checks without modifying the file', async () => {
  for (const size of [32, 40]) {
    assert.equal(checkProject(saved(size)).ok, false)
    const doc = await edited(size)
    const copy = structuredClone(doc)
    const result = checkProject(doc)
    assert.equal(result.ok, true)
    assert.equal(result.checked.length, 6)
    assert.deepEqual(doc, copy)
  }
})
test('a dimension which happens to fit today must still respond to two independent changes', async () => {
  for (const formula of ['36.4', 'Barrel + 0.4', '36 + 2 * Clearance']) {
    const doc = await edited()
    doc.parameters!.links.find((l) => l.target === 'part:focusHole:w')!.formula = formula
    const result = checkProject(doc)
    assert.equal(result.ok, false)
    assert.equal(result.checked.filter((v: { ok: boolean }) => !v.ok).length, 1)
    assert.match(result.checked[4].text, /Focus ring/)
  }
})
test('camera checks distinguish hidden cuts, misalignment, merged bodies and an unrelated grip edit', async () => {
  const doc = await edited()
  doc.combines = [{ id: 'merge1', a: 'case', b: 'cover', op: 'join', hidden: true }]
  assert.equal(checkProject(doc).ok, true)
  doc.combines[0].hidden = false
  doc.features.find((f) => f.id === 'grip')!.w = 22
  doc.features.find((f) => f.id === 'casePort')!.x += 1
  doc.features.find((f) => f.id === 'bezelHole')!.hidden = true
  const result = checkProject(doc)
  assert.equal(result.ok, false)
  assert.match(result.checked[0].text, /23 of 24/)
  assert.match(result.checked[3].text, /Housing opening, Front ring opening/)
  assert.equal(result.checked[5].ok, false)
})
test('unrelated projects, repeated feature IDs and malformed parameter records never pass the camera check', () => {
  const doc = saved(32)
  for (const input of [
    null,
    {},
    { features: [] },
    { features: Array(501).fill(doc.features[0]) },
    { ...doc, features: [...doc.features, doc.features[0]] },
    { ...doc, parameters: {} },
  ])
    assert.ok(checkProject(input).message)
})
