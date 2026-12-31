import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { initKernel } from '../src/kernel.ts'
import { base, sample, readDrawing, type EdgeFinish, type Feature } from '../src/model.ts'
import { beginEdges, commitEdges, edgeResult, type EdgeDraft } from '../src/edgeFinish.ts'
import { edgeOptionsValid } from '../src/edgeOptions.ts'
import { exportSTEP } from '../src/step.ts'
import { importSTEP, measureVolume, getOC } from 'replicad'
const f: Feature = { ...base, w: 20, d: 16, h: 10, radius: 0, size: 0 }
const doc = { ...sample(), features: [f], selected: f.id }
const near = (v: number, w: number, tol = 1e-4) => assert.ok(Math.abs(v - w) < tol, v + ' != ' + w)
let draft: EdgeDraft
let key: string
before(async () => {
  await initKernel()
  draft = await beginEdges(doc, f, { mode: 'chamfer' })
  key = draft.model.edges.find((e) => e.key.split(':')[2] === '0,-800000,1000000')!.key
  assert.ok(key)
})
after(() => draft.model.dispose())
async function check(spec: EdgeFinish) {
  const result = edgeResult(draft, spec)
  const updated = readDrawing({ ...doc, ...commitEdges(doc, draft, spec, result) })
  const restored = readDrawing(JSON.parse(JSON.stringify(updated)))
  assert.deepEqual(restored.features.at(-1)!.edgeFinish, spec)
  const exact = await importSTEP(await exportSTEP(restored.features))
  const checker = new (getOC().BRepCheck_Analyzer)(exact.wrapped)
  assert.ok(checker.IsValid())
  const vol = measureVolume(exact)
  checker.delete()
  exact.delete()
  const p = result.mesh!.positions
  const z = (x: number) => {
    const values = []
    for (let i = 0; i < p.length; i += 3)
      if (p[i + 1] === -8 && Math.abs(p[i] - x) < 0.0001) values.push(p[i + 2])
    return Math.max(...values)
  }
  return { vol, left: z(-10), right: z(10) }
}
test('Two-distance chamfers place the longer setback on opposite faces when flipped', async () => {
  for (const flip of [false, true]) {
    const m = await check({
      kind: 'chamfer',
      size: 3,
      keys: [key],
      detail: { mode: 'distances', value: 2, flip },
    })
    near(m.vol, 3200 - (20 * 3 * 2) / 2)
    near(m.left, flip ? 7 : 8)
    near(m.right, m.left)
  }
})
test('Distance and angle are measured from the chosen support', async () => {
  for (const flip of [false, true]) {
    const m = await check({ kind: 'chamfer', size: 3, keys: [key], detail: { mode: 'angle', value: 30, flip } })
    const b = 3 * Math.tan(Math.PI / 6)
    near(m.vol, 3200 - (20 * 3 * b) / 2)
    near(m.left, 10 - (flip ? 3 : b))
    near(m.right, m.left)
  }
})
test('A variable-radius finish changes from 1 to 3 at the end of a straight edge and reverses reproducibly', async () => {
  const a = await check({ kind: 'fillet', size: 3, keys: [key], detail: { mode: 'variable', value: 1 } })
  const b = await check({
    kind: 'fillet',
    size: 3,
    keys: [key],
    detail: { mode: 'variable', value: 1, flip: true },
  })
  near(a.vol, b.vol)
  assert.ok(a.vol < 3200 && a.vol > 3160)
  near(a.left, 9)
  near(a.right, 7)
  near(b.left, 7)
  near(b.right, 9)
})
test('A full coplanar loop uses one reference face for its two-distance chamfer', async () => {
  const keys = draft.model.edges.filter((e) => e.key.split(':')[2].endsWith(',1000000')).map((e) => e.key)
  assert.equal(keys.length, 4)
  const m = await check({ kind: 'chamfer', size: 3, keys, detail: { mode: 'distances', value: 2 } })
  // The 2 mm high cap has widths (20 - 3z) and (16 - 3z).
  const cap = 320 * 2 - 108 * 2 + (9 * 8) / 3
  near(m.vol, 20 * 16 * 8 + cap)
  near(m.left, 8)
})
test('Closed contours, missing values, out-of-range angles and invalid flags are rejected', () => {
  const basic: EdgeFinish = { size: 2, kind: 'fillet', keys: [key] }
  assert.ok(edgeOptionsValid(basic))
  assert.ok(!edgeOptionsValid({ ...basic, keys: ['CIRCLE:100'], detail: { mode: 'variable', value: 1 } }))
  for (const bad of [
    { mode: 'angle', value: 90 },
    { mode: 'angle', value: 0 },
    { mode: 'distances', value: NaN },
    { mode: 'distances', value: 2, flip: 3 },
    { mode: 'variable', value: 2 },
  ]) {
    const spec = { kind: 'chamfer', size: 2, keys: [key], detail: bad } as EdgeFinish
    assert.equal(edgeOptionsValid(spec), false)
    const copy = commitEdges(doc, draft, spec, draft.preview)
    assert.throws(() => readDrawing({ ...doc, ...copy }))
  }
})
