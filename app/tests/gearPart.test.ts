import test from 'node:test'
import assert from 'node:assert/strict'
import { getOC, importSTEP, measureVolume } from 'replicad'
import { defaultGear, gearPlan, savedGear, type GearSpec, type GearProfile } from '../src/gearPart.ts'
import { coverageOf, exampleSolids, initKernel } from '../src/kernel.ts'
import { expand, modify, readDrawing, validLoop, type Feature } from '../src/model.ts'
import { projectBlob } from '../src/projectIO.ts'
import { partDesign, canUpdatePart, mechanicalChange } from '../src/mechanical.ts'
import { partFor } from '../src/mechanicalRecords.ts'
import { printMesh } from '../src/printMesh.ts'
import { exportSTL } from '../src/printFile.ts'
import { exportSTEP } from '../src/step.ts'

await initKernel()
const near = (actual: number, expected: number, tol = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tol, actual + ' vs ' + expected)
const area = (g: GearProfile) =>
  g.points.reduce((sum, [x, y], i, points) => {
    const [u, v] = points[(i + 1) % points.length]
    return sum + (x * v - y * u) / 2
  }, 0)
const volume = (g: GearProfile, width: number) => (area(g) - Math.PI * (g.bore / 2) ** 2) * width
const radius = ([x, y]: [number, number]) => Math.hypot(x, y)

test('The pitch circle, tip diameter, root diameter and backlash come from the actual tooth sections', () => {
  for (const spec of [
    defaultGear,
    {
      ...defaultGear,
      teeth: 13,
      driven: 17,
      module: 0.83,
      pressure: 25,
      backlash: 0.2,
      bore: 2.1,
      drivenBore: 3,
    },
    { ...defaultGear, teeth: 31, driven: 67, pressure: 22.5, backlash: 0 },
    { ...defaultGear, teeth: 80, driven: 80, pressure: 25, module: 10, backlash: 4 },
  ]) {
    const { gears, features, distance, ratio } = gearPlan(spec)
    const [a, b] = gears
    near(distance, (a.pitch + b.pitch) / 2)
    near(ratio, spec.driven / spec.teeth)
    near(b.x - a.x, distance)
    near(a.y, b.y)
    for (const [i, g] of gears.entries()) {
      near(g.pitch, spec.module * g.teeth)
      near(g.outer, g.pitch + 2 * spec.module)
      near(g.root, g.pitch - 2.5 * spec.module)
      const radii = g.points.map(radius)
      near(Math.max(...radii), g.outer / 2)
      near(Math.min(...radii), g.root / 2)
      const pitch = g.points.filter((p) => Math.abs(radius(p) - g.pitch / 2) < 1e-9)
      assert.equal(pitch.length, 2 * g.teeth)
      // Arc thickness = half the circular pitch minus this gear's share of play.
      const chord = Math.hypot(pitch[1][0] - pitch[0][0], pitch[1][1] - pitch[0][1])
      near(g.pitch * Math.asin(chord / g.pitch), (Math.PI * spec.module - spec.backlash) / 2)
      // Independently evaluate the involute angle at the addendum.
      const a = (spec.pressure * Math.PI) / 180
      const b = Math.acos((g.pitch * Math.cos(a)) / g.outer)
      const tip = g.points.filter((p) => Math.abs(radius(p) - g.outer / 2) < 1e-9)
      assert.equal(tip.length, 3 * g.teeth)
      const gap = Math.hypot(tip[0][0] - tip[2][0], tip[0][1] - tip[2][1])
      near(Math.asin(gap / g.outer), Math.asin(chord / g.pitch) + Math.tan(a) - a - Math.tan(b) + b)
      const f = features[i * 2],
        bore = features[i * 2 + 1]
      assert.equal(f.shape, 'polygon')
      assert.ok(f.points!.length <= 2048 && validLoop(f.points!))
      assert.equal(bore.body, f.id)
      assert.equal(bore.x, g.x)
      assert.equal(bore.y, g.y)
      for (const [k, [x, y]] of f.points!.entries()) {
        near(x * f.w, g.points[k][0])
        near(y * f.d, g.points[k][1])
      }
    }
  }
})

