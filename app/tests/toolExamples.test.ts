import test from 'node:test'
import assert from 'node:assert/strict'
import { guides, guideFor, relatedTools } from '../src/toolCards.ts'
import { toolSample } from '../src/toolSamples.ts'
import { renderMiniature } from '../src/illustrate.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { sample, expand } from '../src/model.ts'
await initKernel()
test('All tool cards are addressable and cross-references resolve', () => {
  assert.equal(new Set(guides.map((g) => g[1])).size, guides.length)
  for (const card of guides) {
    assert.equal(guideFor(card[1]), card)
    for (const text of card) assert.ok(text.trim().length)
  }
  for (const label of Object.values(relatedTools).flat()) assert.ok(guideFor(label))
  for (const label of ['Plane', 'Advanced finish', 'Round', 'Sweep · path 1', 'Apply face edit'])
    assert.ok(guideFor(label))
  assert.equal(guideFor('unregistered'), undefined)
})
test('All solid illustrations render with no edits to the open CAD project', () => {
  const model = expand(sample().features)
  const live = buildSolids(model)[0]
  const starts = live.positions.slice()
  for (const kind of new Set(guides.map((g) => g[4]))) {
    for (const frame of Object.values(toolSample(kind))) {
      assert.ok(frame.meshes.length, kind)
      assert.ok(
        frame.meshes.every((m) => m.volume > 0 && m.positions.every(Number.isFinite)),
        kind,
      )
      const pixels = renderMiniature(frame.meshes, { ...frame, width: 200, height: 143 })
      assert.ok(
        pixels.some((v, i) => i % 4 === 3 && v === 255),
        kind,
      )
    }
  }
  assert.equal(buildSolids(model)[0], live)
  assert.deepEqual(live.positions, starts)
})
test('The edge slider changes the same reference cube with a real bevel or round', () => {
  for (const kind of ['chamfer', 'fillet'] as const) {
    let volume = Infinity
    for (const step of [0.5, 2, 5, 10]) {
      const { before, after } = toolSample(kind, step)
      assert.ok(before && after)
      assert.equal(Math.round(before.meshes[0].volume), 28 ** 3)
      assert.ok(after.meshes[0].volume < volume && after.meshes[0].volume > 0)
      volume = after.meshes[0].volume
      const pixels = renderMiniature(after.meshes, { ...after, width: 224, height: 160 })
      assert.ok(pixels.some((v, i) => i % 4 === 2 && v > pixels[i - 2] + 80))
    }
  }
  assert.ok(toolSample('fillet').after!.meshes[0].volume > toolSample('chamfer').after!.meshes[0].volume)
})
test('The three boolean examples have the expected volumes', () => {
  const union = toolSample('union'),
    cut = toolSample('subtract'),
    overlap = toolSample('intersect')
  const [target, tool] = cut.before!.meshes
  const shared = overlap.after!.meshes[0].volume
  assert.ok(shared > 0 && shared < tool.volume)
  assert.ok(Math.abs(cut.after!.meshes[0].volume + shared - target.volume) < 0.01)
  assert.ok(Math.abs(union.after!.meshes[0].volume + shared - target.volume - tool.volume) < 0.01)
})
