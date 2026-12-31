import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { gzipSync } from 'node:zlib'
import { compileRecipe, type Recipe, type InputFeature } from '../src/agent/recipe.ts'
import { draftHash, parseDraft, readRecipeFile, recipeText } from '../src/agent/transfer.ts'
import { starters, startersV1 } from '../src/agent/templates.ts'
import { reviewRecipe } from '../src/agent/review.ts'
import { measurements, recipeFromBodies } from '../src/agent/share.ts'
import { regenerate } from '../src/regenerate.ts'
import { expand, readDrawing, type Drawing } from '../src/model.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { exportSTEP, importSTEP } from '../src/step.ts'
import { projectBlob, unpackDrawing } from '../src/projectIO.ts'

await initKernel()
const example = (id: string) => structuredClone(starters.find((s) => s.id === id)!.model)
const block: InputFeature = { id: 'box', name: 'Plate', shape: 'box', width: 20, depth: 30, height: 5 }
const model = (...features: InputFeature[]): Recipe => ({ name: 'Test body', features })
const change = (doc: Drawing, name: string, formula: string) => {
  const parameters = structuredClone(doc.parameters!)
  parameters.variables.find((v) => v.name === name)!.formula = formula
  return { ...doc, ...regenerate(doc, parameters) }
}
const features = (doc: Drawing) => Object.fromEntries(doc.features.map((f) => [f.id, f]))

