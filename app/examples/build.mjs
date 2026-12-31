// Run with "node examples/build.mjs" from app/. These are ordinary editable
// PlaneToPart projects, generated with the same commands as the editor.
import { base, constrain, readDrawing, expand } from '../src/model.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { exportSTEP } from '../src/step.ts'
import { faceOf, onFace, pullFrom } from '../src/faces.ts'
import { targetFor } from '../src/timeline.ts'
import { startHoles, placeCenter, holePlan, checkHoles } from '../src/holes.ts'
import { measureVolume, importSTEP } from 'replicad'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

await initKernel()
const doc = (name) => ({ name, features: [], combines: [], selected: '' })
const root = (d, id, name, values) => {
  const f = constrain({ ...base, radius: 0, size: 0, id, body: id, name, ...values })
  d.features.push(f)
  return f
}
const combine = (d, id, a, b, op = 'join') => d.combines.push({ id, a: a.id, b: b.id, op, hidden: false })
const on = (d, owner, key) => faceOf(d.features, { of: owner.id, key })
function sketch(d, face, id, name, amount, values) {
  const owner = d.features.find((f) => f.id === face.of.split('~')[0])
  const f = constrain({
    ...base,
    size: 0,
    radius: 0,
    id,
    name,
    ...targetFor(d, owner),
    ...onFace(face),
    ...pullFrom(face, amount),
    ...values,
  })
  d.features.push(f)
  return f
}
const round = (w) => ({ shape: 'circle', w, d: w })
function hole(d, face, id, name, center, diameter, style = 'plain', head = 12, depth = 3, length) {
  const owner = d.features.find((f) => f.id === face.of.split('~')[0])
  const draft = placeCenter(startHoles(d, owner, face), center)
  draft.ids = [id]
  draft.diameter = diameter
  draft.drill = { ...draft.drill, style, head, depth }
  if (length) {
    draft.through = false
    draft.length = length
  }
  const plan = holePlan(d, draft)
  checkHoles(d, plan)
  plan.holes[0].name = name
  d.features = plan.features
}
async function save(d, file) {
  const json = JSON.stringify(d, null, 2) + '\n'
  const project = readDrawing(JSON.parse(json))
  const meshes = buildSolids(expand(project.features), project.combines)
  assert.equal(meshes.length, 1)
  const solid = await importSTEP(await exportSTEP(project.features, project.combines))
  try {
    const analytic = measureVolume(solid)
    const delta = Math.abs(analytic - meshes[0].volume) / analytic
    assert.ok(delta < 0.003)
    console.log(
      d.name,
      project.features.length,
      'features',
      analytic.toFixed(2),
      'mm³, mesh difference',
      (100 * delta).toFixed(4) + '%',
    )
  } finally {
    solid.delete()
  }
  writeFileSync(new URL('./files/' + file + '.planetopart', import.meta.url), json)
}

{
  const d = doc('Overlap study')
  const blank = root(d, 'blank', 'Square blank', {
    w: 80,
    d: 80,
    h: 14,
    radius: 3,
    size: 1.2,
    color: '#6c9ccd',
  })
  const disk = root(d, 'disc', 'Circular limit', { ...round(94), h: 14, size: 1.2 })
  const slot = root(d, 'slot', 'Center slot', { w: 50, d: 18, radius: 9, h: 22, z: -4, rotation: 30 })
  combine(d, 'crop', blank, disk, 'intersect')
  combine(d, 'recess', blank, slot, 'cut')
  await save(d, '01-Overlap')
}
{
  const d = doc('Angle bracket')
  const baseplate = root(d, 'foot', 'Mounting foot', {
    w: 116,
    d: 78,
    h: 10,
    radius: 9,
    size: 1,
    color: '#a4b7cb',
  })
  const back = root(d, 'back', 'Vertical plate', {
    plane: 'xz',
    x: 0,
    y: 39,
    z: -34,
    w: 100,
    d: 68,
    h: 12,
    radius: 10,
    size: 1.2,
  })
  combine(d, 'upright', baseplate, back)
  const front = on(d, back, 'top')
  for (const sign of [-1, 1]) {
    const side = sign < 0 ? 'Left' : 'Right'
    const gusset = root(d, 'brace' + side, side + ' gusset', {
      plane: 'yz',
      x: 6,
      y: 27,
      z: sign * 39 - 3.5,
      w: 40,
      d: 40,
      h: 7,
      shape: 'polygon',
      points: [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
        [0.4, 0.5],
        [-0.5, -0.4],
      ],
    })
    combine(d, 'add' + side, baseplate, gusset)
  }
  const ring = sketch(d, front, 'ring', 'Raised collar', 9, {
    x: 0,
    y: 43,
    ...round(46),
    size: 1.5,
    rim: 'top',
  })
  hole(d, on(d, ring, 'top'), 'passage', 'Shaft opening', [0, 43], 28, 'bore', 36, 3)
  for (const sign of [-1, 1]) {
    const side = sign < 0 ? 'Left' : 'Right'
    hole(d, on(d, baseplate, 'top'), 'seat' + side, side + ' countersink', [sign * 38, -24], 8, 'sink', 16)
    hole(d, front, 'fix' + side, side + ' through hole', [sign * 37, 59], 8)
  }
  await save(d, '02-Angle-bracket')
}
{
  const d = doc('Pocket enclosure')
  const tub = root(d, 'tray', 'Open tray', {
    w: 116,
    d: 74,
    h: 34,
    radius: 11,
    size: 1.2,
    rim: 'bottom',
    finish: 'fillet',
    shell: { wall: 3, open: 'top' },
    color: '#80b6ba',
  })
  const floor = on(d, { id: 'tray~wall' }, 'bottom')
  for (const [i, [x, y]] of [
    [-44, -24],
    [44, -24],
    [44, 24],
    [-44, 24],
  ].entries()) {
    const post = sketch(d, floor, 'post' + i, 'Standoff ' + (i + 1), 13, {
      x,
      y,
      ...round(10),
      size: 0.6,
      rim: 'top',
    })
    hole(d, on(d, post, 'top'), 'bore' + i, 'Blind hole ' + (i + 1), [x, y], 4, 'plain', 8, 2, 11)
  }
  const front = on(d, tub, '-y')
  sketch(d, front, 'port', 'Connector opening', -6, { x: -24, y: 17, w: 28, d: 12, radius: 3 })
  sketch(d, front, 'jack', 'Round opening', -6, { x: 6, y: 17, ...round(12) })
  for (const [i, x] of [21, 27, 33, 39].entries())
    sketch(d, front, 'vent' + i, 'Front vent ' + (i + 1), -6, { x, y: 17, w: 3, d: 16, radius: 1.5 })
  const side = on(d, tub, '+x')
  for (const [i, x] of [-16, -8, 0, 8, 16].entries())
    sketch(d, side, 'slot' + i, 'Side vent ' + (i + 1), -6, { x, y: 17, w: 4, d: 19, radius: 2 })
  await save(d, '03-Enclosure')
}
