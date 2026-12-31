import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { importSTEP as readShape, measureVolume } from 'replicad'
import { exportSTEP } from '../src/step.ts'
import { initKernel, buildSolids, exportSTL } from '../src/kernel.ts'
import { base, readDrawing, type Feature } from '../src/model.ts'
import { openFile, openFiles, appendDrawing, exportProject } from '../src/files.ts'
import { beginEdges } from '../src/edgeFinish.ts'
const block: Feature = {
  ...base,
  id: 'a',
  body: 'a',
  w: 16,
  d: 14,
  h: 6,
  size: 0,
  radius: 0,
  x: -24,
  y: 12,
  z: 42,
}
const pin: Feature = { ...block, id: 'b', body: 'b', shape: 'circle', x: 33, y: -14, z: 10, w: 8, d: 8, h: 27 }
const stud: Feature = { ...block, id: 'c', body: 'c', x: 58, y: 16, z: 33, w: 4, d: 4, h: 12 }
const components = [block, pin, stud]
let assembly: File
const near = (a: number, b: number, eps = 1e-5) => assert.ok(Math.abs(a - b) < eps, a + ' != ' + b)
const check = async (file: Blob, ref: Feature[]) => {
  const m = await readShape(file)
  const members = m.solids
  try {
    assert.equal(members.length, ref.length)
    for (const [i, s] of members.entries()) {
      const f = ref[i]
      near(measureVolume(s), (f.shape === 'circle' ? Math.PI / 4 : 1) * f.w * f.d * f.h)
      const box = s.boundingBox
      const limits = box.bounds.flat()
      box.delete()
      const xyz = [f.x - f.w / 2, f.y - f.d / 2, f.z, f.x + f.w / 2, f.y + f.d / 2, f.z + f.h]
      limits.forEach((v, k) => near(v, xyz[k]))
    }
  } finally {
    for (const s of members) s.delete()
    m.delete()
  }
}
before(async () => {
  await initKernel()
  assembly = new File([await exportSTEP(components)], 'Fixture.step')
})
test('Multisolid STEP keeps the model coordinates, splits into items and writes original geometry only once', async () => {
  const result = await openFile(assembly)
  assert.equal(result.name, 'Fixture')
  assert.deepEqual(
    result.features.map((f) => f.sourcePart),
    [0, 1, 2],
  )
  assert.equal(new Set(result.features.map((f) => f.id)).size, 3)
  assert.equal(new Set(result.features.map((f) => f.sourceSTEP)).size, 1)
  assert.equal(buildSolids(result.features).length, 3)
  const backup = exportProject(result)
  const data = JSON.parse(await backup.text())
  assert.equal(data.geometryEncoding, 1)
  assert.deepEqual(data.features[2].sourceSTEP, { reuse: 0 })
  const restored = await openFile(new File([backup], 'Fixture.planetopart'))
  await check(await exportSTEP(restored.features), components)
  const savedNew = restored.features.slice(1).map((f) => ({ ...f, x: f.x + 12, z: f.z - 2 }))
  await check(
    await exportSTEP(savedNew),
    components.slice(1).map((f) => ({ ...f, x: f.x + 12, z: f.z - 2 })),
  )
})
test('Individual solids can be selected for edge editing or independent STEP export after insertion', async () => {
  const source = await openFile(assembly)
  const target = await openFile(assembly, undefined, { separate: false })
  assert.equal(target.features.length, 1)
  assert.equal(target.features[0].sourcePart, undefined)
  await check(await exportSTEP(target.features), components)
  const merged = { ...target, ...appendDrawing(target, source) }
  const item = merged.features[2]
  assert.equal(item.sourcePart, 1)
  await check(await exportSTEP([item]), [pin])
  const draft = await beginEdges(merged, item, { mode: 'fillet' })
  try {
    near(draft.preview.w, pin.w)
    near(draft.preview.h, pin.h)
    assert.equal(draft.sources.size, 1)
    assert.ok(draft.model.edges.length >= 2)
  } finally {
    draft.model.dispose()
  }
})
test('Group centering translates the full set once instead of moving each piece to the origin', async () => {
  const files = await Promise.all(components.map(async (f) => new File([await exportSTEP([f])], f.id + '.stp')))
  const updates: string[] = []
  const normal = await openFiles(files, {}, undefined, (s) => updates.push(s))
  assert.equal(updates.length, 3)
  await check(await exportSTEP(normal.features), components)
  const shifted = components.map((f) => ({ ...f, x: f.x - 14, y: f.y - 0.5, z: f.z - 10 }))
  for (const input of [[assembly], files]) {
    const d = await openFiles(input, { keepPosition: false })
    await check(await exportSTEP(d.features), shifted)
  }
  const mixed = await openFiles([files[1], new File([exportSTL(buildSolids([block]))], 'block.stl')])
  assert.equal(mixed.features.length, 2)
  near(mixed.features[1].x, block.x)
  near(mixed.features[1].z, block.z)
})
test('Invalid sets and malformed member references fail before they can replace an open design', async () => {
  await assert.rejects(openFiles([]), /at least one/)
  await assert.rejects(openFiles([assembly, new File(['{}'], 'file.planetopart')]), /separately/)
  await assert.rejects(openFiles([assembly, new File(['bad'], 'broken.stl')]), /incomplete/)
  const source = await openFile(assembly)
  for (const n of [-1, 1.2, 500]) {
    assert.throws(() => readDrawing({ ...source, features: [{ ...source.features[0], sourcePart: n }] }))
  }
  await assert.rejects(exportSTEP([{ ...source.features[0], sourcePart: 20 }]), /Cannot find this part/i)
})
