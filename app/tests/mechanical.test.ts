import assert from 'node:assert/strict'
import test from 'node:test'
import { appendDrawing, exportProject, openFile } from '../src/files.ts'
import { defaultGear } from '../src/gearPart.ts'
import { defaultHardware } from '../src/hardware.ts'
import { canUpdatePart, mechanicalChange, originSeat, partDesign, partTitle } from '../src/mechanical.ts'
import { copyParts, partFor, readParts, type PartRecipe } from '../src/mechanicalRecords.ts'
import { base, readDrawing, type Drawing } from '../src/model.ts'
import { sheetDefaults } from '../src/sheet.ts'
import { dimensionKey } from '../src/variables.ts'

const gears = { kind: 'gear', spec: defaultGear } as const
const screw = { kind: 'hardware', spec: defaultHardware } as const
const longer = { kind: 'hardware', spec: { ...defaultHardware, length: 28 } } as const

function update(doc: Drawing, recipe: PartRecipe) {
  const record = partFor(doc)
  assert.ok(record)
  return { ...doc, ...mechanicalChange(doc, recipe, record.seats, record.angle, record) }
}

function reopen(doc: Drawing) {
  return openFile(new File([exportProject(doc)], 'test.planetopart'))
}

test('Removing and restoring a driver bore keeps the driven gear, bore, colors and custom names intact', async () => {
  const original = partDesign(gears, 22.5)
  const [driver, bore, driven, drivenBore] = original.features
  Object.assign(bore, { name: 'Input shaft hole', color: '#111111' })
  Object.assign(driven, { name: 'Output wheel', color: '#aa3366' })
  Object.assign(drivenBore, { name: 'Output shaft hole', color: '#224466' })
  original.selected = drivenBore.id
  const before = JSON.stringify(original)
  const solid = await reopen(update(original, { kind: 'gear', spec: { ...defaultGear, teeth: 21, bore: 0 } }))
  assert.equal(JSON.stringify(original), before)
  const changed = partFor(solid, drivenBore.id)!
  assert.deepEqual(changed.ids, [driver.id, driven.id, drivenBore.id])
  assert.equal(changed.angle, 22.5)
  assert.equal(partFor(solid, bore.id), undefined)
  assert.equal(solid.selected, driver.id)
  assert.match(solid.features[0].name, /21/)
  assert.notEqual(solid.features[1].x, driven.x)
  for (const [i, f] of [driven, drivenBore].entries()) {
    const found = solid.features[i + 1]
    assert.equal(found.id, f.id)
    assert.equal(found.body, driven.id)
    assert.equal(found.name, f.name)
    assert.equal(found.color, f.color)
  }
  assert.equal(solid.features[2].support, driven.id)
  assert.ok(canUpdatePart(solid, changed))
  const restored = await reopen(update(solid, gears))
  const newBore = restored.features[1]
  assert.equal(newBore.body, driver.id)
  assert.equal(newBore.support, driver.id)
  assert.equal(newBore.w, defaultGear.bore)
  assert.ok(!changed.ids.includes(newBore.id))
  assert.deepEqual(partFor(restored)!.ids, [driver.id, newBore.id, driven.id, drivenBore.id])
  assert.ok(canUpdatePart(restored, partFor(restored)!))
})

test('Only an automatically named standalone design follows the recipe title on edit', () => {
  const doc = partDesign(screw)
  for (const suffix of ['', ' (3)']) {
    const next = update({ ...doc, name: doc.name + suffix }, longer)
    assert.equal(next.name, partTitle(longer) + suffix)
  }
  const custom = doc.name + ' for bracket'
  assert.equal(update({ ...doc, name: custom }, longer).name, custom)
  const assembly = update({ ...doc, features: [base, ...doc.features] }, longer)
  assert.equal(assembly.name, doc.name)
  assert.equal(assembly.features[0], base)
})

test('Replacement at the project limit counts only the new features and preserves unrelated history', () => {
  const doc = partDesign({ kind: 'gear', spec: { ...defaultGear, bore: 0 } })
  const keep = Array.from({ length: 496 }, (_, i) => {
    const id = 'fixture-' + i
    return { ...base, id, body: id }
  })
  const full = { ...doc, features: [base, ...doc.features, ...keep] }
  const changed = update(full, { kind: 'gear', spec: { ...defaultGear, drivenBore: 0 } })
  assert.equal(changed.features.length, 500)
  assert.equal(changed.features[0], base)
  assert.equal(changed.features[1].id, doc.selected)
  assert.equal(changed.features[2].body, doc.selected)
  assert.equal(changed.features[3].id, doc.features[1].id)
  assert.deepEqual(changed.features.slice(4), keep)
  assert.throws(() => update(changed, gears), /500/)
  assert.ok(canUpdatePart(changed, partFor(changed)!))
})

test('Native merge of two copies remaps every attachment and edits only the selected copy', async () => {
  const source = partDesign(screw, -35)
  const original = partFor(source)!
  const merged = await reopen({ ...source, ...appendDrawing(source, source) })
  assert.equal(merged.mechanical?.length, 2)
  const first = partFor(merged, source.selected)!
  const second = partFor(merged)!
  assert.deepEqual(first.ids, original.ids)
  assert.deepEqual(
    second.ids,
    merged.features.slice(3).map((f) => f.id),
  )
  assert.equal(new Set([...first.ids, ...second.ids]).size, 6)
  for (const child of merged.features.slice(4)) {
    assert.equal(child.support, merged.selected)
    assert.equal(child.body, merged.selected)
    assert.equal(child.on?.of, merged.selected)
  }
  const before = structuredClone(merged.features.slice(0, 3))
  const result = update(merged, longer)
  assert.deepEqual(result.features.slice(0, 3), before)
  assert.equal(result.features[4].h, longer.spec.length)
  assert.deepEqual(partFor(result)!.ids, second.ids)
  assert.ok(result.mechanical?.every((r) => canUpdatePart(result, r)))
  assert.deepEqual(copyParts(source, source, new Map([[source.selected, 'partial']])), {})
})

