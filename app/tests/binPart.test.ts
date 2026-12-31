import assert from 'node:assert/strict'
import test from 'node:test'
import {
  defaultBin,
  layoutBin,
  savedBin,
  blankRow,
  apportion,
  moveDivider,
  fittingRemainder,
  type BinSpec,
} from '../src/binLayout.ts'
import { binDesign, binChanges, canRebuildBin } from '../src/binPart.ts'
import { readDrawing, sample, expand } from '../src/model.ts'
import { projectBlob } from '../src/projectIO.ts'
import { exampleSolids, initKernel, buildSolids } from '../src/kernel.ts'
import { renderMiniature } from '../src/illustrate.ts'
import { exportSTL, export3MF } from '../src/printFile.ts'
import { exportSTEP } from '../src/step.ts'
import { importSTEP, measureVolume } from 'replicad'
import { unzipSync } from 'fflate'
await initKernel()
const roundTrip = async (spec: BinSpec) => {
  const plan = layoutBin(spec)
  const doc = binDesign(plan)
  const saved = readDrawing(JSON.parse(await projectBlob(doc).text()))
  assert.equal(canRebuildBin(saved), true)
  assert.deepEqual(saved.bin, plan.spec)
  const meshes = exampleSolids(expand(saved.features))
  assert.equal(meshes.length, 1)
  assert.ok(meshes[0].volume > 0)
  const stl = new DataView(await exportSTL(meshes).arrayBuffer())
  assert.equal(stl.byteLength, 84 + stl.getUint32(80, true) * 50)
  const archive = unzipSync(new Uint8Array(await export3MF(saved, meshes).arrayBuffer()))
  assert.match(new TextDecoder().decode(archive['3D/3dmodel.model']), /unit="millimeter"/)
  const shape = await importSTEP(await exportSTEP(saved.features))
  try {
    const v = measureVolume(shape)
    assert.ok(Math.abs(v - meshes[0].volume) < v * 0.006, [v, meshes[0].volume].join(' vs '))
    assert.equal(shape.solids.length, 1)
    return v
  } finally {
    shape.delete()
  }
}
for (const k of ['tray', 'bin', 'grid', 'round'] as const) {
  test('Print and exact solid round trip · ' + k, async () => {
    const b = defaultBin(k),
      plan = layoutBin(b)
    const volume = await roundTrip(b)
    if (b.shape === 'round') return
    const outside = b.width * b.depth - (4 - Math.PI) * plan.spec.radius ** 2
    const area = plan.cells.reduce((sum, c) => sum + c.w * c.d - (4 - Math.PI) * plan.innerRadius ** 2, 0)
    const want = outside * b.height - area * (b.height - b.floor)
    assert.ok(Math.abs(volume - want) < 0.01, [volume, want].join(' vs '))
  })
}
test('Individual row counts, widths, depths and remaining space account for all walls', async () => {
  const b = {
    ...defaultBin(),
    width: 150.51,
    depth: 113.23,
    wall: 2.11,
    divider: 1.65,
    rows: [
      { depth: 24.32, widths: [30, 50, null] },
      { depth: null, widths: [null, null] },
      { depth: null, widths: [null] },
    ],
  }
  const p = layoutBin(b)
  assert.deepEqual(p.widths, [[30, 50, 62.99], [72.32, 72.32], [146.29]])
  assert.deepEqual(p.depths, [24.32, 40.7, 40.69])
  for (const c of p.cells) {
    if (c.column === 0) assert.ok(Math.abs(c.x - c.w / 2 + b.width / 2 - b.wall) < 0.00001)
    if (c.row === 2) assert.ok(Math.abs(c.y - c.d / 2 + b.depth / 2 - b.wall) < 0.00001)
  }
  await roundTrip(b)
})
test('Custom angles, a single round cup and opposed dividers remain printable', async () => {
  for (const widths of [[55, 65, 90, null], [null], [null, null], [125, null]]) {
    const spec = { ...defaultBin('round'), rows: [{ depth: null, widths }] }
    const volume = await roundTrip(spec)
    if (widths.length === 1) assert.ok(Math.abs(volume - Math.PI * (54 ** 2 * 56 - 52 ** 2 * 53.6)) < 0.01)
  }
})
test('Impossible dimensions are explained before any feature is applied', () => {
  const b = defaultBin()
  for (const [patch, pattern] of [
    [{ floor: 32 }, /floor/],
    [{ wall: 48 }, /walls/],
    [{ width: NaN }, /Width/],
    [{ radius: 48 }, /radius/],
    [{ rows: [] }, /rows/],
    [{ rows: [blankRow(9)] }, /compartments/],
    [{ rows: [{ depth: null, widths: [null, 150] }] }, /widths/],
    [{ rows: [{ depth: null, widths: [15, 15] }] }, /Clear/],
    [{ divider: 100 }, /fit/],
    [{ shape: 'round', width: 10, divider: 4, rows: [blankRow(8)] }, /dividers/],
  ] as const)
    assert.throws(() => layoutBin({ ...b, ...patch } as BinSpec), pattern)
  assert.deepEqual(apportion([null, null, null], 100, 'widths', 1), [33.34, 33.33, 33.33])
  assert.deepEqual(apportion([20, 80], 100, 'widths', 1), [20, 80])
})
test('Template updates preserve a renamed, recolored part and reject manual geometry edits', () => {
  const doc = binDesign(layoutBin(defaultBin()))
  doc.features[0].color = '#123456'
  doc.features[0].name = 'Screw box'
  const revised = { ...doc, ...binChanges(doc, defaultBin('grid')) }
  assert.ok(canRebuildBin(revised))
  assert.equal(revised.features[0].color, '#123456')
  assert.equal(revised.features[0].name, 'Screw box')
  assert.equal(revised.features.length, 13)
  assert.equal(revised.name, 'Storage bin · 12 slots')
  assert.equal(binChanges({ ...doc, name: 'Sockets for workbench' }, defaultBin('grid')).name, undefined)
  assert.equal(
    binChanges({ ...doc, name: doc.name + ' (2)' }, defaultBin('grid')).name,
    'Storage bin · 12 slots (2)',
  )
  assert.equal(doc.features.length, 6)
  doc.features[1].w -= 1
  assert.equal(canRebuildBin(doc), false)
  assert.throws(() => binChanges(doc, defaultBin('bin')), /manual edits/)
  const bad = { ...doc, bin: { ...doc.bin, rows: [null] } }
  assert.equal(readDrawing(bad).bin, undefined)
  assert.equal(savedBin({ ...doc.bin!, version: 3 as 1 }), undefined)
})
test('Miniature previews are isolated from the editor and have depth-tested edges', () => {
  const f = expand(sample().features)
  const live = buildSolids(f)
  const before = live[0].positions.slice()
  for (const preset of ['tray', 'round', 'grid'] as const) {
    const m = exampleSolids(binDesign(layoutBin(defaultBin(preset))).features)
    const pixels = renderMiniature(m, { width: 220, height: 160 })
    assert.ok(pixels.filter((v, i) => i % 4 === 3 && v === 255).length > 7000)
    assert.ok(pixels.filter((v, i) => i % 4 === 3 && v === 0).length > 7000)
  }
  assert.equal(buildSolids(f)[0], live[0])
  assert.deepEqual(live[0].positions, before)
})
test('Dragging a divider resizes only its two neighbors and keeps the outer walls in place', () => {
  const plan = layoutBin(defaultBin())
  const result = layoutBin(moveDivider(plan, 'width', 0, 0, 9.33))
  assert.deepEqual(result.widths, [
    [60, 41.34, 50.66],
    [55, 99],
  ])
  assert.deepEqual(result.depths, plan.depths)
  assert.equal(result.spec.rows[0].widths[1], null)
  assert.equal(result.spec.width, plan.spec.width)
  const bigger = layoutBin({ ...result.spec, width: 175 })
  assert.deepEqual(bigger.widths[0], [60, 56.34, 50.66])
  const shallower = layoutBin(moveDivider(result, 'depth', 0, 0, -8.5))
  assert.deepEqual(shallower.widths, result.widths)
  assert.deepEqual(shallower.depths, [36.5, 53.5])
  assert.deepEqual(layoutBin(moveDivider(shallower, 'depth', 0, 0, 400)).depths, [79.98, 10.02])
  assert.deepEqual(plan.spec, defaultBin())
  assert.equal(moveDivider(plan, 'width', 0, 20, -1000), plan.spec)
  assert.equal(moveDivider(plan, 'angle', 0, 1, 2), plan.spec)
  assert.equal(moveDivider(plan, 'width', 0, 0, NaN), plan.spec)
})
test('Round handles keep a full turn, hold fixed spokes and clamp before slots collide', async () => {
  const initial = layoutBin(defaultBin('round'))
  const revised = layoutBin(moveDivider(initial, 'angle', 0, 1, 23.17))
  assert.deepEqual(revised.widths[0], [90, 113.17, 66.83, 90])
  assert.equal(revised.cells[3].start, 270)
  assert.deepEqual(layoutBin(moveDivider(initial, 'angle', 0, 2, 320)).widths[0], [90, 90, 170, 10])
  const thick = layoutBin({ ...initial.spec, divider: 12, wall: 5 })
  assert.ok(layoutBin(moveDivider(thick, 'angle', 0, 0, -150)).cells[0].w > 10)
  await roundTrip(revised.spec)
})
test('A dense tray with 64 compartments saves, opens and stays adjustable', async () => {
  const plan = layoutBin({ ...defaultBin('grid'), rows: Array.from({ length: 8 }, () => blankRow(8)) })
  const saved = readDrawing(JSON.parse(await projectBlob(binDesign(plan)).text()))
  assert.ok(canRebuildBin(saved))
  assert.equal(saved.features.length, 65)
  const [solid] = exampleSolids(saved.features)
  assert.ok(Math.abs(solid.volume - (160 * 120 * 24 - 142 * 102 * 21.6)) < 0.1)
})
test('Fit last size is explicit, makes a valid layout and never throws out the first sizes', () => {
  const disc = { ...defaultBin('round'), rows: [{ depth: null, widths: [55, 65, 90, 90] }] }
  const fix = fittingRemainder(disc)
  assert.equal(fix?.label, 'Fit last angle')
  assert.deepEqual(layoutBin({ ...disc, rows: fix!.rows }).widths[0], [55, 65, 90, 150])
  assert.equal(disc.rows[0].widths[3], 90)
  const tray = {
    ...defaultBin(),
    rows: [
      { depth: 40, widths: [34, 36, 66] },
      { depth: 45, widths: [88, 66] },
    ],
  }
  const repair = fittingRemainder(tray)!
  const plan = layoutBin({ ...tray, rows: repair.rows })
  assert.deepEqual(plan.depths, [40, 50])
  assert.deepEqual(plan.widths, [
    [34, 36, 82],
    [88, 66],
  ])
  assert.equal(fittingRemainder(plan.spec), undefined)
  assert.equal(fittingRemainder({ ...tray, wall: 999 }), undefined)
})
