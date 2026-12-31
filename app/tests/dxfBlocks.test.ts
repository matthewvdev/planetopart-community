import test from 'node:test'
import assert from 'node:assert/strict'
import { importDXF, exportDXF } from '../src/dxf.ts'
import { dxfReport } from '../src/dxfBlocks.ts'
import { bulgeOf } from '../src/sketchTools.ts'
const drawing = (defs: (string | number)[], entities: (string | number)[], units = 4) =>
  [
    0,
    'SECTION',
    2,
    'HEADER',
    9,
    '$INSUNITS',
    70,
    units,
    0,
    'ENDSEC',
    0,
    'SECTION',
    2,
    'BLOCKS',
    ...defs,
    0,
    'ENDSEC',
    0,
    'SECTION',
    2,
    'ENTITIES',
    ...entities,
    0,
    'ENDSEC',
    0,
    'EOF',
  ].join('\n')
const ring = [0, 'BLOCK', 2, 'pin', 10, 1, 20, 2, 0, 'CIRCLE', 8, '0', 10, 3, 20, 2, 40, 0.1, 0, 'ENDBLK']
const place = [0, 'INSERT', 2, 'Pin', 10, 5, 20, 10, 8, 'Drill']
const near = (a: number, b: number, t = 1e-6) => assert.ok(Math.abs(a - b) < t, a + ' != ' + b)
test('Block arrays in inches preserve true pitch, base point, scale, rotation and layer', () => {
  const report = dxfReport()
  const result = importDXF(
    drawing(ring, [...place, 50, 90, 41, 2, 42, 2, 70, 2, 71, 2, 44, 6, 45, 3], 1),
    [],
    report,
  )
  assert.equal(report.references, 4)
  assert.equal(report.skipped.size, 0)
  assert.equal(report.approximated, 0)
  assert.equal(result.length, 4)
  for (const [i, feature] of result.entries()) {
    assert.equal(feature.name, 'Drill')
    assert.equal(feature.shape, 'circle')
    near(feature.w, 0.4 * 25.4)
    near(feature.x, (i < 2 ? 5 : 2) * 25.4)
    near(feature.y, (i % 2 ? 20 : 14) * 25.4)
  }
})
test('Nested mirrored blocks transform coordinates once and preserve local layers', () => {
  const defs = [
    ...ring,
    0,
    'BLOCK',
    2,
    'Pair',
    10,
    1,
    20,
    2,
    ...place,
    41,
    -1,
    42,
    1,
    0,
    'INSERT',
    2,
    'pin',
    10,
    2,
    20,
    0,
    0,
    'ENDBLK',
  ]
  const result = importDXF(drawing(defs, [0, 'INSERT', 2, 'PAIR', 8, 'Main', 10, 20, 20, 40, 50, 90]))
  assert.deepEqual(
    result.map((f) => f.name),
    ['Drill', 'Main'],
  )
  near(result[0].x, 12)
  near(result[0].y, 42)
  near(result[1].x, 22)
  near(result[1].y, 43)
})
test('Mirrored block arcs preserve bulge direction through re-export', async () => {
  const defs = [
    0,
    'BLOCK',
    2,
    'Pin',
    0,
    'LWPOLYLINE',
    70,
    1,
    90,
    4,
    10,
    0,
    20,
    0,
    42,
    1,
    10,
    10,
    20,
    0,
    10,
    10,
    20,
    10,
    10,
    0,
    20,
    10,
    0,
    'ENDBLK',
  ]
  const result = importDXF(drawing(defs, [...place, 41, -1, 42, 1]))
  for (const profile of [result[0], importDXF(await exportDXF(result).text())[0]]) {
    near(profile.x, 0)
    near(profile.y, 12.5)
    near(profile.d, 15)
    near(bulgeOf(profile.curveLoop![0]), -1)
  }
})
test('Nonuniform block scale turns a circle into an ellipse', () => {
  const report = dxfReport()
  const f = importDXF(drawing(ring, [...place, 41, 20, 42, 10]), [], report)[0]
  assert.equal(report.approximated, 0)
  near(f.x, 45, 1e-3)
  near(f.y, 10, 1e-3)
  near(f.w, 4, 2e-3)
  near(f.d, 2, 2e-3)
  assert.ok(f.curveLoop?.every((c) => c.kind === 'arc' && c.id?.startsWith('e1~')))
})
test('Missing, external, cyclic, tilted and unknown entities produce explicit counts', () => {
  const report = dxfReport()
  const defs = [
    ...ring,
    0,
    'BLOCK',
    2,
    'X',
    70,
    4,
    1,
    'external.dxf',
    0,
    'ENDBLK',
    0,
    'BLOCK',
    2,
    'loop',
    0,
    'INSERT',
    2,
    'loop',
    0,
    'ENDBLK',
  ]
  const entities = [
    ...place,
    0,
    'INSERT',
    2,
    'x',
    0,
    'INSERT',
    2,
    'missing',
    0,
    'INSERT',
    2,
    'Loop',
    ...place,
    210,
    1,
    0,
    'SPLINE',
    0,
    'SPLINE',
    0,
    'CIRCLE',
    40,
    2,
    220,
    1,
  ]
  const result = importDXF(drawing(defs, entities), [], report)
  assert.equal(result.length, 1)
  assert.deepEqual(Object.fromEntries(report.skipped), {
    'Missing block': 1,
    'External reference': 1,
    'Circular block': 1,
    'Tilted block': 1,
    'Invalid spline': 2,
    'Tilted CIRCLE': 1,
  })
})
test('Oversized arrays and very deep recursion fail before allocating expanded geometry', () => {
  assert.throws(() => importDXF(drawing(ring, [...place, 70, 1000, 71, 1000, 44, 1, 45, 1])), /Too many/)
  const chain = Array.from({ length: 27 }, (_, i) => [
    0,
    'BLOCK',
    2,
    i,
    0,
    'INSERT',
    2,
    i + 1,
    0,
    'ENDBLK',
  ]).flat()
  assert.throws(() => importDXF(drawing(chain, [0, 'INSERT', 2, 0])), /Too many/)
})
