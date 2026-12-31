import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { readDrawing, expand, sample, base, type Drawing, type Feature } from '../src/model.ts'
import { importArtwork } from '../src/artwork.ts'
import { stampArtwork, stampFace, type StampOperation } from '../src/faceArtwork.ts'
import { faceSelection } from '../src/selection.ts'
import { faceOf } from '../src/faces.ts'
import { toWorld, dot, toPlane, type Vec3 } from '../src/planes.ts'
import { exportSTEP } from '../src/step.ts'
import { importSTEP, measureVolume, type Shape3D } from 'replicad'
import { projectBlob } from '../src/projectIO.ts'
import { openFile } from '../src/files.ts'
await initKernel()

const box = (patch: Partial<Feature> = {}): Drawing => ({
  ...sample(),
  features: [{ ...base, shape: 'rect', size: 0, radius: 0, w: 60, d: 40, h: 24, x: 3, y: 2, z: 7, ...patch }],
  selected: 'plate',
})
const mark =
  '<svg width="14mm" height="10mm" viewBox="0 0 14 10"><path fill="#3355ff" fill-rule="evenodd" d="M0 0H14V10H0Z M3 1H6V4H3Z"/></svg>'
const stamp = (op: StampOperation, svg = mark) =>
  importArtwork(svg, 'Logo.svg', op === 'sketch' ? {} : { lift: 2, intoPage: op === 'engrave' })
