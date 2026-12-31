import test from 'node:test'
import assert from 'node:assert/strict'
import { importSTEP, measureVolume } from 'replicad'
import {
  defaultHardware,
  hardwareSizes,
  hardwarePlan,
  hardwareHole,
  holePreset,
  savedHardware,
  type HardwareSpec,
} from '../src/hardware.ts'
import { base, expand, modify, readDrawing, type Feature, type Drawing } from '../src/model.ts'
import { follow } from '../src/faces.ts'
import { projectBlob } from '../src/projectIO.ts'
import { exampleSolids, initKernel } from '../src/kernel.ts'
import { startHoles, placeCenter, circleMode, checkHoles, holePlan } from '../src/holes.ts'
import { exportSTEP } from '../src/step.ts'
import { exportSTL } from '../src/printFile.ts'
import { interference } from '../src/interference.ts'

await initKernel()
const project = (features: Feature[]): Drawing => ({
  features,
  selected: features[0].id,
  name: 'Hardware fit',
  id: 'hardware-fit',
  modified: 0,
})
const circleArea = (diameter: number) => (Math.PI * diameter ** 2) / 4
const hexArea = (across: number) => (Math.sqrt(3) * across ** 2) / 2

test('All 36 hardware variants reopen as editable features and export one closed STEP solid', async () => {
  for (const size of hardwareSizes) {
    for (const kind of ['socket', 'hex', 'washer', 'nut'] as const) {
      const spec = { kind, size, length: 16.125 }
      const { features, head, bore, height } = hardwarePlan(spec)
      const saved = readDrawing(JSON.parse(await projectBlob(project(features)).text()))
      assert.equal(saved.features.length, features.length)
      assert.ok(!saved.features.some((f) => f.mesh || f.sourceSTEP))
      const [root, second, drive] = saved.features
      assert.equal(root.z, 0)
      assert.equal(second.support, root.id)
      const open = kind === 'washer' || kind === 'nut'
      const hex = kind === 'hex' || kind === 'nut'
      const headArea = hex ? hexArea(head) : circleArea(head)
      const nominalVolume =
        headArea * root.h +
        (open ? -circleArea(bore) * root.h : circleArea(size) * spec.length) -
        (kind === 'socket' ? hexArea(drive.d) * drive.h : 0)
      if (open) {
        assert.equal(second.op, 'cut')
        assert.equal(second.through, true)
        assert.equal(second.w, bore)
      } else {
        assert.equal(second.op, 'join')
        assert.equal(second.z, -spec.length)
        assert.equal(second.h, spec.length)
        assert.equal(second.w, size)
      }
      assert.equal(height, root.h + (open ? 0 : spec.length))
      const meshes = exampleSolids(expand(saved.features))
      assert.equal(meshes.length, 1)
      assert.ok(Math.abs(meshes[0].volume - nominalVolume) < nominalVolume * 0.005, root.name)
      const print = new DataView(await exportSTL(meshes).arrayBuffer())
      assert.equal(print.byteLength, 84 + 50 * print.getUint32(80, true))
      const shape = await importSTEP(await exportSTEP(saved.features))
      try {
        assert.equal(shape.solids.length, 1)
        assert.ok(Math.abs(measureVolume(shape) - nominalVolume) < 0.00001, root.name)
      } finally {
        shape.delete()
      }
    }
  }
})

test('Screw length, drive recess and bore follow subsequent face edits', () => {
  const [head, shaft, socket] = hardwarePlan(defaultHardware).features
  const edited = follow(modify([head, shaft, socket], head.id, { h: 7 }))
  assert.equal(edited[1].z, -defaultHardware.length)
  assert.equal(edited[2].z, 7 - socket.h)
  const longer = follow(modify(edited, shaft.id, { h: 26 }))
  assert.equal(longer[1].z, -26)
  assert.ok(exampleSolids(expand(longer))[0].volume > 0)
  const nut = hardwarePlan({ ...defaultHardware, kind: 'nut' }).features
  const thicker = follow(modify(nut, nut[0].id, { h: 7 }))
  const [result] = exampleSolids(expand(thicker))
  assert.ok(Math.abs(result.volume - 7 * (hexArea(7) - circleArea(4))) < 0.5)
})

