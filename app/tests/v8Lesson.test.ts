import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { assemblyModel } from '../src/guidedAssemblyModel.ts'
import { buildSolids, initKernel } from '../src/kernel.ts'
import { regenerate } from '../src/regenerate.ts'
import { expand, modify, type Drawing } from '../src/model.ts'
import { toWorld } from '../src/planes.ts'
import { v8Steps } from '../src/v8Steps.ts'

const source = readFileSync(new URL('../examples/files/10-V8.planetopart', import.meta.url), 'utf8')
const lesson = assemblyModel(source, v8Steps)
await initKernel()

function resize(doc: Drawing, name: string, formula: string) {
  const table = structuredClone(doc.parameters!)
  table.variables.find((v) => v.name === name)!.formula = formula
  return regenerate(doc, table)
}

test('V8 sizing exercises show the stated clearances before and after each edit', () => {
  const first = lesson.checkpoint('v8-bore')
  const piston = first.features.find((f) => f.id === 'pistonB1')!
  const pocket = first.features.find((f) => f.id === 'skirtB1')!
  assert.equal(piston.w, 31.4)
  assert.equal(piston.z + piston.h - (pocket.z + pocket.h), 4)
  const sized = resize(first, 'Bore', '34 mm')
  assert.equal(sized.features!.find((f) => f.id === piston.id)!.w, 33.4)

  const head = lesson.checkpoint('v8-ribs')
  const bolt = head.features.find((f) => f.id === 'boltB0l')!
  const raised = resize(head, 'FinHeight', '2.5 mm')
  const ribs = raised.features!.filter((f) => f.id.startsWith('finB'))
  assert.equal(ribs.length, 5)
  for (const rib of ribs) {
    assert.equal(head.features.find((f) => f.id === rib.id)!.h, 1)
    assert.ok(Math.abs(rib.z + rib.h - (bolt.z + bolt.h) - 0.3) < 1e-6)
  }
})

test('V8 final section exercise cuts through the first piston, wrist pin, connecting rod and crankpin', () => {
  const doc = lesson.checkpoint('v8-badge')
  for (const id of ['aperture-1', 'aperture1']) doc.features = modify(doc.features, id, { h: 3 })
  assert.ok(lesson.done('v8-badge', doc))
  const view = { axis: 1 as const, offset: -69, flip: false }
  const parts = buildSolids(expand(doc.features), doc.combines, false, view)
  const piston = doc.features.find((f) => f.id === 'pistonB1')!
  assert.equal(toWorld(piston.plane, [piston.x, piston.y, piston.z])[view.axis], view.offset)
  for (const id of ['pistonB1', 'wristB1', 'rodB1', 'pin1']) {
    assert.ok((parts.find((part) => part.id === id)?.section?.area ?? 0) > 0, id)
  }
})

test('A finite cut can be restored after trying Through all', () => {
  const doc = lesson.checkpoint('v8-rod')
  const id = 'journalB1'
  doc.features = modify(doc.features, id, { w: 9.2, h: 10, through: true })
  assert.equal(lesson.done('v8-rod', doc), false)
  doc.features = modify(doc.features, id, { through: false })
  assert.equal(lesson.done('v8-rod', doc), true)
  assert.ok(lesson.prepare('v8-piston', doc))
})
