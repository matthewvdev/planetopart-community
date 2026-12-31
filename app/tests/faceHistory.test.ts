import { offsetProfiles } from '../src/offset.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  base,
  sample,
  readDrawing,
  expand,
  modify,
  type Drawing,
  type Feature,
  type Combine,
} from '../src/model.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { exportSTEP } from '../src/step.ts'
import { measureVolume, importSTEP } from 'replicad'
import { startHoles, holePlan, placeCenter, checkHoles } from '../src/holes.ts'
import { faceOf, follow, onFace, resize, pullFrom, reference } from '../src/faces.ts'
import { targetFor, resultOf } from '../src/timeline.ts'
import { attachedChanges, spansBody, copies } from '../src/attachments.ts'
import { checkedOperation, operationFeatures } from '../src/bodyOperations.ts'
import { appendDrawing } from '../src/files.ts'
import { extrudeRegions, regionDraft } from '../src/regionTool.ts'
import { pathRegions } from '../src/paths.ts'
import { circle } from '../src/sketchTools.ts'
import { independentEdits, rebuildPaths } from '../src/pathLinks.ts'
import { linearPattern, circularPattern, mirror, duplicate } from '../src/patterns.ts'
await initKernel()
const a: Feature = { ...base, id: 'a', body: 'a', radius: 0, w: 60, d: 40, h: 30, size: 0 }
const b: Feature = { ...a, id: 'b', body: 'b', x: 30 }
const merge: Combine = { id: 'ab', a: 'a', b: 'b', op: 'join', hidden: false }
const doc: Drawing = { ...sample(), features: [a, b], selected: a.id, combines: [merge] }
const roundTrip = (d: Drawing) => readDrawing(JSON.parse(JSON.stringify(d)))
async function volumes(d: Drawing, v: number) {
  const solids = buildSolids(expand(d.features), d.combines)
  const mesh = solids.reduce((s, a) => s + a.volume, 0)
  assert.ok(Math.abs(mesh - v) < v * 0.0005, 'Mesh ' + mesh + ' vs ' + v)
  const shape = await importSTEP(await exportSTEP(d.features, d.combines))
  try {
    const exact = measureVolume(shape)
    assert.ok(Math.abs(exact - v) < 0.0001, 'STEP ' + exact + ' vs ' + v)
  } finally {
    shape.delete()
  }
}
function drill(d: Drawing = built(), owner = b) {
  const face = faceOf(d.features, { of: owner.id, key: 'top' })!
  const p = holePlan(d, placeCenter(startHoles(d, owner, face), [15, 0]))
  checkHoles(d, p)
  return roundTrip({ ...d, ...p })
}
function built() {
  return { ...doc }
}
test('a through cut added after a Union removes material from both inputs, not only its support', async () => {
  const saved = drill()
  const feature = saved.features[2]
  assert.deepEqual([feature.on?.of, feature.support, feature.body, feature.after], ['b', 'b', 'a', 'ab'])
  const removed = Math.PI * 9 * 30
  await volumes(saved, 90 * 40 * 30 - removed)
  await volumes({ ...saved, combines: [] }, 2 * 60 * 40 * 30)
  await volumes({ ...saved, combines: [{ ...merge, hidden: true }] }, 2 * 60 * 40 * 30)
  const swapped = roundTrip({ ...saved, ...checkedOperation(saved, { ...merge, a: 'b', b: 'a' }) })
  assert.equal(swapped.features[2].body, 'b')
  await volumes(swapped, 90 * 40 * 30 - removed)
  const common = roundTrip({ ...saved, ...checkedOperation(saved, { ...merge, op: 'intersect' }) })
  await volumes(common, 30 * 40 * 30 - removed)
  const dropped = roundTrip({ ...saved, ...attachedChanges(saved, { combines: [] }) })
  assert.equal(dropped.features[2].after, undefined)
  assert.equal(dropped.features[2].support, undefined)
  await volumes(dropped, 2 * 60 * 40 * 30 - removed)
  const empty = { ...doc, features: [], combines: [] }
  const inserted = roundTrip({ ...empty, ...appendDrawing(empty, saved) })
  assert.notEqual(inserted.features[2].after, feature.after)
  assert.equal(inserted.features[2].after, inserted.combines![0].id)
  assert.equal(inserted.features[2].on!.of, inserted.features[1].id)
  await volumes(inserted, 90 * 40 * 30 - removed)
})
test('a later Union can fill a previous hole while a subsequent bore reaches the combined thickness', async () => {
  const first = drill()
  const plug = { ...a, id: 'plug', body: 'plug', w: 12, d: 12, x: 15, h: 10, z: 8 }
  const later = { ...merge, id: 'add', b: 'plug' }
  const filled = roundTrip({ ...first, features: [...first.features, plug], combines: [merge, later] })
  await volumes(filled, 90 * 40 * 30 - 20 * Math.PI * 9)
  const last = drill(filled, plug)
  assert.equal(last.features.at(-1)!.after, 'add')
  await volumes(last, 90 * 40 * 30 - 30 * Math.PI * 9)
  const preview = operationFeatures(last, merge, [merge])
  assert.equal(preview.at(-1)?.after, 'add')
  await volumes(
    { ...last, features: preview, combines: [merge] },
    90 * 40 * 30 - 30 * Math.PI * 9 + 12 * 12 * 10,
  )
})
test('a sketch on the reversed inside face left by a subtraction adds to the combined part', async () => {
  const pocket = { ...b, x: 0, w: 40, d: 26, h: 17, z: 15 }
  const d = { ...doc, features: [a, pocket], combines: [{ ...merge, op: 'cut' as const }] }
  const r = resultOf(d, pocket)
  assert.equal(r.reversed, true)
  const floor = faceOf(d.features, { of: 'b', key: 'bottom', flipped: r.reversed })!
  assert.deepEqual([floor.level, floor.side], [15, 1])
  const post = { ...a, id: 'p', w: 6, d: 6, ...onFace(floor), ...pullFrom(floor, 7), ...targetFor(d, pocket) }
  const built = roundTrip({ ...d, features: [...d.features, post] })
  await volumes(built, 72000 - 40 * 26 * 15 + 36 * 7)
  const changed = modify(built.features, 'b', { z: 13 })
  const joined = checkedOperation(built, merge)
  assert.equal(joined.features.at(-1)?.on?.flipped, false)
  assert.equal(joined.features.at(-1)?.z, 8)
  const preview = operationFeatures(built, merge, [merge])
  assert.equal(preview.at(-1)?.z, 8)
  const moved = roundTrip({ ...built, ...attachedChanges(built, { features: changed }) })
  assert.equal(moved.features.at(-1)?.z, 13)
  await volumes(moved, 72000 - 40 * 26 * 17 + 36 * 7)
})
test('side plane through inference, duplicate, linear and circular pattern and mirror keep hole positions and supports', async () => {
  const fresh = { ...doc, features: [a], combines: [] }
  const right = faceOf([a], { of: 'a', key: '+x' })!
  const plan = holePlan(fresh, placeCenter(startHoles(fresh, a, right), [4, 10]))
  const f = plan.holes[0]
  const cut = { ...f, through: false, ...pullFrom(right, -60) }
  assert.equal(spansBody({ ...fresh, features: plan.features }, cut), true)
  assert.equal(spansBody(fresh, { ...cut, ...pullFrom(right, -59.8) }), false)
  const source = plan.features
  const options = [
    copies(
      source,
      a,
      new Map([
        ['a', 'x'],
        [f.id, 'y'],
      ]),
      83,
    ),
    duplicate(source, { dx: 83 }).features,
    linearPattern(source, { count: 2, spacing: 83 }).features,
    circularPattern(source, { count: 2, center: [41.5, 0], rotateItems: false }).features,
  ]
  const v = 72000 - Math.PI * 9 * 60
  for (const list of options) {
    const result = roundTrip({ ...fresh, features: follow(list) })
    const [box, h] = result.features
    assert.deepEqual([box.x, h.x, h.y, h.z, h.on?.of, h.support], [83, 4, 10, 103, box.id, box.id])
    await volumes(result, v)
  }
  for (const plane of ['xy', 'xz', 'yz'] as const) {
    const features = mirror(source, { plane, offset: 75 }).features
    const [box, h] = features
    assert.equal(h.on?.of, box.id)
    assert.equal(h.on?.key, plane === 'yz' ? '-x' : '+x')
    assert.equal(h.drill!.side, plane === 'yz' ? -1 : 1)
    await volumes(roundTrip({ ...fresh, features: follow(features) }), v)
  }
})
test('Stay in 2D and linked Path areas on negative sides follow changes to face level and depth', async () => {
  for (const key of ['bottom', '-x', '+y']) {
    const face = faceOf([a], { of: 'a', key })!
    const [x, y] = face.center
    const s = {
      ...a,
      id: 'sketch',
      shape: 'circle' as const,
      op: 'join' as const,
      ...onFace(face),
      x,
      y,
      w: 10,
      d: 10,
    }
    const d = { ...doc, features: [a, s], selected: s.id, combines: [] }
    const r = regionDraft(d)
    assert.equal(r.face?.side, -1)
    r.picked.add(0)
    r.op = 'cut'
    r.height = 4
    const result = roundTrip({ ...d, ...extrudeRegions(d, r) })
    assert.equal(result.features[2].z, face.level)
    await volumes(result, 72000 - 100 * Math.PI)
    const path = {
      id: 'wire',
      name: 'Circle',
      curves: [circle(face.center, 5, 'c1')],
      guides: [],
      hidden: false,
      level: face.level,
      plane: face.plane,
      support: a.id,
      on: reference(face),
    }
    const d2 = { ...d, features: [a], paths: [path] }
    const draft = pathRegions(d2, path)
    draft.picked.add(0)
    draft.height = 7
    const raised = roundTrip({ ...d2, ...extrudeRegions(d2, draft) })
    assert.equal(raised.features[1].z, face.level - 7)
    await volumes(raised, 72000 + 175 * Math.PI)
    const adjusted = resize(raised.features, face, 70)
    const patch = attachedChanges(raised, { features: adjusted })
    const current = roundTrip({
      ...raised,
      ...patch,
      features: independentEdits(raised.features, patch.features!),
    })
    const wire = current.paths![0]
    assert.equal(current.features[1].pathLink?.path, path.id)
    assert.equal(current.features[1].z + 7, wire.level)
    const changed = { ...wire, curves: [circle(face.center, 3, 'c1')] }
    const next = rebuildPaths(current, changed, pathRegions(current, changed).areas)
    assert.equal(next[1].w, 6)
    assert.equal(next[1].z, wire.level - 7)
  }
})
test('shell floor follows wall thickness, clears missing supports and refuses forged face and step links', async () => {
  const box = { ...a, shell: { open: 'top' as const, wall: 2 } }
  const face = faceOf([box], { of: 'a~wall', key: 'bottom' })!
  const post = { ...a, id: 'p', w: 6, d: 6, ...onFace(face), ...pullFrom(face, 6) }
  const original = roundTrip({ ...doc, features: [box, post], combines: [] })
  const thicker = attachedChanges(original, {
    features: modify(original.features, 'a', { shell: { open: 'top', wall: 4 } }),
  })
  assert.equal(thicker.features![1].z, 4)
  const gone = attachedChanges(original, { features: modify(original.features, 'a', { shell: undefined }) })
  assert.equal(gone.features![1].on, undefined)
  assert.throws(() => roundTrip({ ...doc, features: [a, b, { ...post, on: { of: 'b', key: 'bottom' } }] }))
  assert.throws(() => roundTrip({ ...doc, features: [a, b, { ...post, after: 'ab2' }] }))
})