test('Manual changes, missing components and reordered history disable regeneration', () => {
  const doc = partDesign(screw)
  const [cap, shaft, socket] = doc.features
  for (const features of [
    [{ ...cap, x: 1 }, shaft, socket],
    [cap, { ...shaft, h: 15 }, socket],
    [cap, shaft, { ...socket, points: socket.points!.slice(1) }],
    [cap, socket],
    [cap, socket, shaft],
  ]) {
    const modified = { ...doc, features }
    const before = JSON.stringify(modified)
    assert.equal(canUpdatePart(modified, partFor(modified)!), false)
    assert.throws(() => update(modified, longer), /changed/)
    assert.equal(JSON.stringify(modified), before)
  }
})

test('A dependent cut, support, sketch, combine, drawing or formula blocks replacement even after reload', () => {
  const doc = partDesign(screw)
  const root = doc.selected
  const features = [...doc.features, base]
  const changes: Record<string, Partial<Drawing>> = {
    cut: { features: [...features, { ...base, id: 'pocket', body: root, op: 'cut' }] },
    support: { features: [...doc.features, { ...base, support: root }] },
    sketch: {
      paths: [
        {
          id: 'profile',
          name: 'On cap',
          plane: 'xy',
          level: 4,
          support: root,
          hidden: false,
          curves: [{ kind: 'circle', id: 'ring', c: [0, 0], r: 2 }],
          guides: [],
        },
      ],
    },
    combine: { combines: [{ id: 'trim', a: base.id, b: root, op: 'cut', hidden: false }] },
    sheet: { sheets: [{ scope: root, options: sheetDefaults('Cap'), marks: [] }] },
    formula: {
      parameters: { variables: [], links: [{ target: dimensionKey(doc.features[1].id, 'h'), formula: '16' }] },
    },
  }
  for (const [label, change] of Object.entries(changes)) {
    const model = readDrawing({ ...doc, features, ...change })
    const before = JSON.stringify(model)
    assert.equal(canUpdatePart(model, partFor(model)!), false, label)
    assert.throws(() => update(model, longer), /changed/, label)
    assert.equal(JSON.stringify(model), before)
  }
})

test('Corrupt recipe metadata is ignored without discarding solids or claiming a valid record twice', () => {
  const doc = partDesign(screw)
  const r = partFor(doc)!
  const seen = new Set(r.ids)
  const invalid = [
    null,
    { ...r, kind: 'obsolete' },
    { ...r, spec: { ...defaultHardware, size: 999 } },
    { ...r, ids: [r.ids[0], r.ids[0]] },
    { ...r, ids: ['missing'] },
    { ...r, seats: [] },
    { ...r, seats: [{ ...originSeat, plane: '@broken' }] },
    { ...r, seats: [{ ...originSeat, x: Infinity }] },
    { ...r, seats: [{ ...originSeat, recess: -1 }] },
    { ...r, seats: [{ ...originSeat, diameter: 4.5, recess: 2 }] },
    { ...r, seats: [{ ...originSeat, diameter: 4.5, recess: 4.5 }] },
    { ...r, angle: 361 },
    { ...r, ...gears, seats: [originSeat, { ...originSeat, y: 50 }] },
  ]
  const without = readDrawing({ ...doc, mechanical: invalid })
  assert.equal(without.mechanical, undefined)
  assert.deepEqual(without.features, doc.features)
  const rescued = readDrawing({ ...doc, mechanical: [...invalid, r, r] })
  assert.equal(rescued.mechanical?.length, 1)
  assert.ok(canUpdatePart(rescued, partFor(rescued)!))
  assert.equal(readParts(Array(501).fill(r), seen), undefined)
})

test('Reject a stale editor, incompatible recipe, seat count or angle before changing a part', () => {
  const doc = partDesign(screw)
  const record = partFor(doc)!
  const before = JSON.stringify(doc)
  assert.throws(() => mechanicalChange(doc, longer, record.seats, 0, { ...record }), /changed/)
  assert.throws(() => mechanicalChange(doc, gears, record.seats, 0, record), /changed/)
  const seats = [originSeat, { ...originSeat, y: 25 }]
  assert.throws(() => mechanicalChange(doc, longer, seats, 0, record), /changed/)
  assert.throws(() => mechanicalChange(doc, gears, seats, 0), /one location/)
  for (const angle of [361, -361, NaN]) {
    assert.throws(() => mechanicalChange(doc, longer, record.seats, angle, record), /rotation/)
  }
  assert.equal(JSON.stringify(doc), before)
})

test('Cross-browser floating point noise does not lock the gear editor, actual profile edits do', async () => {
  const doc = await reopen(partDesign(gears))
  const record = partFor(doc)!
  const point = doc.features[0].points![3]
  point[0] += 5e-15
  assert.ok(canUpdatePart(doc, record))
  point[1] -= 1e-6
  assert.equal(canUpdatePart(doc, record), false)
  assert.throws(() => update(doc, gears), /has changed/)
})
