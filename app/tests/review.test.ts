import test from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync, strFromU8 } from 'fflate'
import { reviewRecipe } from '../src/agent/review.ts'
import { starters } from '../src/agent/templates.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { expand, readDrawing } from '../src/model.ts'
import { projectBlob } from '../src/projectIO.ts'
import { partsCSV, reviewPage, reviewPack, type Report } from '../src/review/packet.ts'
import { snapshot, changesFrom } from '../src/review/snapshot.ts'
import { sectionView } from '../src/section.ts'
import { visibleGeometry } from '../src/visibleGeometry.ts'
import { referenceParts } from '../src/sculpt/draft.ts'
import { gripProgress, gripStep, rememberGrip, workshopCheck, type WorkshopSession } from '../src/workshops.ts'
import { toWorld } from '../src/planes.ts'
import type { Brush } from '../src/sculpt/brush.ts'

await initKernel()
const recipe = (id: string) => structuredClone(starters.find((s) => s.id === id)!.model)
const model = recipe('dial')
const original = await reviewRecipe(model)
const old = snapshot(original.doc, original.meshes)
model.variables![0].formula = '36 mm'
const next = await reviewRecipe(model)
const current = snapshot(next.doc, next.meshes)
const diff = changesFrom(old, current)
const review: Report = {
  current,
  intent: 'Fit a wider shaft',
  ask: 'Can we keep the inlay?',
  includeVariables: false,
  image: '',
  comparison: { name: 'Original', ...diff },
}

test('compare measured bores and formula values, hide unchanged bodies and track added or missing IDs', () => {
  assert.equal(diff.bodies.length, 3)
  assert.ok(!diff.bodies.some((x) => x.name.includes('inlay')))
  assert.match(diff.bodies.find((x) => x.name === 'Mounting plate')!.description, /30\.5 → 36\.5 mm/)
  assert.match(diff.bodies.find((x) => x.name === 'Bearing ring')!.description, /30\.5 → 36\.5 mm/)
  assert.deepEqual(
    diff.variables.map((v) => v.name),
    ['Shaft', 'Bore'],
  )
  const rename = structuredClone(current)
  rename.parts[2].name = 'Handwheel'
  rename.parts[3].id = 'replacement'
  assert.deepEqual(
    changesFrom(current, rename).bodies.map((d) => d.kind),
    ['changed', 'added', 'missing'],
  )
  assert.equal(workshopCheck({ id: 'dial' }, original.doc), false)
  assert.equal(workshopCheck({ id: 'dial' }, next.doc), true)
  const unlinked = structuredClone(next.doc)
  unlinked.parameters!.links = unlinked.parameters!.links.filter((l) => l.target !== 'part:fit:w')
  assert.equal(workshopCheck({ id: 'dial' }, unlinked), false)
})

test('use the full body after a section, never report excluded or hidden bodies', () => {
  const { doc, meshes } = next
  const slice = buildSolids(expand(doc.features), doc.combines, false, sectionView(meshes))
  assert.ok(slice[0].volume < meshes[0].volume)
  const actual = visibleGeometry(doc, new Set(['ring', 'index']))
  const parts = snapshot(doc, actual).parts
  assert.deepEqual(
    parts.map((p) => p.id),
    ['base', 'stem'],
  )
  assert.equal(parts[0].volume, current.parts[0].volume)
  assert.equal(parts[0].count, 3)
  const copy = structuredClone(doc)
  copy.features.find((f) => f.id === 'index')!.hidden = true
  const sample = snapshot(copy, visibleGeometry(copy, new Set()))
  assert.equal(sample.parts.length, 3)
  assert.doesNotMatch(partsCSV(sample), /Inlaid indicator/)
})

