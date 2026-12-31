import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { watch } from '../examples/watch.mjs'
import { readDrawing, expand } from '../src/model.ts'
import { buildSolids, initKernel } from '../src/kernel.ts'
import { regenerate } from '../src/regenerate.ts'
import { interference } from '../src/interference.ts'

const raw = readFileSync(new URL('../examples/files/11-Watch.planetopart', import.meta.url), 'utf8')
const original = () => readDrawing(JSON.parse(raw))
before(() => initKernel())

test('The editable watch matches its source and makes 200 solids', () => {
  assert.deepEqual(JSON.parse(raw), JSON.parse(JSON.stringify(watch().drawing)))
  const { features, combines } = original()
  const parts = buildSolids(expand(features), combines)
  assert.equal(parts.length, 200)
  assert.ok(parts.every((p) => Number.isFinite(p.volume) && p.volume > 0))
  assert.equal(new Set(features.map((f) => f.id)).size, features.length)
  assert.ok(features.every((f) => features.some((b) => b.id === f.body && b.op === 'new')))
})

test('The dial has 60 distinct minutes, a paired noon index and a correctly spaced gear pair', () => {
  const { features } = original()
  const ticks = features.filter((f) => /^tick\d+$/.test(f.id))
  assert.equal(ticks.length, 60)
  assert.equal(ticks.filter((f) => f.d > 1).length, 12)
  for (const [i, t] of ticks.entries()) {
    const a = (i * Math.PI) / 30
    assert.ok(Math.abs(t.x - 16.97 * Math.sin(a)) < 0.001)
    assert.ok(Math.abs(t.y - 16.97 * Math.cos(a)) < 0.001)
  }
  const [a, b] = features.filter((f) => /^wheel[01]$/.test(f.id))
  assert.ok(Math.abs(Math.hypot(b.x - a.x, b.y - a.y) - (0.26 * (20 + 12)) / 2) < 1e-6)
  assert.equal(features.filter((f) => /^bar12/.test(f.id)).length, 2)
})

test('A window resize and slimmer indices survive a project round trip', () => {
  const model = original()
  const params = structuredClone(model.parameters)
  params.variables[0].formula = '10 mm'
  params.variables[1].formula = '0.95 mm'
  const changed = { ...model, ...regenerate(model, params) }
  const loaded = readDrawing(JSON.parse(JSON.stringify(changed)))
  const get = (id) => loaded.features.find((f) => f.id === id)
  for (const id of ['window', 'windowWireBore', 'windowRimBore']) assert.equal(get(id).w, 10)
  assert.equal(get('windowRim').w, 10.95)
  const indices = loaded.features.filter((f) => /^bar\d/.test(f.id))
  assert.equal(indices.length, 13)
  for (const f of indices) {
    assert.equal(f.w, 0.95)
    assert.equal(get(f.id.replace('bar', 'lume')).w, 0.47)
  }
})

test('The seconds hand touches its counterweight without intersecting it', async () => {
  const fs = original().features.filter((f) => ['counter', 'seconds'].includes(f.body))
  const { results } = await interference(fs)
  assert.equal(results[0].kind, 'contact')
})
