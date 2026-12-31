import assert from 'node:assert/strict'
import test from 'node:test'
import { initKernel } from '../src/kernel.ts'
import { readDrawing } from '../src/model.ts'
import { reviewRecipe } from '../src/agent/review.ts'
import { starters } from '../src/agent/templates.ts'
import {
  studyValues,
  studyCSV,
  studyMetrics,
  trialCopy,
  suggestions,
  trialValues,
} from '../src/review/study.ts'

await initKernel()
const starter = async (id: string) => (await reviewRecipe(starters.find((s) => s.id === id)!.model)).doc

test('a variable study measures independent alternatives, excluding invalid rows from the exported report', async () => {
  const dial = await starter('dial')
  const original = structuredClone(dial)
  const study = studyValues(dial, 'Shaft', '24\n0\n36 mm\n42\nMissing + 1\nShaft * 2')
  const [base, a, b, c, d, e, f] = study.rows
  assert.ok(b.error?.includes('valid positive'))
  assert.ok(e.error?.includes('Unknown name'))
  assert.ok(f.error?.includes('Circular'))
  assert.equal(studyMetrics(study)[0].label, 'Bore')
  assert.deepEqual(
    [base, a, c, d].map((r) => studyMetrics(study)[0].read(r.result!)),
    [30.5, 24.5, 36.5, 42.5],
  )
  assert.deepEqual(
    [base, a, c, d].map((r) => r.result?.changes),
    [0, 3, 3, 3],
  )
  const csv = studyCSV(study)
  assert.ok(csv.includes('Option 3,36,36.5,') && csv.includes('Original,30,30.5,'))
  assert.ok(!csv.includes('Missing') && !csv.includes('Option 2') && !csv.includes('Shaft * 2'))
  const copy = readDrawing(trialCopy(dial, 'Shaft', c))
  assert.notEqual(copy.id, dial.id)
  assert.equal(copy.parameters?.variables[0].formula, '36 mm')
  assert.equal(copy.features.find((f) => f.id === 'fit')?.w, 36.5)
  assert.deepEqual(dial, original)
  assert.throws(() => trialCopy(dial, 'Shaft', b), /valid option/)
  assert.throws(() => studyValues(dial, '__proto__', '20'), /existing variable/)
})
test('integral hole counts and linked wall thicknesses rebuild from the same source', async () => {
  const flange = await starter('flange')
  assert.equal(suggestions(flange, 'Bolts', 6), '4\n8\n10')
  const counts = studyValues(flange, 'Bolts', '8\n7.5\n4')
  assert.ok(counts.rows[2].error)
  assert.ok(counts.rows[1].result!.volume < counts.rows[3].result!.volume)
  const tray = await starter('tray')
  const sizes = studyValues(tray, 'Inside', '36\n54\n63')
  assert.deepEqual(
    sizes.rows.map((r) => r.result?.size[0]),
    [106.2, 88.2, 124.2, 142.2],
  )
  assert.equal(studyMetrics(sizes)[0].label, 'Cup')
  assert.ok(sizes.rows.every((r) => r.result?.count === 3))
})
test('inputs are bounded, support decimal commas and never leak formulas in the comparison CSV', async () => {
  const doc = await starter('dial')
  assert.deepEqual(trialValues(' \n 2,4 mm \r\n 9 \n\n'), ['2,4 mm', '9'])
  for (const invalid of ['\n ', '11\n'.repeat(7), '1'.repeat(101)]) assert.throws(() => trialValues(invalid))
  const values = studyValues(doc, 'Shaft', '+36\n@wrong\n=1+1\n35,5\n2 * Plate')
  assert.deepEqual(
    values.rows.map((r) => r.result?.value),
    [30, 36, undefined, undefined, 35.5, 16],
  )
  assert.ok(!/[+@=]|2 \* Plate/.test(studyCSV(values)))
})
