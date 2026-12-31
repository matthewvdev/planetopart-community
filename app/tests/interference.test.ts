import test from 'node:test'
import assert from 'node:assert/strict'
import { base, type Feature } from '../src/model.ts'
import { interference } from '../src/interference.ts'
import { fitCSV, fitValue } from '../src/fitReport.ts'
const block = (id: string, x = 0, extra: Partial<Feature> = {}): Feature => ({
  ...base,
  id,
  body: id,
  name: id,
  x,
  y: 0,
  z: 0,
  w: 10,
  d: 10,
  h: 6,
  radius: 0,
  size: 0,
  ...extra,
})
const roller = (id: string, x: number, y: number, diameter = 10) =>
  block(id, x, { y, h: 8, w: diameter, d: diameter, shape: 'circle' })
const near = (v: number | undefined, expected: number, tolerance = 1e-7) =>
  assert.ok(v !== undefined && Math.abs(v - expected) < tolerance, String(v) + ' ≠ ' + expected)
test('A face contact and a 0.001 mm incursion are different results', async () => {
  const f = [block('a'), block('b', 10)]
  const contact = await interference(f, [])
  assert.equal(contact.results[0].kind, 'contact')
  assert.equal(contact.results[0].gap, 0)
  const frame = [f[0], block('b', 9.999)]
  const snapshot = JSON.stringify(frame)
  const report = await interference(frame)
  assert.equal(JSON.stringify(frame), snapshot)
  const c = report.results[0]
  assert.equal(c.kind, 'overlap')
  near(c.volume, 0.06)
  assert.equal(fitValue(c), '0.06 mm³')
  assert.ok(c.overlap?.length && c.overlap.length % 9 === 0)
})
test('Parallel faces seated within a few nanometers keep their measured positive volume', async () => {
  const r = await interference([block('a'), block('b', 9.999998)])
  assert.equal(r.results[0].kind, 'trace')
  near(r.results[0].volume, 0.00012)
})
test('A coaxial pin inside a true cylindrical bore can touch, clear or overlap', async () => {
  const plate = block('plate', 0, { w: 20, d: 20, h: 8 })
  const bore = { ...roller('drill', 0, 0), op: 'cut' as const, body: 'plate', z: -2, h: 12 }
  const check = async (d: number) =>
    (await interference([plate, bore, roller('pin', 0, 0, d)], [], 0.005)).results[0]
  assert.equal((await check(10)).kind, 'contact')
  const gap = await check(9.998)
  assert.equal(gap.kind, 'gap')
  near(gap.gap, 0.001)
  assert.equal(gap.points?.length, 6)
  const clash = await check(10.002)
  assert.equal(clash.kind, 'overlap')
  near(clash.volume, Math.PI * 8 * (5.001 ** 2 - 5 ** 2))
})
test('An off-axis overlap below display resolution is measured on the solid', async () => {
  const r = await interference([roller('fixed', 0, 0), roller('moving', 9.99 * 0.6, 9.99 * 0.8)])
  near(r.results[0].volume, 0.0238478137)
  assert.equal(r.results[0].kind, 'overlap')
})
test('Selected pair reports a positive gap even outside the specified range', async () => {
  const r = await interference([block('a'), block('b', 60)])
  assert.equal(r.results[0].kind, 'clear')
  near(r.results[0].gap, 50)
})
test('Checks the final ordered results and escapes names in CSV reports', async () => {
  const model = [
    block('a', 0, { name: '=3+7' }),
    block('b', 8),
    block('c', 16, { name: 'A, "part"' }),
    block('d', 50, { hidden: true }),
  ]
  const r = await interference(model, [{ op: 'join', a: 'a', b: 'b', id: 'merge', hidden: false }])
  assert.equal(r.bodies.length, 2)
  assert.equal(r.total, 1)
  near(r.results[0].volume, 120)
  const text = await fitCSV(r).text()
  assert.ok(text.includes('"' + "'" + '=3+7"'))
  assert.ok(text.includes('"A, ""part"""'))
})
test('An empty report refers only to separated bodies and unsupported inputs are explicit', async () => {
  const parts = [block('a'), block('b', 60), block('c', 90)]
  const clear = await interference(parts)
  assert.equal(clear.total, 3)
  assert.equal(clear.tested, 0)
  assert.deepEqual(clear.results, [])
  const text = await fitCSV(clear, '=SUM(B:B)', 'Selected bodies').text()
  const lines = text.trim().split('\r\n')
  assert.equal(lines.filter((l) => l.includes(',Body,')).length, 3)
  assert.ok(lines.every((l) => l.split(',').length === 20))
  assert.ok(
    lines
      .at(-1)
      ?.includes('Summary,"' + String.fromCharCode(39) + '=SUM(B:B)","Selected bodies",3,3,0,0,0,0,0,3,0'),
  )
  await assert.rejects(interference(parts.slice(0, 1)), /separate solids/)
  await assert.rejects(interference(parts, [], -1), /clearance/)
  await assert.rejects(interference([parts[0], { ...parts[1], mesh: { positions: [] } } as Feature]), /mesh/)
})
