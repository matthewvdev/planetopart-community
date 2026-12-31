import test from 'node:test'
import assert from 'node:assert/strict'
import { base, readDrawing, type Feature } from '../src/model.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { sectionView, markFace, traceSection, sectionDXF } from '../src/section.ts'
import { importDXF } from '../src/dxf.ts'

await initKernel()
const body: Feature = { ...base, x: 24, y: -7, z: 1, w: 40, d: 30, h: 10, size: 0, radius: 0 }
const exact = (n: number, v: number) => assert.ok(Math.abs(n - v) < 1e-5, n + ' vs ' + v)
test('oblique camera independent section planes, cut faces, mass and trace coordinates', async () => {
  const full = buildSolids([body])
  for (const axis of [0, 1, 2] as const)
    for (const flip of [true, false]) {
      const view = { ...sectionView(full, axis), flip }
      const meshes = buildSolids([body], [], false, view)
      const [mesh] = meshes
      exact(mesh.volume, 6000)
      exact(mesh.section!.area, [300, 400, 1200][axis])
      const marked = new Float32Array(mesh.positions.length / 3)
      markFace(marked, mesh, view)
      assert.ok(marked.filter((p) => p === 2).length >= 6)
      const [s] = traceSection(meshes, view, 0)
      assert.equal(s.plane, ['yz', 'xz', 'xy'][axis])
      assert.deepEqual(
        [s.x, s.y, s.z],
        [
          [-7, 6, 24],
          [24, 6, 7],
          [24, -7, 6],
        ][axis],
      )
      assert.equal(s.shape, 'rect')
      const [dxf] = importDXF(await sectionDXF(meshes).text())
      exact(Math.abs(dxf.rotation) === 90 ? dxf.d : dxf.w, s.w)
      exact(Math.abs(dxf.rotation) === 90 ? dxf.w : dxf.d, s.d)
      exact(dxf.x, s.x)
      exact(dxf.y, s.y)
      assert.equal(buildSolids([body])[0], full[0])
    }
})
test('section through a stepped pocket at the wall boundary uses retained side. DXF and trace preserve holes', async () => {
  const pocket = { ...body, id: 'p', op: 'cut' as const, x: 17, y: -6, z: 5, h: 8, w: 8, d: 6 }
  const fs = [body, pocket]
  const view = { ...sectionView(buildSolids(fs), 2), offset: 5 }
  const lower = buildSolids(fs, [], false, view)
  const upper = buildSolids(fs, [], false, { ...view, flip: true })
  exact(lower[0].volume, 4800)
  exact(upper[0].volume, 6912)
  exact(lower[0].section!.area, 1200)
  exact(upper[0].section!.area, 1152)
  const profiles = traceSection(upper, view, 2)
  assert.equal(profiles.length, 2)
  assert.equal(importDXF(await sectionDXF(upper).text()).length, 2)
  assert.equal(readDrawing({ name: 'Traces', features: [...fs, ...profiles] }).features.length, 4)
  assert.throws(() => traceSection(upper, view, 499))
})
test('section of Boolean result only, flipping halves and restoring the original cached model', () => {
  const fs = [body, { ...body, id: 'other', body: 'other', x: 33, w: 7, d: 5 }]
  const cs = [{ id: 'b', a: body.id, b: 'other', hidden: false, op: 'cut' as const }]
  const whole = buildSolids(fs, cs)
  const view = { ...sectionView(whole, 2), offset: 7.3 }
  const left = buildSolids(fs, cs, false, view),
    right = buildSolids(fs, cs, false, { ...view, flip: true })
  assert.equal(left.length, 1)
  exact(left[0].volume + right[0].volume, whole[0].volume)
  exact(left[0].section!.area, 1165)
  assert.equal(buildSolids(fs, cs)[0], whole[0])
  assert.equal(buildSolids(fs, cs, false, { ...view, offset: -1 }).length, 0)
})