function posed(gear: GearProfile, angle: number): [number, number][] {
  const c = Math.cos(angle),
    s = Math.sin(angle)
  return gear.points.map(([x, y]) => [gear.x + x * c - y * s, gear.y + x * s + y * c])
}

test('Meshed gears roll without overlap through a tooth cycle, including a 12-tooth pinion and odd counts', () => {
  // Extrusion is constant, so the planar intersection times the face width
  // is the pair's full interference volume. Check both edges of the play.
  for (const [teeth, driven, pressure, backlash] of [
    [12, 80, 20, 0],
    [19, 13, 25, 0],
    [20, 40, 20, 0.15],
    [31, 57, 22.5, 0.3],
    [80, 80, 20, 0],
  ]) {
    const {
      gears: [a, b],
    } = gearPlan({ ...defaultGear, teeth, driven, pressure, backlash })
    const fullVolume = area(a) * defaultGear.width
    for (let k = 0; k <= 32; k++) {
      const turn = (k / 32) * 2 * Math.PI
      const first = posed(a, turn / teeth)
      for (const play of backlash ? [-backlash, 0, backlash] : [0]) {
        const second = posed(b, -turn / driven + play / b.pitch)
        const intersection = coverageOf([first], [second]) * fullVolume
        near(intersection, 0, 1e-7)
      }
    }
    // The test must also see a collision if the driven gear is indexed
    // half a tooth out of phase. This catches missing or undersized teeth.
    assert.ok(coverageOf([a.points], [posed(b, Math.PI / driven)]) > 0)
  }
})

async function reload(features: Feature[]) {
  const doc = { id: 'test', name: 'Spur test', selected: features[0].id, features, modified: 0 }
  return readDrawing(JSON.parse(await projectBlob(doc).text()))
}

test('Two editable gears and coaxial holes survive a project round trip and a height edit', async () => {
  const spec = { ...defaultGear, teeth: 19, driven: 34, module: 1.13, width: 3.75 }
  const { features, gears } = gearPlan(spec)
  const doc = await reload(features)
  const saved = doc.features
  assert.deepEqual(JSON.parse(JSON.stringify(saved)), JSON.parse(JSON.stringify(features)))
  const edited = modify(saved, saved[0].id, { h: 50 })
  const { features: restored } = await reload(edited)
  const meshes = exampleSolids(expand(restored))
  assert.equal(meshes.length, 2)
  for (const [i, mesh] of meshes.entries()) {
    const want = volume(gears[i], i === 0 ? 50 : spec.width)
    near(mesh.volume, want, want * 0.0008)
    const { vertices, triangles } = printMesh(mesh.positions)
    // Closed solid with one through-bore has Euler characteristic zero.
    assert.equal(vertices.length - triangles.length / 6, 0)
    assert.ok(mesh.owners.includes(saved[i * 2 + 1].id))
  }
  const stl = new DataView(await exportSTL(meshes).arrayBuffer())
  assert.equal(stl.byteLength, 84 + 50 * stl.getUint32(80, true))
})

