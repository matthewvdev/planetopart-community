import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { importSTEP, measureVolume } from 'replicad'
import { loadFont } from '../src/fonts.ts'
import type { Text } from '../src/lettering.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { exportSTEP } from '../src/step.ts'
import { exportDXF, importDXF } from '../src/dxf.ts'
import { base, expand, modify, readDrawing, sample, type Drawing, type Feature } from '../src/model.ts'
import {
  PROFILE_LIMIT,
  joinProfile,
  outlineRings,
  outlinesOf,
  validOutlines,
} from '../src/profileOutlines.ts'
import * as K from '../src/sketch.ts'
import { pathRegions } from '../src/paths.ts'
import { extrudeRegions } from '../src/regionTool.ts'
import { rebuildPaths, independentEdits } from '../src/pathLinks.ts'
import { mirror, groupBounds } from '../src/patterns.ts'
import { transformBodies } from '../src/transform.ts'
import { faceAt, faceOf } from '../src/faces.ts'
import { offsetProfiles } from '../src/offset.ts'
import type { WireSketch } from '../src/pathTypes.ts'
import { planeFacing } from '../src/planes.ts'
import { circle, rectangle, type Pt } from '../src/sketchTools.ts'

await initKernel()
const file = async (url: string) => new Uint8Array(readFileSync(new URL(url)))
const say = async (text: string, change: Partial<Text> = {}, key = 'inter-700'): Promise<Text> => {
  const font = await loadFont(key, file),
    { missing: _, ...letters } = font.write(text, change)
  return {
    ...{ text, font: key, fontName: font.name, size: 10, turn: 0, align: 'left', level: 'line', gap: 0 },
    ...change,
    letters,
  }
}
const near = (a: number, b: number, tol: number, why = '') =>
  assert.ok(Math.abs(a - b) <= tol, `${why} ${a} should be ${b}`)
const wire = (sketch: K.SketchDoc, more: Partial<WireSketch> = {}): WireSketch => ({
  ...{ id: 'w1', name: 'Path 1', hidden: false, plane: 'xy', level: 0, guides: [] },
  ...more,
  sketch,
  curves: K.curves(sketch),
})
const plate: Feature = { ...base, w: 120, d: 40, h: 5, radius: 0, size: 0 }
const doc = (sketch: K.SketchDoc, features: Feature[] = [], more: Partial<WireSketch> = {}): Drawing => ({
  ...sample(),
  features,
  combines: undefined,
  selected: '',
  paths: [wire(sketch, more)],
})
const again = (d: Drawing) => readDrawing(JSON.parse(JSON.stringify(d)))
const inkOf = (s: K.SketchDoc, id: string) => K.areas(s).filter((r) => K.textAt(s, r.inside) === id)
const total = (list: { area: number }[]) => list.reduce((n, r) => n + r.area, 0)
const volume = (d: Pick<Drawing, 'features' | 'combines'>) =>
  buildSolids(expand(d.features), d.combines).reduce((n, s) => n + s.volume, 0)
/** Take a text, or the areas that hold these points, and pull them. */
function pull(d: Drawing, what: string | Pt[], change: Partial<ReturnType<typeof pathRegions>> = {}) {
  const draft = { ...pathRegions(d, d.paths![0]), ...change }
  draft.areas.forEach((a, i) => {
    if (
      typeof what === 'string'
        ? draft.texts![i] === what
        : what.some((p) => K.areaAt(d.paths![0].sketch!, p)?.id === a.id)
    )
      draft.picked.add(i)
  })
  assert.ok(draft.picked.size)
  return again({ ...d, ...extrudeRegions(d, draft) })
}
const exact = async (d: Drawing) => {
  const blob = await exportSTEP(expand(d.features), d.combines),
    text = await blob.text(),
    shape = await importSTEP(blob)
  try {
    return {
      volume: measureVolume(shape as never),
      solids: text.match(/=\s*MANIFOLD_SOLID_BREP/g)?.length ?? 0,
      text,
    }
  } finally {
    shape.delete()
  }
}

