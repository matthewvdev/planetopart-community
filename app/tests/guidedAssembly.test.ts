import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { assemblyModel } from '../src/guidedAssemblyModel.ts'
import { assemblies, assemblyStage, isAssemblyStep } from '../src/guidedAssemblies.ts'
import { readDrawing, modify, expand, type Drawing } from '../src/model.ts'
import { attachedChanges } from '../src/attachments.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { reconcile } from '../src/variables.ts'
import { packedDrawing } from '../src/projectIO.ts'
import { regenerate } from '../src/regenerate.ts'

before(() => initKernel())

for (const { id, title, stages } of assemblies) {
  // The watch uses the sketch workflow covered by watchBuild.test.ts.
  if (id === 'watch') continue
  const file = '10-V8'
  const raw = readFileSync(new URL('../examples/files/' + file + '.planetopart', import.meta.url), 'utf8')
  const sample = readDrawing(JSON.parse(raw))
  const guide = assemblyModel(raw, stages)
  function check(doc: Drawing, count: number) {
    for (const [j, { id }] of stages.entries())
      assert.equal(guide.done(id, doc), j < count, id + ' after step ' + count)
  }
  test(title + ' checkpoints open independent copies without granting completion', () => {
    for (const [i, s] of stages.entries()) {
      assert.ok(isAssemblyStep(s.id))
      const a = guide.checkpoint(s.id),
        b = guide.checkpoint(s.id)
      assert.notEqual(a.id, b.id)
      assert.notEqual(a.features, b.features)
      assert.notEqual(a.parameters, b.parameters)
      check(a, i)
      check(readDrawing(JSON.parse(JSON.stringify(packedDrawing(a)))), i)
      assert.equal(guide.prepare(s.id, a), undefined)
      const stage = assemblyStage(s.id)
      for (const edit of stage.edits || []) {
        const f = a.features.find((f) => f.id === edit.part)!
        assert.equal(edit.field === 'angle' ? f.revolve?.angle : f[edit.field], edit.initial)
      }
      const starter = buildSolids(expand(a.features), a.combines)
      assert.ok(starter.every((m) => m.volume > 0 && Number.isFinite(m.volume)))
      assert.equal(starter.length, a.features.filter((f) => f.h && f.op === 'new').length)
    }
  })
  test(title + ' assembles the editable sample, including each re-opened intermediate stage', () => {
    let doc = guide.checkpoint(stages[0].id)
    for (const [i, s] of stages.entries()) {
      const prior = structuredClone(doc)
      const stage = assemblyStage(s.id)
      const stock = guide.prepare(s.id, doc)
      assert.deepEqual(doc, prior)
      if (i > 0 && !stage.variable) assert.ok(stock, s.id)
      if (stock) doc = { ...doc, ...attachedChanges(doc, stock) }
      check(doc, i)
      assert.deepEqual(doc.features, guide.checkpoint(s.id).features)
      for (const { field, part, goal } of stage.edits ?? []) {
        assert.equal(guide.done(s.id, doc), false, s.id)
        const f = doc.features.find((f) => f.id === part)!
        const p = field === 'angle' ? { revolve: { ...f.revolve!, angle: goal } } : { [field]: goal }
        doc = { ...doc, ...attachedChanges(doc, { features: modify(doc.features, part, p) }) }
        assert.equal(guide.prepare(s.id, doc), undefined)
      }
      if (stage.variable) {
        const params = structuredClone(doc.parameters!)
        const item = params.variables.find((v) => v.name === stage.variable!.name)!
        item.formula = stage.variable.goal + ' mm'
        doc = { ...doc, ...regenerate(doc, params) }
      }
      if (doc.parameters) doc.parameters = reconcile(doc, true)
      doc = readDrawing(JSON.parse(JSON.stringify(packedDrawing(doc))))
      check(doc, i + 1)
      const solids = buildSolids(expand(doc.features), doc.combines)
      assert.equal(solids.length, doc.features.filter((f) => f.op === 'new').length)
      assert.ok(solids.every((m) => m.volume > 0 && Number.isFinite(m.volume)))
      const bad = structuredClone(doc)
      bad.features[0].x += 1
      assert.ok(!guide.done(s.id, bad))
      if (stages[i + 1]) assert.equal(guide.prepare(stages[i + 1].id, bad), undefined)
    }
    assert.deepEqual(doc.features, sample.features)
    assert.deepEqual(doc.parameters, sample.parameters)
    assert.deepEqual(doc.combines, sample.combines)
  })
  test(title + ' accepts manual parameter changes and keeps custom colors', () => {
    for (const [i, s] of stages.entries()) {
      const stage = assemblyStage(s.id)
      if (!stage.variable) continue
      const doc = guide.checkpoint(s.id)
      const params = structuredClone(doc.parameters!)
      const variable = params.variables.find((v) => v.name === stage.variable!.name)!
      assert.equal(variable.formula, stage.variable.initial)
      const goal = sample.parameters!.variables.find((v) => v.name === variable.name)!
      variable.formula = goal.formula.replace(' mm', '')
      const updated = { ...doc, ...regenerate(doc, params) }
      updated.features[0].color = '#123456'
      assert.equal(guide.done(s.id, updated), true)
      const next = stages[i + 1]
      if (next) assert.equal(guide.prepare(next.id, updated)!.features![0].color, '#123456')
      const invalid = structuredClone(updated)
      invalid.parameters!.links = []
      assert.equal(guide.done(s.id, invalid), false)
    }
  })
}
