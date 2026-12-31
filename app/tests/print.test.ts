import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sample, base, expand, type Drawing } from '../src/model.ts'
import { solidExport, export3MF, solidChoices } from '../src/print.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { unzipSync, strFromU8 } from 'fflate'
import { importSTEP, measureVolume } from 'replicad'
import { exportSTEP } from '../src/step.ts'
import { place } from '../src/edgeFinish.ts'
await initKernel()
const a = { ...base, id: 'a', body: 'a', name: 'A & B "Mount" <1>', w: 60, d: 25, h: 15, radius: 0, size: 0 },
  b = { ...a, x: 30, id: 'b', body: 'b' },
  stock = { ...a, id: 'stock', body: 'stock', name: 'Spare 🧰', x: -85, color: '#3286c4' }
const doc: Drawing = {
  ...sample(),
  name: 'Part A & Part B',
  features: [a, b, stock],
  combines: [{ id: 'cut1', op: 'cut', a: a.id, b: b.id, hidden: false }],
}
const volumes = (d: Drawing) => buildSolids(expand(d.features), d.combines)
test('3MF package, XML escaping, one color per body and closed, consistently wound indexed objects', async () => {
  const assembly = volumes(doc)
  const file = export3MF(doc, assembly)
  const pkg = unzipSync(new Uint8Array(await file.arrayBuffer()))
  assert.equal(Object.keys(pkg).length, 3)
  assert.match(strFromU8(pkg['_rels/.rels']), /Target="\/3D\/3dmodel.model"/)
  assert.match(strFromU8(pkg['[Content_Types].xml']), /Extension="model"/)
  const body = strFromU8(pkg['3D/3dmodel.model'])
  assert.match(body, /A &amp; B &quot;Mount&quot; &lt;1&gt;/)
  assert.ok(body.includes('Spare 🧰') && body.includes('#3286C4') && body.includes('unit="millimeter"'))
  const objects = body.match(/<object .*?<\/object>/g)!
  assert.equal(objects.length, 2)
  for (const [i, o] of objects.entries()) {
    assert.equal((o.match(/<triangle /g) || []).length, assembly[i].positions.length / 9)
    const seen = new Map<string, number>()
    for (const [, a, b, c] of o.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)) {
      for (const edge of [a + ',' + b, b + ',' + c, c + ',' + a]) seen.set(edge, (seen.get(edge) || 0) + 1)
    }
    for (const [k, n] of seen) {
      assert.equal(n, 1)
      assert.equal(n, seen.get(k.split(',').reverse().join(',')))
    }
  }
})
test('isolate analytic subtraction from a separate STL for STEP export', async () => {
  const mesh = place(volumes(doc)[1].positions, base.color)
  const mixed = { ...doc, features: [a, b, mesh] }
  assert.deepEqual(solidChoices(mixed), [a, mesh])
  const part = solidExport(mixed, a.id)
  assert.deepEqual(part.features, [a, b])
  assert.deepEqual(part.combines, mixed.combines)
  const shape = await importSTEP(await exportSTEP(part.features, part.combines))
  try {
    assert.ok(Math.abs(measureVolume(shape) - 30 * 25 * 15) < 0.0001)
  } finally {
    shape.delete()
  }
  assert.throws(() => solidExport(mixed, b.id), /visible/)
  assert.equal(solidExport(mixed, '').features, mixed.features)
})