test('a word is one item: every letter with its holes, on screen, in STEP and in the file', async () => {
  const s = K.addText(K.newSketch(), [5, 3], await say('BOARD 8')),
    d = pull(doc(s), 't2')
  assert.equal(d.features.length, 1)
  const [f] = d.features,
    ink = inkOf(s, 't2')
  assert.equal(f.name, '“BOARD 8”')
  assert.deepEqual(f.pathLink?.picks, [{ id: 't2', at: [5, 3] }])
  assert.equal(outlinesOf(f).filter((o) => o.kind === 'island').length, 6)
  // B 2, O 1, A 1, R 1, D 1, 8 2
  assert.equal(outlinesOf(f).filter((o) => o.kind === 'hole').length, 8)
  assert.ok(validOutlines(f))
  near(volume(d), total(ink) * 10, 0.004 * total(ink) * 10)
  const step = await exact(d)
  near(step.volume, total(ink) * 10, 2e-4 * total(ink) * 10)
  assert.equal(step.solids, 6)
  assert.ok(step.text.includes('B_SPLINE_CURVE'))
  // The same again after a round trip, to the last digit.
  assert.deepEqual(again(d).features, d.features)
})
test('engraved into a plate, and standing on it, with the middle of an O where it was', async () => {
  const on = { support: 'plate', on: { of: 'plate', key: 'top' }, level: 5 },
    s = K.addText(K.newSketch(), [0, 0], await say('ROB', { align: 'center', level: 'middle', size: 16 })),
    ink = total(inkOf(s, 't2'))
  for (const [op, sign] of [
    ['cut', -1],
    ['join', 1],
  ] as const) {
    const d = pull(doc(s, [plate], on), 't2', { op, height: 2 })
    assert.equal(d.features.length, 2)
    assert.equal(d.features[1].op, op)
    near(volume(d), 120 * 40 * 5 + sign * 2 * ink, 0.01 * ink)
    const step = await exact(d)
    near(step.volume, 120 * 40 * 5 + sign * 2 * ink, 1e-3 * ink)
    assert.equal(step.solids, 1)
  }
})
test('an area with a hole can be added to a part and cut from it', async () => {
  const on = { support: 'plate', on: { of: 'plate', key: 'top' }, level: 5 }
  let s = K.add(K.newSketch(), rectangle([-20, -10], [20, 10]))
  s = K.add(s, [circle([0, 0], 5)])
  const area = 40 * 20 - Math.PI * 25
  for (const [op, sign] of [
    ['cut', -1],
    ['join', 1],
  ] as const) {
    const d = pull(doc(s, [plate], on), [[15, 0]], { op, height: 2 })
    assert.equal(d.features.length, 2)
    near(volume(d), 120 * 40 * 5 + sign * 2 * area, 0.5)
    near((await exact(d)).volume, 120 * 40 * 5 + sign * 2 * area, 0.01)
    // It follows the sketch: a larger hole, and then none.
    const c = Object.keys(s.curves).find((k) => s.curves[k].kind === 'circle')!,
      wide = K.setRadius(s, c, 8),
      item = wire(wide, on),
      after = rebuildPaths({ ...d, paths: [item] }, item, K.areas(wide))
    assert.equal(after[1].pathLink?.stale, false)
    near(volume({ features: after }), 120 * 40 * 5 + sign * 2 * (800 - Math.PI * 64), 0.8)
  }
  // On its own it stays a body with an opening that can be edited, as before.
  assert.equal(pull(doc(s), [[15, 0]]).features.length, 2)
})
test('other words, another font and another size go through to the solid', async () => {
  const s = K.addText(K.newSketch(), [5, 3], await say('ON')),
    d = pull(doc(s), 't2')
  for (const words of [
    await say('OFFLINE'),
    await say('i'),
    await say('Off', { size: 25, turn: 30 }, 'pacifico-400'),
  ]) {
    const next = K.setText(s, 't2', words),
      item = wire(next),
      [f, ...none] = rebuildPaths(d, item, K.areas(next))
    assert.equal(none.length, 0)
    assert.equal(f.pathLink?.stale, false)
    assert.equal(f.name, `“${words.text}”`)
    near(
      volume({ features: [f] }),
      total(inkOf(next, 't2')) * 10,
      0.006 * total(inkOf(next, 't2')) * 10,
      words.text,
    )
    assert.ok(readDrawing(JSON.parse(JSON.stringify({ ...d, features: [f], paths: [item] }))))
  }
  // A name of one's own stays, and so does the last shape when the text is gone.
  const named = { ...d, features: [{ ...d.features[0], name: 'Sign' }] },
    other = K.setText(s, 't2', await say('OFF'))
  assert.equal(rebuildPaths(named, wire(other), K.areas(other))[0].name, 'Sign')
  const none = K.erase(s, ['t2']),
    [last] = rebuildPaths(d, wire(none), K.areas(none))
  assert.equal(last.pathLink?.stale, true)
  assert.equal(last.outlines, d.features[0].outlines)
})
test('it moves, turns, mirrors and stretches as one', async () => {
  const s = K.addText(K.newSketch(), [5, 3], await say('PoB', {}, 'slab-700')),
    d = pull(doc(s), 't2'),
    [f] = d.features,
    full = volume(d),
    box = groupBounds([f]),
    seen = buildSolids(expand([f]))[0],
    xs = Array.from(seen.positions).filter((_, i) => i % 3 === 0)
  near(box.minX, Math.min(...xs), 1e-3)
  near(box.maxX, Math.max(...xs), 1e-3)
  const turned = again({
    ...d,
    ...transformBodies(d, [f], { by: [4, 0, 0], angle: 30 }),
  })
  near(volume(turned), full, 1e-6 * full)
  for (const plane of ['yz', 'xz'] as const) {
    const m = mirror([f], { plane, offset: 0 } as never).features
    near(volume({ features: m }), full, 1e-6 * full, plane)
    near((await exact({ ...d, features: m, paths: [] })).volume, total(inkOf(s, 't2')) * 10, 0.5, plane)
    assert.ok(validOutlines(m[0]))
  }
  // Twice as wide: straight sides from then on, twice the ink.
  const wide = modify([f], f.id, { w: 2 * f.w })
  near(volume({ features: wide }), 2 * full, 1e-6 * full)
  assert.ok(outlinesOf(wide[0]).every((o) => !o.curveLoop) && !wide[0].splines)
  assert.equal(independentEdits([f], wide)[0].pathLink, undefined)
  assert.throws(() => offsetProfiles(f, 1, false), /single outline/)
})
test('revolved, on other planes, and with faces to draw on', async () => {
  const s = K.addText(K.newSketch(), [40, 0], await say('BO')),
    d = pull(doc(s), 't2'),
    [f] = d.features,
    ink = inkOf(s, 't2')
  // Pappus: area times the way its middle goes.
  const axis = f.x - f.w / 2 - 10,
    way = ink.reduce((n, r) => n + r.area * 2 * Math.PI * (r.centroid[0] - axis), 0),
    ring = { ...f, revolve: { angle: 360, offset: 10 }, pathLink: undefined }
  near(volume({ features: [ring] }), way, 0.01 * way)
  near((await exact({ ...d, features: [ring], paths: [] })).volume, way, 5e-4 * way)
  for (const plane of ['xz', 'yz', planeFacing([0.6, 0, 0.8])] as const) {
    const there = { ...f, plane, pathLink: undefined }
    near(volume({ features: [there] }), total(ink) * 10, 0.05 * total(ink), plane)
  }
  const top = faceOf([f], { of: f.id, key: 'top' })!
  assert.equal(top.openings?.length, outlinesOf(f).length - 1)
  // The straight back of the B, and a side of its upper hole, which looks the other way.
  const rings = outlineRings(f),
    holes = rings.flatMap((r, i) => (r.kind === 'hole' ? [i] : []))
  assert.ok(
    faceAt([f], f.id, [f.x + Math.min(...rings[0].ring.map((p) => p[0])), f.y, 5], [-1, 0, 0]) ||
      rings[0].ring.length > 40,
  )
  const hole = rings[holes[0]].ring,
    left = Math.min(...hole.map((p) => p[0])),
    [a, b] = hole.filter((p) => Math.abs(p[0] - left) < 1e-6)
  if (b) {
    const face = faceAt([f], f.id, [f.x + left, f.y + (a[1] + b[1]) / 2, 5], [1, 0, 0])
    assert.match(face?.key ?? '', /^o\d+e\d+$/)
  }
})
test('to DXF and back', async () => {
  const s = K.addText(K.newSketch(), [5, 3], await say('B4')),
    d = pull(doc(s), 't2'),
    back = importDXF(await exportDXF(d.features).text()),
    size = (f: Feature) => volume({ features: [{ ...f, h: 1, op: 'new', body: f.id }] })
  assert.equal(back.length, outlinesOf(d.features[0]).length)
  const parts = back.map(size).sort((a, b) => b - a),
    rings = outlinesOf(d.features[0]).map((o) => o.kind)
  assert.equal(rings.filter((k) => k === 'hole').length, 3)
  near(
    parts[0] + parts[1] - parts.slice(2).reduce((a, b) => a + b, 0),
    total(inkOf(s, 't2')),
    0.02 * total(inkOf(s, 't2')),
  )
})
test('the limits hold for all outlines together, and files are checked', async () => {
  const many = K.addText(
    K.newSketch(),
    [0, 0],
    await say('The quick brown fox jumps over the lazy dog', {}, 'vibes-400'),
  )
  assert.equal(joinProfile(inkOf(many, 't2'), K.splinePaths(many)), undefined)
  assert.throws(() => pull(doc(many), 't2'), /too many corners/)
  const s = K.addText(K.newSketch(), [0, 0], await say('Six words fit in one item')),
    d = pull(doc(s), 't2'),
    [f] = d.features
  assert.ok(outlinesOf(f).reduce((n, o) => n + o.points.length, 0) <= PROFILE_LIMIT)
  const bad = (change: (f: any) => void) => {
    const copy = JSON.parse(JSON.stringify(d))
    change(copy.features[0])
    assert.throws(() => readDrawing(copy))
  }
  bad((f) => (f.outlines[0].kind = 'hole'))
  bad((f) => (f.outlines = []))
  bad((f) => (f.outlines[0].points = [[0, 0]]))
  bad((f) => (f.outlines[0].points[0] = [3, 0]))
  bad((f) => (f.outlines[1].points = f.outlines[0].points))
  bad((f) => (f.shape = 'rect'))
  bad((f) => (f.outlines = Array.from({ length: 600 }, () => f.outlines[0])))
  bad(
    (f) =>
      (f.outlines[0].curveLoop = Array.from({ length: 2100 }, () => ({
        kind: 'line',
        a: [0, 0],
        b: [1, 1],
      }))),
  )
  // An outline across another one.
  bad(
    (f) =>
      (f.outlines[0].points = [
        [-0.5, -0.01],
        [0.5, -0.01],
        [0.5, 0.01],
        [-0.5, 0.01],
      ]),
  )
})
