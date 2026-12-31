import { test } from 'node:test'
import assert from 'node:assert/strict'
import { base, sample, readDrawing, expand, modify, type Drawing } from '../src/model.ts'
import { dimensionKey, evaluate, targets, reconcile, type Parameters } from '../src/variables.ts'
import { newSketch, add, setSize, curves } from '../src/sketch.ts'
import { rectangle, circle } from '../src/sketchTools.ts'
import { regenerate } from '../src/regenerate.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { pathRegions } from '../src/paths.ts'
import { extrudeRegions } from '../src/regionTool.ts'
import { appendDrawing } from '../src/files.ts'
import { transformBodies } from '../src/transform.ts'
await initKernel()
const load = (d: Drawing) => readDrawing(JSON.parse(JSON.stringify(d)))
const set = (doc: Drawing, table: Parameters) => load({ ...doc, ...regenerate(doc, table) })
const metrics = (doc: Drawing) => buildSolids(expand(doc.features), doc.combines)
const formula = (name: string, formula: string) => ({ name, formula })
const ref = (id: string, field: string, formula: string) => ({ target: dimensionKey(id, field), formula })
const table: Parameters = {
  variables: [formula('pitch', 'unitSize * 2'), formula('unitSize', '1/2 in'), formula('gap', '2mm')],
  links: [ref('plate', 'w', 'pitch * 4 + gap'), ref('plate', 'h', 'unitSize'), ref('boss', 'w', 'pitch*2')],
}
test('forward references and mixed units regenerate attached holes and support levels', () => {
  const doc = sample()
  const changed = set(doc, table)
  assert.equal(changed.features[0].w, 103.6)
  assert.equal(changed.features[0].h, 12.7)
  assert.equal(changed.features[1].z, 12.7)
  assert.equal(changed.features[1].w, 50.8)
  assert.equal(doc.features[0].w, 116)
  assert.ok(metrics(changed)[0].volume < metrics(doc)[0].volume)
  const large = set(changed, {
    ...table,
    variables: table.variables.map((v) => (v.name === 'unitSize' ? { ...v, formula: '15 mm' } : v)),
  })
  assert.equal(large.features[0].w, 122)
  assert.equal(large.features[1].z, 15)
  assert.equal(large.features[1].w, 60)
  const dragged = { ...large, features: modify(large.features, 'plate', { h: 20 }) }
  assert.equal(reconcile(dragged)!.links.length, 2)
})
test('cycles, bad names, degenerate formulas and invalid target sizes fail without mutating the document', () => {
  const d = sample(),
    before = JSON.stringify(d)
  for (const [n, s] of [
    ['foo', 'foo'],
    ['foo', 'missing'],
    ['cm', '2'],
    ['toString', 'constructor'],
    ['real', '1/0'],
    ['big', '100000000'],
    ['', '2'],
    ['unsafe', 'alert(1)'],
  ]) {
    assert.throws(() => evaluate({ variables: [formula(n, s)], links: [] }))
  }
  assert.throws(() => evaluate({ variables: [formula('a', 'B'), formula('b', 'a')], links: [] }), /Circular/)
  assert.throws(() => set(d, { ...table, links: [ref('plate', 'radius', 'pitch * 3')] }), /limits/)
  assert.throws(() => set(d, { ...table, links: [ref('plate', 'w', '-1')] }))
  assert.throws(() => set(d, { ...table, links: [ref('nope', 'w', '3')] }))
  assert.throws(() => load({ ...d, parameters: table }))
  assert.equal(JSON.stringify(d), before)
})
test('combination height propagation, optional independent height and whole-body deletion guard', () => {
  const a = { ...base, w: 20, d: 20, h: 10, radius: 0, size: 0 }
  const b = { ...a, id: 'b', body: 'b', x: 6 }
  const d: Drawing = {
    ...sample(),
    features: [a, b],
    combines: [{ id: 'op', a: a.id, b: b.id, op: 'cut', syncHeight: true, hidden: false }],
  }
  const resized = set(d, { variables: [], links: [ref('plate', 'h', '30')] })
  assert.equal(resized.features[1].h, 30)
  const shorter = set(resized, { variables: [], links: [ref('plate', 'h', '30'), ref('b', 'h', '25')] })
  assert.equal(shorter.features[1].h, 25)
  assert.equal(shorter.combines![0].syncHeight, false)
  assert.throws(() => set(resized, { variables: [], links: [ref('b', 'w', '40')] }), /whole result/)
})
test('insert renames conflicting variables while body copies use the existing variables', () => {
  const a = set(sample(), table),
    b = load(a)
  const pair = load({ ...a, ...appendDrawing(a, b) })
  assert.equal(pair.parameters!.variables.length, 6)
  assert.equal(pair.parameters!.links.length, 6)
  assert.ok(pair.parameters!.links[3].formula.includes('pitch_2'))
  const second = set(pair, {
    ...pair.parameters!,
    variables: pair.parameters!.variables.map((v) => (v.name === 'gap_2' ? { ...v, formula: '10' } : v)),
  })
  assert.equal(second.features[0].w, 103.6)
  assert.equal(second.features[5].w, 111.6)
  const copies = load({ ...a, ...transformBodies(a, [a.features[0]], { by: [200, 0, 0], copy: true }) })
  assert.equal(copies.parameters!.variables.length, 3)
  assert.equal(copies.parameters!.links.length, 6)
})
test('a named driving constraint resizes a hole in a linked extrusion, rejecting a destroyed boundary', () => {
  let sketch = add(newSketch(), [...rectangle([-30, -25], [30, 25]), circle([0, 0], 4)])
  sketch = setSize(sketch, curves(sketch)[4].id!, 8).sketch
  const wire = {
    id: 'wire',
    name: 'Outline',
    hidden: false,
    plane: 'xy' as const,
    level: 0,
    curves: curves(sketch),
    guides: [],
    sketch,
  }
  const d: Drawing = { ...sample(), features: [], paths: [wire] }
  const draft = pathRegions(d, wire)
  draft.picked.add(draft.areas.findIndex((a) => a.holes.length === 1))
  const original = load({ ...d, ...extrudeRegions(d, draft) })
  const goal = targets(original).find((t) => t.path)!
  const p = { variables: [formula('bore', '16')], links: [{ target: goal.key, formula: 'bore' }] }
  const r = set(original, p)
  assert.ok(!r.features[0].pathLink?.stale)
  assert.equal(r.features[1].w, 16)
  assert.equal(targets(r).find((t) => t.path)!.value, 16)
  assert.throws(() => set(r, { ...p, variables: [formula('bore', '60')] }))
  assert.equal(r.features[1].w, 16)
})
import { startHoles, placeCenter, holePlan } from '../src/holes.ts'
test('degree functions drive a bolt center and invalid placements leave the hole in place', () => {
  const f = { ...base, radius: 0, size: 0 }
  const d = { ...sample(), features: [f], selected: f.id }
  const plan = holePlan(d, placeCenter(startHoles(d, f), [10, 10]))
  const id = plan.holes[0].id
  const original = load({ ...d, ...plan })
  const defs = {
    variables: [formula('pitch', 'sqrt(20*20)'), formula('bearing', '120')],
    links: [
      ref(id, 'x', 'pitch*cos(bearing)'),
      ref(id, 'y', 'pitch*sin(bearing)'),
      ref(f.id, 'draft', '-atan(1/10)'),
    ],
  }
  const doc = set(original, defs)
  assert.equal(doc.features[1].x, -10)
  assert.equal(doc.features[1].y, 17.321)
  assert.equal(doc.features[0].draft, -5.711)
  const copy = load({ ...doc, ...transformBodies(doc, [doc.features[0]], { by: [200, 0, 0], copy: true }) })
  assert.equal(copy.features[3].x, 190)
  assert.equal(copy.parameters!.links.length, 5)
  assert.throws(
    () => set(doc, { ...defs, variables: [formula('pitch', '300'), formula('bearing', '30')] }),
    /hole would miss/,
  )
  assert.throws(
    () => set(doc, { ...defs, variables: [formula('pitch', 'tan(90)'), formula('bearing', '30')] }),
    /expression/,
  )
  assert.throws(
    () => set(doc, { ...defs, variables: [formula('pitch', 'sqrt(-1)'), formula('bearing', '30')] }),
    /expression/,
  )
})