test('a replacement target added later stays ahead of its children across save and reopen', async () => {
  const d = drill()
  const c = { ...a, id: 'c', body: 'c' }
  const extended = { ...d, features: [...d.features, c] }
  const plan = checkedOperation(extended, { ...merge, a: 'c' })
  const reopened = roundTrip({ ...extended, ...plan })
  const hole = reopened.features.find((f) => f.drill)!
  assert.equal(hole.body, 'c')
  assert.equal(hole.support, 'b')
  assert.equal(hole.after, 'ab')
  await volumes(reopened, 60 * 40 * 30 + 90 * 40 * 30 - Math.PI * 9 * 30)
})

test('insetting the six sides of a block preserves face position and entry direction', async () => {
  for (const key of ['bottom', 'top', '-x', '+x', '-y', '+y']) {
    const face = faceOf([a], { of: a.id, key })!
    const inset = offsetProfiles(a, -4, false, a, face).profiles[0]
    const [w, d] = face.plane === 'xy' ? [60, 40] : face.plane === 'xz' ? [60, 30] : [40, 30]
    assert.equal(inset.on?.key, key)
    assert.equal(inset.z, face.level)
    assert.deepEqual([inset.w, inset.d].sort(), [w - 8, d - 8].sort())
    const part = roundTrip({ ...doc, combines: [], features: [a, { ...inset, ...pullFrom(face, -5) }] })
    await volumes(part, 72000 - 5 * (w - 8) * (d - 8))
  }
})