test('Close, normal and loose holes seat the corresponding socket cap and preserve custom work', () => {
  assert.deepEqual(hardwareHole(4), { diameter: 4.5, head: 8, depth: 4.4 })
  for (const size of hardwareSizes) {
    const part = hardwarePlan({ ...defaultHardware, size })
    let previous = size
    for (const fit of ['close', 'normal', 'loose'] as const) {
      const { diameter, head, depth } = hardwareHole(size, fit)
      assert.ok(diameter > previous && diameter < part.head && head > part.head && depth > part.features[0].h)
      previous = diameter
      const drill = { style: 'bore', head, depth, side: 1, angle: 90 } as const
      assert.deepEqual(holePreset(diameter, drill), { size, fit })
      assert.deepEqual(holePreset(diameter, { ...drill, style: 'plain', head: 100 }), { size, fit })
      assert.equal(holePreset(diameter, { ...drill, style: 'sink' }), undefined)
      assert.equal(holePreset(diameter, { ...drill, depth: depth + 0.1 }), undefined)
      assert.equal(holePreset(diameter, { ...drill, head: head + 0.1 }), undefined)
    }
  }
})

test('Counterbored pattern saves one edit, checks remaining material, and seats a real socket head', async () => {
  const plate = { ...base, h: 12, size: 0 }
  const doc = project([plate])
  const initial = placeCenter(startHoles(doc, plate), [0, 0])
  const { diameter, head, depth } = hardwareHole(4)
  const input = { ...initial, diameter, drill: { ...initial.drill, style: 'bore' as const, head, depth } }
  const pattern = { ...circleMode(input, true), circle: { count: 4, diameter: 40, angle: 0 } }
  const plan = holePlan(doc, pattern)
  checkHoles(doc, plan)
  assert.equal(plan.holes.length, 1)
  assert.equal(expand(plan.holes).length, 4)
  const saved = readDrawing(JSON.parse(await projectBlob(project(plan.features)).text()))
  const existing = startHoles(saved, saved.features[1])
  assert.deepEqual(holePreset(existing.diameter, existing.drill), { size: 4, fit: 'normal' })
  const screw = hardwarePlan(defaultHardware).features
  const fit = async (shift: number) => {
    const moved = screw.map((f) => ({ ...f, x: f.x + 20 + shift, z: f.z + plate.h - depth }))
    return (await interference([...saved.features, ...moved])).results[0]
  }
  assert.equal((await fit(0)).kind, 'contact')
  assert.equal((await fit(0.3)).kind, 'overlap')
  const tooDeep = { ...input, drill: { ...input.drill, depth: 13 } }
  assert.throws(() => checkHoles(doc, holePlan(doc, tooDeep)), /recess cuts through/)
})
test('Only supported sizes and finite physical lengths are accepted', () => {
  for (const input of [
    null,
    [],
    12,
    {},
    ...[
      { kind: 'thread' },
      { size: '4' },
      { size: 4.1 },
      { size: NaN },
      { length: 0.99 },
      { length: Infinity },
      { length: 1000.001 },
    ].map((p) => ({ ...defaultHardware, ...p })),
  ]) {
    assert.equal(savedHardware(input), undefined)
    assert.throws(() => hardwarePlan(input as HardwareSpec), /metric part/)
  }
  assert.deepEqual(savedHardware({ ...defaultHardware, unknown: 'discard' }), defaultHardware)
  assert.throws(() => hardwareHole(9), /metric/)
  assert.throws(() => hardwareHole(4, 'unknown' as never), /clearance/)
})
