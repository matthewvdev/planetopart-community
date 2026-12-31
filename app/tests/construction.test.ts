import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendDrawing, exportProject, openFile } from '../src/files.ts'
import { sample, readDrawing } from '../src/model.ts'
import {
  planePreview,
  primaryPlane,
  beginPlane,
  validGuides,
  fromFace,
  assessPlane,
  type PlaneDraft,
} from '../src/construction.ts'
import { frameOf, dot, toPlane } from '../src/planes.ts'
const d = beginPlane('Start')
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, a + ' != ' + b)
test('Positive offset on underside moves outward. Reversing the normal does not shift the plane', () => {
  const first = fromFace({ plane: 'xy', side: -1, level: 8, center: [4, 8] })
  const p = planePreview({ ...d, first, dz: 11 }).guide
  near(p.anchor[2], -3)
  const r = planePreview({ ...d, first, dz: 11, reverse: true }).guide
  near(r.anchor[2], -3)
  near(dot(frameOf(p.plane).z, frameOf(r.plane).z), -1)
})
test('A tilted plane keeps both points on its hinge. Only straight in-plane hinges are accepted.', () => {
  const input: PlaneDraft = {
    ...d,
    mode: 'tilt',
    axis: 'edge',
    angle: 66,
    edge: { start: [4, 5, 0], end: [7, -1, 0] },
  }
  const result = planePreview(input).guide
  for (const point of [input.edge!.start, input.edge!.end]) near(toPlane(result.plane, point)[2], result.level)
  assert.throws(() => planePreview({ ...input, edge: { start: [0, 0, 0], end: [0, 0, 1] } }))
  assert.throws(() => planePreview({ ...input, edge: { start: [0, 0, 1], end: [0, 0, 1] } }))
})
test('Midplanes and three-point planes explain impossible references', () => {
  assert.equal('message' in assessPlane({ ...d, mode: 'midway', second: primaryPlane('xz') }), true)
  assert.equal(
    'message' in
      assessPlane({
        ...d,
        mode: 'points',
        points: [
          [1, 1, 0],
          [2, 2, 0],
          [3, 3, 0],
        ],
      }),
    true,
  )
  const first = fromFace({ plane: 'yz', level: -6, side: 1, center: [3, 0] })
  const second = fromFace({ plane: 'yz', level: 14, side: -1, center: [-3, 0] })
  const { guide } = planePreview({ ...d, first, second, mode: 'midway' })
  near(guide.level, 4)
  near(guide.anchor[0], 4)
})
test('Fixed planes are portable. Insert rekeys them and a malformed project cannot create a stale guide.', async () => {
  const { guide } = planePreview({
    ...d,
    mode: 'points',
    points: [
      [1, 0, 4],
      [0, 3, 1],
      [0, 0, -2],
    ],
  })
  const item = { ...guide, id: 'design', name: 'Three points' }
  const doc = { ...sample(), planes: [item] }
  assert.ok(validGuides(doc.planes))
  const restored = await openFile(new File([exportProject(doc)], 'fixed.planetopart'))
  assert.deepEqual(restored.planes, doc.planes)
  const copy = appendDrawing(doc, restored)
  assert.notEqual(copy.planes![1].id, item.id)
  assert.ok(validGuides(copy.planes))
  for (const planes of [
    [item, item],
    [{ ...item, anchor: [0, 0, 0] }],
    [{ ...item, level: Infinity }],
    [{ ...item, plane: 'new' }],
    [{ ...item, name: '' }],
  ]) {
    assert.throws(() => readDrawing({ ...doc, planes }))
  }
})
