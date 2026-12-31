import assert from 'node:assert/strict'
import test from 'node:test'
import { base, sample, readDrawing, type Feature } from '../src/model.ts'
import { exportProject, openFile } from '../src/files.ts'
import { projectBlob, packedDrawing, projectText } from '../src/projectIO.ts'
import { dimension } from '../src/dimension.ts'
import { evaluate } from '../src/variables.ts'
import { place } from '../src/edgeFinish.ts'
import { buildSolids, initKernel } from '../src/kernel.ts'
await initKernel()
const body: Feature = { ...base, shape: 'circle', w: 40, d: 40, h: 20, size: 1, radius: 0, finish: 'fillet' }
const m = buildSolids([body])[0]
const source = { ...place(m.positions, body.color), sourceSTEP: 'data:application/step;base64,YWJj' }
const copies = Array.from({ length: 20 }, (_, i) => ({
  ...source,
  id: 'item' + i,
  body: 'item' + i,
  x: 50 * i,
}))
const d = { ...sample(), features: copies, selected: copies[0].id }
test('portable backups reuse identical geometry even when copies came from an earlier JSON file', async () => {
  const independent = structuredClone(copies[1])
  const raw = { ...d, features: [copies[0], independent, ...copies.slice(2)] }
  const blob = exportProject(raw)
  const table = JSON.parse(await blob.text())
  assert.equal(table.geometryEncoding, 1)
  assert.equal(table.features[1].mesh.reuse, 0)
  assert.equal(table.features[19].sourceSTEP.reuse, 0)
  const first = JSON.stringify(table.features[0]).length
  assert.ok(blob.size < first * 1.2)
  const restored = await openFile(new File([blob], 'assembly.planetopart'))
  assert.deepEqual(restored.features, readDrawing(raw).features)
  assert.equal(restored.features[0].mesh, restored.features[1].mesh)
  assert.equal(restored.features[19].x, 950)
  assert.equal(exportProject(restored).size < first * 1.2, true)
  assert.equal(copies[1].mesh, source.mesh)
})
test('project files keep ordinary JSON when unshared, enforce encoded byte limits and reject bad references', async () => {
  const doc = { ...sample(), name: 'Test with 📐' }
  const file = exportProject(doc)
  assert.deepEqual(JSON.parse(await file.text()), JSON.parse(JSON.stringify(doc)))
  assert.equal(file.size, projectBlob(doc, file.size).size)
  assert.throws(() => projectBlob(doc, file.size - 1), /80 MB/)
  assert.throws(() => exportProject({ ...doc, features: [body, body] }))
  const raw = packedDrawing(d)
  for (const id of [-1, 1, 0.5, 500, '0']) {
    assert.throws(
      () => readDrawing({ ...raw, features: [raw.features[0], { ...raw.features[1], mesh: { reuse: id } }] }),
      /reference/,
    )
  }
  assert.throws(
    () =>
      readDrawing({
        ...raw,
        features: [...raw.features.slice(0, 2), { ...raw.features[2], sourceSTEP: { reuse: 1 } }],
      }),
    /reference/,
  )
  assert.throws(() => readDrawing({ ...raw, geometryEncoding: 9 }), /unsupported/)
  const distinct = structuredClone(copies[1])
  distinct.mesh!.positions[3] += 0.005
  const actual = packedDrawing({ ...d, features: [copies[0], distinct] })
  assert('positions' in actual.features[1].mesh!)
  assert(!('reuse' in actual.features[1].mesh!))
})
test('unit suffixes bind to the full fraction inside formulas and mixed expressions', () => {
  const cases = [
    ['1 in + 1/2 in', 38.1],
    ['1/2 in + 1/4 in', 19.05],
    ['3/8in + 0.2mm', 9.725],
    ['(1/2) in + 1/8"', 15.875],
    ['2 * 1 1/4 in', 63.5],
    ['1 1/2" - 1 1/4"', 6.35],
    ['-3 3/4 ft + 1/4 ft', -3.5 * 304.8],
    ['2cm / 2 mm', 10],
    ['2 ÷ (1/2 in)', 2 / 12.7],
    ['1/2 m + 1/3 cm', 500 + 10 / 3],
    ['3 / 8 in * 4', 38.1],
  ] as const
  for (const [s, v] of cases) assert(Math.abs(dimension(s) - v) < 1e-7, s)
  for (const s of ['1/0 in', '1 2mm', '1 / (2/0)', '2 1/0 in']) assert(Number.isNaN(dimension(s)), s)
  assert.equal(dimension('1/2 rad + 15deg', '°'), 90 / Math.PI + 15)
  const table = evaluate({
    variables: [{ name: 'size1', formula: '1 1/2 in + 1/4 in' }],
    links: [{ target: 'A', formula: 'size1/2 + 3/8 in' }],
  })
  assert.equal(table.links.get('A'), 31.75)
})