test('static reports escape notes, body names, labels and injected spreadsheet formulas', () => {
  const c = structuredClone(current)
  c.name = '<script>untrusted()</script>'
  c.parts[0].name = ' =SUM(1,2)"'
  c.parts[1].name = '+10/2'
  c.parts[2].name = '@field'
  c.parts[3].name = '\t-8+4'
  const csv = partsCSV(c)
  assert.ok(csv.startsWith('\ufeffItem,Body'))
  assert.ok(csv.includes('"\' =SUM(1,2)"""'))
  assert.ok(csv.includes('"\'+10/2"'))
  assert.ok(csv.includes('"\'@field"'))
  assert.ok(csv.includes('"\'\t-8+4"'))
  const text = reviewPage({ ...review, current: c, intent: '<img src="https://example.invalid/"> & "x"' })
  assert.doesNotMatch(text, /<script|<img|Shaft \+ 2|<form|<iframe/i)
  assert.ok(text.includes('&lt;script&gt;'))
  assert.ok(text.includes('&amp; &quot;x&quot;'))
  assert.match(text, /default-src 'none'/)
  assert.throws(() => reviewPage({ ...review, image: 'https://invalid.example/preview.png' }))
})

test('review ZIP shares only the files and formulas expressly selected', async () => {
  const basic = unzipSync(new Uint8Array(await (await reviewPack(review)).arrayBuffer()))
  assert.deepEqual(Object.keys(basic).sort(), ['parts.csv', 'review.html'])
  assert.doesNotMatch(strFromU8(basic['review.html']), /Shaft \+ 2/)
  const withCopy = await reviewPack({ ...review, includeVariables: true }, projectBlob(next.doc))
  const all = unzipSync(new Uint8Array(await withCopy.arrayBuffer()))
  assert.match(strFromU8(all['review.html']), /Shaft \+ 2/)
  assert.equal(readDrawing(JSON.parse(strFromU8(all['design.planetopart']))).features.length, 9)
})

test('speaker progress requires a real paired brush sequence and belongs to the edited mesh only', async () => {
  const { doc } = await reviewRecipe(recipe('pebble'))
  const initial = doc.features[0].mesh
  const session: WorkshopSession = { id: 'pebble' }
  const brush: Brush = { mode: 'raise', mirror: 'off', strength: 0.5, radius: 16 }
  assert.equal(gripStep(0, brush), 0)
  brush.mirror = 'x'
  assert.equal(gripStep(0, { ...brush, mask: 'paint' }), 0)
  assert.equal(gripStep(0, { ...brush, mode: 'smooth' }), 0)
  const first = gripStep(0, brush)
  assert.equal(first, 1)
  const copy = structuredClone(doc)
  const mesh = copy.features[0].mesh!
  mesh.positions[0] += 0.4
  assert.ok(!workshopCheck(session, copy))
  rememberGrip(session, mesh, first)
  assert.equal(gripProgress(session, mesh), 1)
  assert.equal(gripProgress(session, initial), 0)
  assert.ok(!workshopCheck(session, copy))
  rememberGrip(session, mesh, gripStep(first, { ...brush, mode: 'smooth' }))
  assert.ok(workshopCheck(session, copy))
  assert.ok(!workshopCheck(session, doc))
  copy.features.find((f) => f.id === 'control')!.hidden = true
  assert.ok(!workshopCheck(session, copy))
})

test('nearby sculpt references retain their placement across rotated workplanes and exclude hidden parts', async () => {
  const { doc } = await reviewRecipe(recipe('pebble'))
  const f = doc.features[0]
  const refs = referenceParts(doc, f, new Set(['control']))
  assert.deepEqual(
    refs.parts.map((x) => x.mesh.id),
    ['grille'],
  )
  const rotated = { ...f, plane: 'xz' as const, x: 5, y: -7, z: 3, rotation: 90 }
  const frame = referenceParts(doc, rotated, new Set()).frame
  const point = toWorld(rotated.plane, [5 - 3, -7 + 2, 3 + rotated.h / 2 + 4])
  for (let i = 0; i < 3; i++) {
    const transformed = frame[12 + i] + 2 * frame[i] + 3 * frame[4 + i] + 4 * frame[8 + i]
    assert.ok(Math.abs(transformed - point[i]) < 0.00001)
  }
})
