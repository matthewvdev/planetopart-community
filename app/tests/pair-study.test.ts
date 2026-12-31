import { formulaNotice } from '../src/review/formulaNotice.ts'
import { pairChoices } from '../src/review/pairView.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { initKernel } from '../src/kernel.ts'
import { reviewRecipe } from '../src/agent/review.ts'
import { starters } from '../src/agent/templates.ts'
import { studyValues, studyCSV } from '../src/review/study.ts'
import { measureOptions } from '../src/review/pairStudy.ts'
import { dimension } from '../src/dimension.ts'

await initKernel()
const starter = async (id: string) => (await reviewRecipe(starters.find((s) => s.id === id)!.model)).doc
const close = (a: number | undefined, b: number) =>
  assert.ok(a !== undefined && Math.abs(a - b) < 1e-6, String(a) + ' vs ' + b)
const mount = { a: 'base', b: 'stem', gap: 0.25 }
test('a dial bore study distinguishes common volume, contact, tight gap, matched gap and an invalid option', async () => {
  const doc = await starter('dial')
  const prior = structuredClone(doc)
  const study = studyValues(doc, 'Bore', '29.8\n30\n30.2\n30.5\n31\n0')
  const order: number[] = []
  const check = await measureOptions(doc, study, mount, (i) => order.push(i))
  assert.deepEqual(order, [0, 1, 2, 3, 4, 5])
  assert.deepEqual(
    check.rows.map((x) => x.fit?.kind),
    ['clear', 'overlap', 'contact', 'gap', 'clear', 'clear', undefined],
  )
  const common = check.rows[1].fit!
  close(common.volume, Math.PI * (15 ** 2 - 14.9 ** 2) * 8)
  assert.ok(common.overlap && common.overlap.length)
  for (const [i, gap] of [
    [0, 0.25],
    [2, 0],
    [3, 0.1],
    [4, 0.25],
    [5, 0.5],
  ])
    close(check.rows[i].fit?.gap, gap)
  assert.ok(check.rows[6].error)
  assert.deepEqual(doc, prior)
  const csv = studyCSV(study, check)
  assert.match(csv, /"Mounting plate","Dial shaft",0.25,"Overlap",,/)
  assert.match(csv, /Minimum gap/)
  assert.ok(!csv.includes('Option 6'))
  assert.ok(!studyCSV(study).includes('Minimum gap'))
})
test('a linked shaft keeps the same minimum distance for all sizes and CSV quotes names', async () => {
  const doc = await starter('dial')
  doc.features.find((f) => f.id === 'ring')!.name = '=check "ring"'
  const study = studyValues(doc, 'Shaft', '24 mm\n36 mm\n42 mm')
  const check = await measureOptions(doc, study, { a: 'stem', b: 'ring', gap: dimension('1/64 in') })
  for (const row of check.rows) {
    assert.equal(row.fit?.kind, 'gap')
    close(row.fit?.gap, 0.25)
  }
  assert.ok(studyCSV(study, check).includes('"\'=check ""ring"""'))
})
test('invalid, hidden and identical choices are refused without exposing the rest of the model', async () => {
  const doc = await starter('dial')
  const study = studyValues(doc, 'Gap', '0.18 mm')
  for (const gap of [NaN, Infinity, 10001, -1])
    await assert.rejects(measureOptions(doc, study, { ...mount, gap }), /minimum gap/)
  for (const b of ['base', 'missing', 'socket'])
    await assert.rejects(measureOptions(doc, study, { ...mount, b }), /two different/)
  doc.features.find((f) => f.id === 'stem')!.hidden = true
  await assert.rejects(measureOptions(doc, study, mount), /two different/)
})
test('unsupported mesh pairs stay unresolved in the comparison CSV', async () => {
  const doc = await starter('pebble')
  const solids = doc.features.filter((x) => x.op === 'new')
  assert.ok(solids[0].mesh)
  doc.parameters = { variables: [{ name: 'Size', formula: '38' }], links: [] }
  const study = studyValues(doc, 'Size', '42')
  const check = await measureOptions(doc, study, { a: solids[0].id, b: solids[1].id, gap: 0 })
  assert.match(check.rows[0].error!, /mesh/)
  assert.equal(check.rows[0].fit, undefined)
  assert.match(studyCSV(study, check), /Not resolved/)
})

test('the pair picker suggests coaxial bodies and distinguishes matching part names', async () => {
  const preview = await reviewRecipe(starters.find((s) => s.id === 'dial')!.model)
  const doc = preview.doc
  for (const part of doc.features) if (['ring', 'stem'].includes(part.id)) part.name = 'Duplicate'
  const { entries, paired } = pairChoices(doc, preview)
  assert.deepEqual(paired, { a: 'base', b: 'stem' })
  assert.deepEqual(
    entries.slice(1, 3).map((p) => p.name),
    ['Duplicate · 2', 'Duplicate · 3'],
  )
  const group = await measureOptions(doc, studyValues(doc, 'Shaft', '22'), { a: 'stem', b: 'ring', gap: 0 })
  assert.deepEqual(group.names, ['Duplicate · 3', 'Duplicate · 2'])
})
test('formula notices distinguish a lost link from equivalent units and expressions', () => {
  const vars = ['Bore', 'Shaft', 'Gap', 'Powder'].map((name) => ({ name, formula: '20' }))
  const note = (next: string) => formulaNotice(vars, 'Bore', 'Shaft + 2*Gap', next)
  assert.equal(note('shaft + 2 * GAP'), '')
  assert.equal(note('abs(shaft) + gap * 2 + 1 mm'), '')
  assert.match(note('1/4 in'), /Bore would become fixed.*Shaft or Gap/)
  assert.match(note('Shaft + Powder'), /no longer use Gap directly/)
  assert.equal(formulaNotice(vars, 'Shaft', '0.25 cm', '2.5 mm'), '')
})