test('legacy pretty-printed files preserve Unicode, escaped quotes and invalid token boundaries', async () => {
  const doc = {
    name: 'A file • \"Part  2\" / 📐',
    features: Array.from({ length: 50 }, (_, i) => ({ key: 'abc', index: i })),
  }
  const file = new Blob([JSON.stringify(doc, null, 2)])
  const bytes = new Blob([JSON.stringify(doc)]).size
  assert(file.size > bytes)
  for (const size of [7, 59, 200, 512])
    assert.deepEqual(JSON.parse(await projectText(file, bytes, size)), doc)
  await assert.rejects(projectText(file, bytes - 1), /80 MB/)
  assert.throws(() => JSON.parse('[1 2]'))
  const bad = await projectText(new Blob(['[ 1 2 ]']), 5, 3)
  assert.throws(() => JSON.parse(bad))
})

test('legacy inch links retain the saved geometry only if all targets match their previous interpretation', () => {
  const d = {
    ...sample(),
    features: [{ ...base, w: 25.42 }],
    parameters: {
      variables: [{ name: 'stock', formula: '1 in + 1/2 in' }],
      links: [{ target: 'part:plate:w', formula: 'stock' }],
    },
  }
  const restored = readDrawing(d)
  assert.equal(evaluate(restored.parameters!).links.get('part:plate:w'), 25.42)
  assert.match(restored.parameters!.variables[0].formula, /1\/\(2 in\)/)
  assert.throws(() => readDrawing({ ...d, features: [{ ...base, w: 32 }] }), /value/)
  const fresh = readDrawing({ ...d, features: [{ ...base, w: 38.1 }] })
  assert.equal(fresh.parameters!.variables[0].formula, d.parameters.variables[0].formula)
})

test('PlaneToPart and legacy projects open without renaming or converting the file', async () => {
  const example = sample()
  const blob = exportProject(example)
  for (const suffix of ['planetopart', 'PLANETOPART', 'planetopart', 'json']) {
    const doc = await openFile(new File([blob], 'test.' + suffix))
    assert.equal(doc.name, example.name)
    assert.deepEqual(doc.features, readDrawing(JSON.parse(JSON.stringify(example))).features)
  }
})

test('prototype backups open by content, with full validation and no format override', async () => {
  const doc = { ...sample(), name: 'Prototype mount' }
  const text = '   ' + JSON.stringify(doc, null, 2)
  for (const name of ['Mount.backup', 'Mount', 'Mount.JSON', 'Mount.planetopart']) {
    const restored = await openFile(new File([text], name))
    assert.equal(restored.name, doc.name)
    assert.equal(restored.features.length, doc.features.length)
    assert.equal(restored.features[0].h, doc.features[0].h)
  }
  await assert.rejects(openFile(new File(['{"message":"unrelated JSON"}'], 'Other.backup')))
  await assert.rejects(openFile(new File([text], 'Mesh.stl')), /STL/)
})
