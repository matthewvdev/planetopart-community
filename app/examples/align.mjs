// Regenerate the placed example from the separate parts using the editor's
// own rim selection and alignment. All values are in millimeters or degrees.
import { readFileSync, writeFileSync } from 'node:fs'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { expand, readDrawing } from '../src/model.ts'
import { edgeSeed } from '../src/edgePick.ts'
import { alignRim, nativeReference, planAlignment, alignmentDefaults } from '../src/alignFaces.ts'
import { attachedChanges } from '../src/attachments.ts'
import { interference } from '../src/interference.ts'
import { toWorld } from '../src/planes.ts'
import assert from 'node:assert/strict'

await initKernel()
const doc = readDrawing(JSON.parse(readFileSync('examples/files/04-Guide.planetopart', 'utf8')))
const parts = buildSolids(expand(doc.features), doc.combines)
const bore = doc.features.find((f) => f.name === 'Hole 1')
const pin = doc.features.find((f) => f.name === 'Gauge stem')
function rim(f) {
  const target = toWorld(f.plane, [f.x, f.y, f.z + f.h])
  const m = parts.find((p) => p.id === f.body)
  for (let i = 0; i < m.edges.length; i += 6) {
    // Only examine edges close to the desired circle.
    const error = Math.abs(Math.hypot(...target.map((v, k) => m.edges[i + k] - v)) - f.w / 2)
    if (error > 0.001) continue
    const seed = edgeSeed({ mesh: m, index: i / 6, t: 0.5, depth: 0, x: 0, y: 0, distance: 0 })
    if (!seed?.diameter || Math.abs(seed.diameter - f.w) > 0.001) continue
    const ref = alignRim(m, seed)
    if (!ref || Math.hypot(...target.map((v, k) => ref.center[k] - v)) > 0.001) continue
    const exact = nativeReference(doc, ref)
    assert.deepEqual(exact.center, target)
    return exact
  }
  throw Error('No rim found for ' + f.name)
}
const moving = rim(pin),
  fixed = rim(bore)
const place = async (gap) => {
  const { delta } = planAlignment(doc, { ...alignmentDefaults, moving, fixed, gap, spin: 30 })
  const placed = readDrawing({
    ...doc,
    ...attachedChanges(doc, delta),
    name: 'Seated pin',
    id: 'example05',
    selected: '',
  })
  const report = await interference(placed.features, placed.combines, 0.15)
  const c = report.results[0]
  console.log(gap, c.kind, c.gap ?? c.volume)
  return { placed, c }
}
const { placed, c } = await place(-36)
assert.equal(c.kind, 'contact')
const apart = await place(-35.75)
assert.ok(Math.abs(apart.c.gap - 0.1) < 0.000001)
assert.ok(Math.abs((await place(-36.5)).c.volume - 50.563933) < 0.00001)
writeFileSync('examples/files/05-Assembled.planetopart', JSON.stringify({...placed,id:'example05',modified:0}, null, 2) + '\n')