test('Reloading an angled pair keeps the driven body and its bore when the driver bore is removed', async () => {
  const spec = { ...defaultGear, teeth: 19, driven: 34, module: 1.13 }
  const original = partDesign({ kind: 'gear', spec }, 17)
  const driven = original.features[2]
  driven.name = 'Output wheel'
  driven.color = '#289057'
  const doc = readDrawing(JSON.parse(await projectBlob(original).text()))
  const record = partFor(doc)!
  assert.ok(canUpdatePart(doc, record))
  const recipe = { kind: 'gear' as const, spec: { ...spec, teeth: 24, bore: 0 } }
  const patch = mechanicalChange(doc, recipe, record.seats, record.angle, record)
  const next = readDrawing(JSON.parse(await projectBlob({ ...doc, ...patch }).text()))
  const [input, output, cut] = next.features
  assert.equal(next.features.length, 3)
  assert.equal(output.id, driven.id)
  assert.equal(output.name, driven.name)
  assert.equal(output.color, driven.color)
  assert.equal(cut.id, original.features[3].id)
  assert.equal(cut.body, output.id)
  near(Math.hypot(input.x - output.x, input.y - output.y), ((24 + spec.driven) * spec.module) / 2, 1e-6)
  const updated = partFor(next, cut.id)!
  assert.ok(canUpdatePart(next, updated))
  assert.deepEqual(updated.spec, recipe.spec)
  // A separate direct edit must never be overwritten by regeneration.
  const manual = { ...next, features: modify(next.features, cut.id, { w: 6 }) }
  assert.equal(canUpdatePart(manual, updated), false)
  assert.throws(() => mechanicalChange(manual, recipe, updated.seats, updated.angle, updated))
})

test('The minimum module produces one closed gear when both pairing and bore are off', async () => {
  const spec: GearSpec = {
    ...defaultGear,
    pair: false,
    teeth: 12,
    module: 0.25,
    pressure: 25,
    bore: 0,
    backlash: 0.1,
    width: 0.1,
  }
  const { features, distance, gears, ratio } = gearPlan(spec)
  assert.equal(distance, 0)
  assert.equal(ratio, 1)
  assert.equal(features.length, 1)
  assert.equal(gears.length, 1)
  const [mesh] = exampleSolids((await reload(features)).features)
  const { vertices, triangles } = printMesh(mesh.positions)
  assert.equal(vertices.length - triangles.length / 6, 2)
  near(mesh.volume, volume(gears[0], spec.width), 1e-6)
})

test('STEP restores two valid solids with cylindrical bores and the expected section volumes', async () => {
  const spec = { ...defaultGear, teeth: 12, driven: 15 }
  const { features, gears } = gearPlan(spec)
  const file = await exportSTEP(features)
  assert.ok(file.size < 16 * 1024 * 1024)
  assert.match(await file.text(), /CYLINDRICAL_SURFACE/)
  const shape = await importSTEP(file)
  const oc = getOC()
  const check = new oc.BRepCheck_Analyzer(shape.wrapped)
  const solids = shape.solids
  try {
    assert.equal(check.IsValid(), true)
    assert.equal(solids.length, 2)
    const volumes = solids.map((s) => measureVolume(s)).sort((a, b) => a - b)
    for (const [i, g] of gears.entries()) near(volumes[i], volume(g, spec.width), 1e-5)
  } finally {
    solids.forEach((s) => s.delete())
    check.delete()
    shape.delete()
  }
})

test('Invalid gear settings produce actionable errors and cannot become a saved recipe', () => {
  for (const [patch, reason] of [
    [{ pair: 1 }, /pair/],
    [{ teeth: 11 }, /Driver teeth/],
    [{ driven: 80.5 }, /Driven teeth/],
    [{ driven: 81 }, /Driven teeth/],
    [{ width: Infinity }, /width/],
    [{ width: 0.001 }, /width/],
    [{ width: 1.2345 }, /decimal/],
    [{ module: 0.1 }, /Module/],
    [{ module: 0.255 }, /decimal/],
    [{ pressure: NaN }, /angle/],
    [{ pressure: 26 }, /angle/],
    [{ backlash: -0.001 }, /Backlash/],
    [{ backlash: 0.601 }, /Backlash/],
    [{ bore: 27 }, /Driver bore/],
    [{ drivenBore: 56 }, /Driven bore/],
    [{ bore: 0.01 }, /0.1 mm/],
  ] as const) {
    const s = { ...defaultGear, ...patch }
    assert.throws(() => gearPlan(s as GearSpec), reason)
    assert.equal(savedGear(s), undefined)
  }
  assert.equal(savedGear(null), undefined)
  assert.deepEqual(savedGear({ ...defaultGear, extra: 'ignored' }), defaultGear)
})
