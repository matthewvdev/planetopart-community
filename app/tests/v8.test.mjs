import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { engine } from '../examples/v8.mjs'
import { buildSolids, initKernel } from '../src/kernel.ts'
import { expand, readDrawing } from '../src/model.ts'
import { regenerate } from '../src/regenerate.ts'

const file = new URL('../examples/files/10-V8.planetopart', import.meta.url)
const shipped = JSON.parse(readFileSync(file, 'utf8'))
await initKernel()

test('The shipped V8 matches its generator and builds all 208 solids', () => {
  assert.deepEqual(shipped, JSON.parse(JSON.stringify(engine().drawing)))
  const doc = readDrawing(shipped)
  assert.equal(doc.name, 'V8 engine')
  assert.equal(doc.features.length, 264)
  assert.equal(doc.features.filter((f) => f.op === 'cut').length, 56)
  const parts = buildSolids(expand(doc.features), doc.combines)
  assert.equal(parts.length, 208)
  assert.ok(parts.every((p) => Number.isFinite(p.volume) && p.volume > 0))
})

function checkDimensions(doc, bore, finHeight) {
  const features = new Map(doc.features.map((f) => [f.id, f]))
  for (const bank of ['A', 'B']) {
    for (let i = 1; i <= 4; i++) {
      const cylinder = features.get('bore' + bank + i)
      const piston = features.get('piston' + bank + i)
      assert.equal(cylinder.body, 'bank' + bank)
      assert.equal(cylinder.w, bore, cylinder.name)
      assert.equal(piston.w, bore - 0.6, piston.name)
    }
    for (let i = 0; i < 5; i++) {
      const fin = features.get('fin' + bank + i)
      assert.equal(fin.h, finHeight, fin.name)
    }
  }
}

test('Bore and FinHeight resize both V8 banks and survive reopening the project', () => {
  const doc = readDrawing(shipped)
  checkDimensions(doc, 34, 2.5)
  const patch = regenerate(doc, {
    ...doc.parameters,
    variables: [
      { name: 'Bore', formula: '35 mm' },
      { name: 'FinHeight', formula: '4 mm' },
    ],
  })
  const reopened = readDrawing(JSON.parse(JSON.stringify({ ...doc, ...patch })))
  assert.equal(reopened.parameters.links.length, 26)
  checkDimensions(reopened, 35, 4)
})
