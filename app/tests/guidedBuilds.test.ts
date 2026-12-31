import assert from 'node:assert/strict'
import { test, before } from 'node:test'
import { attachedChanges } from '../src/attachments.ts'
import { canRebuildBin } from '../src/binPart.ts'
import { buildSolids, initKernel } from '../src/kernel.ts'
import { expand, readDrawing, type Drawing } from '../src/model.ts'
import { packedDrawing } from '../src/projectIO.ts'
import {
  builds,
  buildTitles,
  buildChanges,
  buildCheckpoint,
  buildDone,
  isBuildStep,
  type BuildStep,
} from '../src/guidedBuilds.ts'

before(() => initKernel())

function edit(doc: Drawing, task: BuildStep) {
  return { ...doc, ...attachedChanges(doc, buildChanges(task, doc)) }
}
function reopen(doc: Drawing) {
  return readDrawing(JSON.parse(JSON.stringify(packedDrawing(doc))))
}

test('Every guided build has an independent checkpoint for each step', () => {
  const seen = new Set<string>()
  const ids = new Set<string>()
  for (const { steps } of builds) {
    for (const [index, task] of steps.entries()) {
      assert.ok(isBuildStep(task) && !seen.has(task))
      seen.add(task)
      const doc = buildCheckpoint(task)
      const other = buildCheckpoint(task)
      assert.notEqual(doc.id, other.id)
      assert.ok(!ids.has(doc.id))
      ids.add(doc.id)
      for (const [i, step] of steps.entries()) assert.equal(buildDone(step, doc), i < index, step)
      doc.features[0].hidden = true
      assert.equal(other.features[0].hidden, false)
    }
  }
  assert.equal(seen.size, Object.keys(buildTitles).length)
  for (const invalid of ['tag', 'outline', 'spacing', 'constructor', '__proto__'])
    assert.ok(!isBuildStep(invalid))
})

for (const { id, title, steps } of builds) {
  test(title + ' advances through editable solids after each save and reload', () => {
    let doc = buildCheckpoint(steps[0])
    const volumes: number[] = []
    for (const [index, task] of steps.entries()) {
      assert.equal(buildDone(task, doc), false)
      const before = structuredClone(doc)
      const updated = edit(doc, task)
      assert.deepEqual(doc, before)
      assert.equal(updated.id, doc.id)
      assert.ok(buildDone(task, updated))
      doc = reopen(updated)
      for (const [i, step] of steps.entries()) assert.equal(buildDone(step, doc), i <= index, step)

      const meshes = buildSolids(expand(doc.features))
      assert.equal(meshes.length, id === 'gears' && index >= 2 ? 2 : 1)
      assert.ok(meshes.every((m) => m.volume > 0 && Number.isFinite(m.volume)))
      volumes.push(meshes.reduce((sum, mesh) => sum + mesh.volume, 0))
    }
    const [a, b, c, d] = volumes
    if (id === 'tray') {
      assert.ok(canRebuildBin(doc))
      assert.ok(Math.abs(b - c - (c - d)) < 0.01)
      const expected = (100 * 64 - (4 - Math.PI) * 8 ** 2) * 20 - (44 * 56 - (4 - Math.PI) * 4 ** 2) * 17 * 2
      assert.ok(Math.abs(d - expected) < 10)
    }
    if (id === 'tag')
      assert.ok(a === 60 * 26 * 4 && b < a && Math.abs(b - c - Math.PI * 3 ** 2 * 4) < 1 && d < c)
    if (id === 'spacer') assert.ok(a < b && Math.abs(b - c - Math.PI * 6 ** 2 * 18) < 4 && d < c)
    if (id === 'gears') {
      assert.equal(doc.features[2].x - doc.features[0].x, 45)
      assert.ok(b < a && c > a && Math.abs(c - d - Math.PI * 4 ** 2 * 8) < 2)
    }

    // A matching last operation cannot make an earlier missing feature pass.
    const end = steps[3]
    const renamed = { ...doc, features: doc.features.map((f) => ({ ...f, color: '#25a622', name: 'Custom' })) }
    assert.ok(buildDone(end, renamed))
    for (const f of doc.features) {
      for (const change of [{ hidden: true }, { x: f.x + 1 }, { w: f.w + 1 }]) {
        const invalid = {
          ...doc,
          features: doc.features.map((part) => (part === f ? { ...f, ...change } : part)),
        }
        assert.equal(buildDone(end, invalid), false, f.name + ' ' + JSON.stringify(change))
      }
    }
    assert.throws(() => edit(buildCheckpoint(steps[0]), end))
  })
}
