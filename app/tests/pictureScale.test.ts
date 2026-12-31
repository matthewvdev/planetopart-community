import assert from 'node:assert/strict'
import test from 'node:test'
import {
  measuredScale,
  fitsDrawing,
  nearAnchor,
  onPaper,
  pictureAnchors,
  referenceLength,
} from '../src/pictureScale.ts'
import { importArtwork, previewArtwork } from '../src/artwork.ts'
import { dimension } from '../src/dimension.ts'
import type { Box, Pt } from '../src/sketchTools.ts'

const part = { width: 80, height: 40 }
const paper: Box = [-50, -30, 70, 50]
const a: Pt = [0.25, 0.5],
  b: Pt = [0.5, 1]
test('Two points use the full picture and the correct aspect ratio, including page margins', () => {
  assert.deepEqual(onPaper(paper, [-20, 10]), a)
  assert.deepEqual(onPaper(paper, [10, -30]), b)
  assert.equal(referenceLength(paper, a, b), 50)
  assert.equal(measuredScale(paper, { a, b, mm: dimension('1 1/2 in') }), dimension('1 1/2 in') / 50)
  assert.equal(measuredScale(paper, { a: b, b: a, mm: 10 }), 0.2)
  for (const ref of [
    { a, b: a, mm: 1 },
    { a, b, mm: NaN },
    { a, b, mm: 0 },
    { a, b, mm: 10001 },
  ])
    assert.equal(fitsDrawing(part, measuredScale(paper, ref)), false)
  assert.equal(fitsDrawing(part, 125), true)
  assert.equal(fitsDrawing(part, 126), false)
})
test('Snaps match circle centers and shared endpoints in screen pixels', () => {
  const anchors = pictureAnchors(paper, [
    { kind: 'circle', c: [-20, 10], r: 4 },
    { kind: 'line', a: [10, -30], b: [10, 0] },
    { kind: 'line', a: [10, 0], b: [15, 0] },
  ])
  assert.equal(anchors.length, 4)
  assert.deepEqual(nearAnchor(anchors, [0.27, 0.51], 300, 200, 10), { kind: 'center', at: a })
  assert.equal(nearAnchor(anchors, [0.27, 0.51], 600, 400, 10), undefined)
  assert.deepEqual(nearAnchor(anchors, [0.5, 0.97], 300, 200, 10), { kind: 'corner', at: b })
})

test('Changing the border after calibration keeps the physical hole spacing', () => {
  const width = 380,
    height = 180,
    data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const plate =
        x >= 30 &&
        x < 330 &&
        y >= 40 &&
        y < 160 &&
        Math.hypot(x - 80, y - 100) > 16 &&
        Math.hypot(x - 280, y - 100) > 16
      data.set(plate ? [22, 71, 137, 255] : [255, 255, 255, 255], 4 * (x + y * width))
    }
  const image = { width, height, data }
  const first = previewArtwork(image, 'plate.png')
  const centers = first.picture!.anchors.filter((p) => p.kind === 'center')
  assert.equal(centers.length, 2)
  const ref = { a: centers[0].at, b: centers[1].at, mm: 50 }
  for (const background of [undefined, true, false]) {
    const flags = { background, tones: 2, speck: 1 }
    const v = previewArtwork(image, 'plate.png', flags)
    const scale = measuredScale(v.picture!.frame, ref)
    assert.ok(Math.abs(v.width * scale - (background ? 95 : 75)) < 0.12)
    const doc = importArtwork(image, 'plate.png', {
      ...flags,
      width: v.width * scale,
      lift: 4,
      colors: ['#164789'],
    })
    const holes = doc.paths![0].curves.filter((c) => c.kind === 'circle')
    assert.equal(holes.length, 2)
    assert.ok(Math.abs(Math.abs(holes[0].c[0] - holes[1].c[0]) - 50) < 0.001)
    assert.equal(doc.features.filter((f) => f.op === 'cut').length, 2)
    assert.equal(JSON.stringify(doc).includes('anchors'), false)
    assert.equal(JSON.stringify(doc).includes('data:image'), false)
  }
})
