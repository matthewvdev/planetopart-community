import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exportLimit, maxFile, maxTriangles } from '../src/exportLimits.ts'
import { drawingDXF, profilePlanes } from '../src/exportProfiles.ts'
import { importDXF } from '../src/dxf.ts'
import { base, sample, type Drawing, type Plane, type Feature } from '../src/model.ts'

test('Full-detail print output tells the user when a file is too large to reopen', () => {
  assert.equal(exportLimit('stl', 84 + maxTriangles * 50), undefined)
  assert.ok(exportLimit('stl', 84 + 50 * (maxTriangles + 1))?.amount.includes('150,001 triangles'))
  assert.equal(exportLimit('step', maxFile), undefined)
  assert.equal(exportLimit('step', maxFile + 1)?.format, 'STEP')
  assert.equal(exportLimit('step', maxFile + 1)?.limits, '16 MB')
  assert.equal(exportLimit('3mf', maxFile + 1), undefined)
  assert.ok(exportLimit('stl', 9149184)?.amount.includes('182,982'))
})
const part = (id: string, plane: Plane, extra: Partial<Feature> = {}): Feature => ({
  ...base,
  id,
  body: id,
  name: id,
  shape: 'rect',
  x: 0,
  y: 0,
  z: 0,
  w: 20,
  d: 10,
  h: 5,
  rotation: 0,
  radius: 0,
  size: 0,
  plane,
  ...extra,
})
test('DXF includes profiles in one orientation, dropping children of hidden parents even on other planes', async () => {
  const drawing: Drawing = {
    ...sample(),
    selected: 'a',
    features: [
      part('a', 'xy'),
      part('b', 'xz', { w: 22 }),
      part('c', '@-40,71', { w: 34 }),
      part('d', 'xy', { hidden: true }),
      part('e', 'yz', { body: 'd', op: 'cut' }),
    ],
  }
  assert.deepEqual(profilePlanes(drawing), ['xy', 'xz', '@-40,71'])
  const full = importDXF(await drawingDXF(drawing, '').text())
  assert.deepEqual(
    full.map((f) => f.w).sort((a, b) => a - b),
    [20, 22, 34],
  )
  assert.equal(importDXF(await drawingDXF(drawing, '@-40,71').text())[0].w, 34)
  assert.equal(importDXF(await drawingDXF(drawing, 'xz').text()).length, 1)
})