const volume = (d: Drawing) => buildSolids(expand(d.features), d.combines).reduce((v, m) => v + m.volume, 0)
const center = { x: 0, y: 0, angle: 0 }
const near = (n: number, m: number, t = 0.005) => assert.ok(Math.abs(n - m) < t, n + ' vs ' + m)
const surface = (doc: Drawing, key: string, of = 'plate') => {
  const f = faceOf(doc.features, { of, key })!
  assert.ok(f)
  const out = toWorld(f.plane, [0, 0, f.side])
  const mesh = buildSolids(expand(doc.features), doc.combines)[0]
  const i = mesh.owners.findIndex((id, i) => {
    if (id !== of) return false
    const at = i * 9
    const v = (k: number) => Array.from(mesh.positions.subarray(k, k + 3)) as Vec3
    return (
      dot(out, Array.from(mesh.normals.subarray(at, at + 3)) as Vec3) > 0.999999 &&
      [v(at), v(at + 3), v(at + 6)].every((p) => Math.abs(toPlane(f.plane, p)[2] - f.level) < 1e-4)
    )
  })
  assert.ok(i >= 0, 'face ' + key)
  const pick = faceSelection(mesh, i, out, toWorld(f.plane, [...f.center, f.level]))!
  const s = stampFace(f, pick)!
  assert.ok(s, 'no planar surface')
  return s
}
async function checkSTEP(doc: Drawing, want: number) {
  const saved = await openFile(new File([projectBlob(doc)], 'Logo.planetopart'))
  const step = await exportSTEP(saved.features, saved.combines)
  const shape = (await importSTEP(step)) as Shape3D
  try {
    near(measureVolume(shape), want, 0.02)
  } finally {
    shape.delete()
  }
}
test('A perforated sign can be raised or engraved on each of six sides, including the back and bottom', async () => {
  const d = box()
  for (const key of ['top', 'bottom', '-x', '+x', '+y', '-y'])
    for (const op of ['raise', 'engrave'] as const) {
      const side = surface(d, key)
      const next = readDrawing({
        ...d,
        ...stampArtwork(d, stamp(op), side, { ...center, x: 1, y: -1, angle: 90 }, op),
      })
      assert.equal(next.combines?.length, 1)
      assert.equal(next.features[1].pathLink?.holes[0], next.features[2].id)
      assert.equal(next.features[1].pathLink?.path, next.paths![0].id)
      const expect = volume(d) + (op === 'raise' ? 1 : -1) * 262
      near(volume(next), expect, 0.1)
      // Hole center in the file is (-2.5,2.5). Turning the artwork 90 degrees
      // and applying the offsets must leave the same world point in either mode.
      const hole = next.features[2],
        pt = toPlane(side.plane, toWorld(hole.plane, [hole.x, hole.y, hole.z]))
      near(pt[0], side.center[0] - 1.5)
      near(pt[1], side.center[1] - 3.5)
      if (key === 'bottom' || key === '+y') await checkSTEP(next, expect)
    }
})
test('Rotated and sloping surfaces retain holes after backup and exact STEP reconstruction', async () => {
  const d = box({ plane: '@38,61', rotation: 24.5 })
  for (const op of ['raise', 'engrave'] as const) {
    const s = surface(d, 'top')
    const result = readDrawing({ ...d, ...stampArtwork(d, stamp(op), s, { ...center, angle: 14.25 }, op) })
    const expect = volume(d) + (op === 'raise' ? 1 : -1) * 262
    near(volume(result), expect, 0.15)
    await checkSTEP(result, expect)
  }
})
test('A visible hole in the picked face is open in the preview, and a misplaced stamp changes nothing', () => {
  const d = sample()
  const unchanged = JSON.stringify(d)
  const top = surface(d, 'top', 'boss')
  near(top.width, 52, 0.1)
  assert.equal(top.contours.length, 2)
  const tiny = '<svg width="4mm" height="4mm" viewBox="0 0 4 4"><rect width="4" height="4"/></svg>'
  const source = stamp('raise', tiny)
  for (const x of [0, 70])
    assert.throws(() => stampArtwork(d, source, top, { ...center, x }, 'raise'), /misses the selected face/)
  const ok = { ...d, ...stampArtwork(d, source, top, { ...center, x: 20 }, 'raise') }
  near(volume(ok), volume(d) + 32, 0.02)
  assert.equal(JSON.stringify(d), unchanged)
})
test('A logo of several islands is one item and one operation, and none of them may miss the face', async () => {
  const logo =
    '<svg width="30mm" height="10mm" viewBox="0 0 30 10"><path fill="#3355ff" fill-rule="evenodd" d="M0 0H8V10H0Z M2 2H6V8H2Z M11 0H19V10H11Z"/><circle cx="26" cy="5" r="4" fill="#3355ff"/></svg>'
  const d = box()
  const ink = 80 - 24 + 80 + 16 * Math.PI
  for (const op of ['raise', 'engrave'] as const) {
    const art = importArtwork(logo, 'Logo.svg', { lift: 2, intoPage: op === 'engrave', one: true })
    assert.equal(art.features.length, 1)
    assert.deepEqual(art.features[0].outlines!.map((o) => o.kind).sort(), ['hole', 'island', 'island'])
    for (const key of ['top', '-x']) {
      const side = surface(d, key)
      const next = readDrawing({ ...d, ...stampArtwork(d, art, side, { ...center, angle: 20 }, op) })
      assert.equal(next.features.length, 2)
      assert.equal(next.combines?.length, 1)
      const expect = volume(d) + (op === 'raise' ? 2 : -2) * ink
      near(volume(next), expect, 0.3)
      if (key === '-x') await checkSTEP(next, expect)
      // Two of the three are still on the material there.
      const beside = { ...center, x: side.width / 2 - 2 }
      assert.throws(() => stampArtwork(d, art, side, beside, op), /misses the selected face/)
    }
  }
})
test('A face sketch attaches to its support and does not change the material', () => {
  const d = box()
  const face = surface(d, '-x')
  const s = readDrawing({ ...d, ...stampArtwork(d, stamp('sketch'), face, center, 'sketch') })
  assert.equal(s.paths![0].on?.key, '-x')
  assert.equal(s.paths![0].plane, face.plane)
  assert.equal(s.paths![0].support, 'plate')
  near(volume(s), volume(d))
  const invalid = box({ w: 67 })
  assert.throws(() => stampArtwork(invalid, stamp('raise'), face, center, 'raise'), /face has changed/)
})