for (const s of starters) {
  test(s.title + ' opens from its fragment, saves natively and preserves separate parts', async () => {
    const p = compileRecipe(s.model)
    const hash = await draftHash(p)
    assert.match(hash, /^#draft=1e\.[a-z0-9_-]+\.[a-zA-Z0-9_-]+$/)
    assert.deepEqual((await parseDraft('https://editor.example/' + hash)).recipe, p.recipe)
    const review = await reviewRecipe(s.model)
    const { doc, meshes, size, checked, notices } = review
    assert.equal(meshes.length, p.bodies)
    assert.equal(checked, (p.bodies * (p.bodies - 1)) / 2)
    assert.deepEqual(
      notices.filter((n) => !n.includes('meshes')),
      [],
    )
    assert.ok(size.every((n) => Number.isFinite(n) && n > 0))
    const restored = readDrawing(unpackDrawing(JSON.parse(await projectBlob(doc).text())))
    assert.equal(restored.features.length, s.model.features.length)
    const solids = buildSolids(expand(restored.features))
    assert.deepEqual(
      solids.map((m) => m.id),
      meshes.map((m) => m.id),
    )
    assert.deepEqual(
      solids.map((m) => m.volume),
      meshes.map((m) => m.volume),
    )
    const ids = solids.map((m) => m.id)
    if (s.id === 'pebble') {
      assert.ok(restored.features[0].sculpted)
      assert.throws(() => recipeFromBodies(restored, ids), /measurements/i)
      const control = recipeFromBodies(restored, ['control'])
      assert.deepEqual(
        control.features.map((f) => f.id),
        ['control'],
      )
    } else {
      const roundtrip = recipeFromBodies(restored, ids)
      const rebuilt = await reviewRecipe(roundtrip)
      assert.equal(rebuilt.meshes.length, ids.length)
      assert.ok(Math.abs(rebuilt.volume - review.volume) < 0.05)
      const exact = await importSTEP(await exportSTEP(expand(restored.features)))
      assert.equal(exact.bounds.length, p.bodies)
    }
  })
}
test('the shared shaft constraint regenerates both bores and translates the dial and inlay with the plate', async () => {
  const { doc } = await reviewRecipe(example('dial'))
  const before = features(doc)
  const after = features(change(change(doc, 'Shaft', '36 mm'), 'Plate', '11 mm'))
  assert.equal(before.fit.w, 30.5)
  assert.equal(after.fit.w, 36.5)
  assert.equal(after.socket.w, 36.5)
  assert.equal(after.stem.w, 36)
  for (const id of ['knob', 'ring', 'mark', 'index'])
    assert.ok(Math.abs(after[id].z - before[id].z - 3) < 1e-5, id)
})
test('width drives symmetric cup placement and calibrated wall offset when the project is reopened', async () => {
  const { doc } = await reviewRecipe(example('tray'))
  const after = features(change(change(readDrawing(doc), 'Inside', '57 mm'), 'Wall', '3 mm'))
  assert.equal(after.tray.w, 133.8)
  assert.equal(after.left.x, -31.8)
  assert.equal(after.right.x, 31.8)
  assert.equal(after.right.z, 3)
  assert.equal(after.left.shell?.wall, 3)
  assert.ok(Math.abs(after.right.x - after.left.x - after.left.w - 0.6) < 1e-5)
})
test('a shared selection only contains selected features and transitively required formulas', async () => {
  const { doc, meshes } = await reviewRecipe(example('dial'))
  doc.name = 'Unrelated private project'
  doc.parameters!.variables.push({ name: 'Secret', formula: '65 mm' })
  doc.features.push({ ...doc.features[0], id: 'unseen', body: 'unseen', name: 'Hidden test', hidden: true })
  const recipe = recipeFromBodies(doc, ['ring'])
  assert.equal(recipe.features.length, 2)
  assert.deepEqual(
    recipe.variables!.map((v) => v.name),
    ['Shaft', 'Gap', 'Bore'],
  )
  assert.equal(recipe.features[0].z, 8)
  assert.equal(recipe.features[0].onTopOf, undefined)
  const subset = recipeFromBodies(doc, ['base', 'ring'])
  assert.doesNotMatch(JSON.stringify(subset), /private|secret|hidden|dial|inlaid/i)
  assert.throws(() => recipeFromBodies(doc, ['unseen']))
  const brief = measurements(meshes, new Map([['stem', 'Spindle']]))
  assert.deepEqual(
    brief.bodies.map((m) => m.name),
    ['Spindle'],
  )
  assert.doesNotMatch(JSON.stringify(brief), /Shaft|formulas?|features|positions|id"/)
})
test('a custom profile keeps a closed editable sketch, with optional revolve', async () => {
  const points: [[number, number], ...[number, number][]] = [
    [0, 0],
    [12, 0],
    [12, 3],
    [6, 9],
    [0, 9],
    [0, 0],
  ]
  const profile: InputFeature = { id: 'cam', name: 'Shaped cam', shape: 'profile', height: 5, points }
  const result = await reviewRecipe(model(profile))
  assert.equal(result.doc.features[0].points?.length, 5)
  assert.deepEqual(result.size, [12, 9, 5])
  assert.ok(Math.abs(result.volume - 450) < 0.01)
  const { height, ...outline } = profile
  const turned = await reviewRecipe(model({ ...outline, revolve: { offset: 3, angle: 240 } }))
  assert.equal(turned.doc.features[0].revolve?.angle, 240)
  assert.ok(turned.volume > result.volume)
  assert.throws(() =>
    compileRecipe(
      model({
        ...profile,
        points: [
          [0, 0],
          [1, 1],
          [0, 1],
          [1, 0],
        ],
      }),
    ),
  )
})
test('geometry review catches vanishing solids, missed cuts, loose pieces and overlapping bodies', async () => {
  await assert.rejects(
    reviewRecipe(model(block, { id: 'remove', name: 'Cut', shape: 'hole', body: 'box', diameter: 100 })),
    /solid left|empty/i,
  )
  const failed = await reviewRecipe(
    model(block, { id: 'miss', name: 'Cut', shape: 'hole', body: 'box', x: 120, diameter: 3 }),
  )
  assert.match(failed.notices.join(' '), /miss/i)
  const loose = await reviewRecipe(model(block, { ...block, op: 'join', body: 'box', id: 'tab', x: 90 }))
  assert.match(loose.notices.join(' '), /disconnect/i)
  const overlap = await reviewRecipe(model(block, { ...block, id: 'two', x: 10 }))
  assert.match(overlap.notices.join(' '), /overlap by 1500/)
})
test('invalid targets, expressions, keys, dimensions and over-budget geometry stop before the kernel', () => {
  const shape = example('pebble').features[0]
  for (const input of [
    { ...model(block), units: 'in' },
    { ...model(block), code: 'fetch()' },
    JSON.parse('{"__proto__":{},"name":"Bad","features":[]}'),
    model(block, block),
    model({ ...block, id: 'constructor' }),
    model({ ...block, name: '<a>' }),
    model({ ...block, width: Infinity }),
    model({ ...block, width: '(quantity + 3) / 2' }),
    model({ ...block, height: '1 / 0' }),
    model({ ...block, depth: 0 }),
    model({ ...block, wall: 18 }),
    model({ ...block, x: 12000 }),
    model({ ...block, op: 'cut', body: 'later' }),
    model({ ...block, onTopOf: 'nobody' }),
    model({ ...block, through: true }),
    model(block, {
      id: 'bad',
      name: 'Hole',
      shape: 'hole',
      diameter: 9,
      body: 'box',
      recess: { kind: 'counterbore', diameter: 5, depth: 2 },
    }),
    model({
      id: 'l',
      shape: 'loft',
      name: 'Bad',
      sections: [
        { z: 0, diameter: 5 },
        { z: 0, diameter: 6 },
      ],
    }),
    model({ ...shape, strokes: [{ mode: 'raise', direction: [0, 0, 0], radius: 10 }] }),
    model({ ...shape, strokes: [{ mode: 'grab', direction: [1, 0, 0], radius: 12 }] }),
    model({
      ...shape,
      strokes: Array(12).fill({ mode: 'raise', direction: [0, 0, 1], radius: 10, repeat: 10 }),
    }),
    model(...Array.from({ length: 33 }, (_, i) => ({ ...block, id: 'root' + i }))),
    {
      ...model(block),
      variables: [
        { name: 'Alpha', formula: 'Beta' },
        { name: 'Beta', formula: 'Alpha' },
      ],
    },
  ])
    assert.throws(() => compileRecipe(input), JSON.stringify(input).slice(0, 170))
})
test('link transport rejects invalid, truncated, excessive and compressed oversized inputs', async () => {
  const hash = await draftHash(compileRecipe(example('tray')))
  const huge = gzipSync(' '.repeat(40000) + JSON.stringify(model(block))).toString('base64url')
  for (const text of [
    'https://invalid.example/',
    hash.slice(0, -4),
    '#draft=1z.' + huge,
    '#draft=1j.Iw',
    'x'.repeat(52000),
    '#draft=2z.nonexistent',
    'https://example.com/?x=1',
  ])
    await assert.rejects(parseDraft(text))
  const plain = Buffer.from(JSON.stringify(model(block))).toString('base64url')
  assert.equal((await parseDraft('#draft=1j.' + plain)).bodies, 1)
})

test('compact starter links are stable, carry changed formulas and fall back to the full custom recipe', async () => {
  const baseline = JSON.parse(readFileSync(new URL('./fixtures/starters-v1.json', import.meta.url), 'utf8'))
  assert.deepEqual(
    startersV1.map(({ id, model }) => ({ id, model })),
    baseline,
  )
  for (const { id, model } of baseline) {
    const link = await draftHash(compileRecipe(model))
    assert.equal(link, '#draft=1e.' + id + '.W10')
    assert.deepEqual((await parseDraft(link)).recipe, model)
  }
  const dial = example('dial')
  dial.variables![0].formula = '36 mm'
  dial.variables![2].formula = '10 mm'
  const short = await draftHash(compileRecipe(dial))
  assert.ok(short.length < 80)
  assert.deepEqual((await parseDraft(short)).recipe, dial)
  assert.equal((await parseDraft(short)).values.get('bore'), 36.5)
  assert.equal((await parseDraft('#draft=1e.dial.W10')).values.get('shaft'), 30)
  dial.features[0].color = '#7743cc'
  const full = await draftHash(compileRecipe(dial))
  assert.match(full, /^#draft=1[jz]\./)
  assert.deepEqual((await parseDraft(full)).recipe, dial)
  const bad = (changes: unknown) =>
    '#draft=1e.dial.' + Buffer.from(JSON.stringify(changes)).toString('base64url')
  for (const invalid of [
    short.slice(0, -3),
    '#draft=1e.missing.W10',
    '#draft=1e.dial.',
    bad([
      [0, '32'],
      [0, '31'],
    ]),
    bad([['0', '25']]),
    bad([[5, '25']]),
    bad([-1]),
    bad([[1, 'notAVariable']]),
  ]) {
    await assert.rejects(parseDraft(invalid))
  }
})
test('the editable loft follows the stem after importing, changing Rise and reopening the lamp', async () => {
  const { doc } = await reviewRecipe(example('lamp'))
  const edited = readDrawing(change(readDrawing(doc), 'Rise', '62 mm'))
  const before = features(doc),
    after = features(edited)
  assert.equal(after.stem.h, 62)
  assert.equal(after.shade.z - before.shade.z, 14)
  assert.deepEqual(after.shade.loft, before.shade.loft)
  assert.equal(buildSolids(expand(edited.features)).length, 3)
})

test('local JSON review accepts a recipe or a tool input envelope and validates before use', async () => {
  const original = example('flange')
  const text = recipeText(original)
  assert.deepEqual(await readRecipeFile(new Blob([text])), original)
  const envelope = JSON.stringify({ model: original })
  assert.deepEqual((await parseDraft(envelope)).recipe, original)
  assert.deepEqual(await readRecipeFile(new Blob([envelope])), original)
  for (const data of [
    'not JSON',
    JSON.stringify({ model: original, url: 'https://invalid.example/' }),
    ' '.repeat(256 * 1024 + 1),
    JSON.stringify({ model: { ...original, code: 'eval()' } }),
  ])
    await assert.rejects(readRecipeFile(new Blob([data])))
})

import { formulaChoices, variablePatch, testVariables } from '../src/agent/variableRevision.ts'

test('formula handoff preserves manual edits and rebuilds related local bodies even when only one was shared', async () => {
  const sample = example('dial')
  const doc = (
    await reviewRecipe({
      ...sample,
      name: 'Original with extra features',
      features: [...sample.features, { ...block, name: 'Keep this part', x: 140, color: '#dbfae7' }],
    })
  ).doc
  const copy = structuredClone(doc)
  const partial = recipeFromBodies(doc, ['ring'])
  const agent = compileRecipe({
    ...partial,
    name: 'Never take this project name',
    variables: partial.variables!.map((v) =>
      v.name === 'Shaft'
        ? { name: 'shaft', formula: '36 mm' }
        : v.name === 'Gap'
          ? { name: 'Gap', formula: '1 mm' }
          : v,
    ),
  })
  const offers = formulaChoices(doc, agent.doc)
  assert.equal(offers.length, 2)
  assert.deepEqual(offers[0], { name: 'Shaft', prior: '30 mm', formula: '36 mm' })
  const pick = offers.slice(0, 1)
  const { preview, comparison } = testVariables(doc, pick)
  assert.equal(preview.meshes.length, 5)
  assert.equal(comparison.bodies.length, 3)
  assert.deepEqual(
    comparison.variables.map((v) => v.name),
    ['Shaft', 'Bore'],
  )
  const patch = variablePatch(doc, pick)
  const result = readDrawing({ ...doc, ...patch })
  assert.equal(result.name, doc.name)
  assert.deepEqual(result.features.at(-1), doc.features.at(-1))
  assert.deepEqual(result.parameters!.links, doc.parameters!.links)
  assert.equal(result.features.find((f) => f.id === 'socket')!.w, 36.5)
  assert.equal(result.features.find((f) => f.id === 'fit')!.w, 36.5)
  assert.equal(result.parameters!.variables[1].formula, '0.25 mm')
  assert.deepEqual(doc, copy)
})
test('rejects unsupported or destructive formula changes without modifying the project', async () => {
  const doc = (await reviewRecipe(example('dial'))).doc
  const original = structuredClone(doc)
  const edit = { name: 'Shaft', formula: '36 mm' }
  for (const request of [
    [],
    [edit, edit],
    [{ ...edit, name: 'NotMine' }],
    [{ ...edit, formula: 'AgentOnly + 1' }],
    [{ ...edit, formula: 'Bore + 0.1' }],
    [{ ...edit, formula: '-1 mm' }],
    [{ name: 'Bore', formula: '250 mm' }],
  ]) {
    assert.throws(() => testVariables(doc, request))
    assert.deepEqual(doc, original)
  }
  assert.equal(formulaChoices(doc, doc).length, 0)
})
