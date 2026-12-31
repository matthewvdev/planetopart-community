import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { base, sample, expand, readDrawing, type Feature, type SolidMesh } from '../src/model.ts'
import {
  dragAmount,
  finishKind,
  matchEdge,
  edgeLength,
  nearestVisible,
  edgeSeed,
  type Projection,
  type ProjectedHit,
} from '../src/edgePick.ts'
import { edgeGroups, exactSeed } from '../src/edgeGroups.ts'
import { beginEdges, edgeResult, commitEdges } from '../src/edgeFinish.ts'
import { exportSTEP } from '../src/step.ts'
import { importSTEP, measureVolume } from 'replicad'
await initKernel()
const block: Feature = { ...base, w: 85, d: 70, h: 30, size: 0, radius: 0 }
const close = (actual: number, want: number, tol = 0.001) =>
  assert.ok(Math.abs(actual - want) < tol, actual + ' vs ' + want)
const seed = (mesh: SolidMesh, index: number, t = 0.5) =>
  edgeSeed({ mesh, index, t, distance: 0, x: 0, y: 0, depth: 0 })!
test('drag crosses zero and applies fine control without reversing on a close zoom', () => {
  assert.equal(finishKind(dragAmount(0, 22, 4)), 'fillet')
  assert.equal(finishKind(dragAmount(0, -22, 4)), 'chamfer')
  close(dragAmount(2, -22, 4), 0)
  close(dragAmount(2, -33, 4), -1)
  close(dragAmount(-2, 33, 4), 1)
  close(dragAmount(0, 22, 4, true), 0.2)
  close(dragAmount(0, 100, 20), 2)
  close(dragAmount(0, 100, 20, true), 0.2)
  assert.equal(dragAmount(0, 1e10, 1), 10000)
})
test('projected picking respects scale, edge ends, visibility and foreground depth', () => {
  const [m] = buildSolids([block])
  const projection: Projection = { x: [4, 0, 0], y: [0, -4, 0], z: [0, 0, -1], cx: 300, cy: 200 }
  const pick = (x: number, y: number, ok: (h: ProjectedHit) => boolean = () => true) =>
    nearestVisible([m], projection, x, y, 5, ok)
  const hit = pick(300, 56)
  assert.ok(hit)
  close(hit.depth, -30)
  close(hit.distance, 4)
  close(hit.t, 0.5)
  const rear = pick(300, 56, (h) => h.depth > -20)
  assert.ok(rear)
  close(rear.depth, 0)
  assert.equal(pick(300, 54), undefined)
  assert.equal(
    pick(300, 60, () => false),
    undefined,
  )
  assert.equal(pick(474, 56), undefined)
  assert.ok(pick(473, 56))
  const chosen = edgeSeed(hit)!
  assert.deepEqual(chosen.point, [0, 35, 30])
  close(chosen.length, 85)
  const wrongDir = { key: 'wrong', points: [0, 30, 30, 0, 40, 30] }
  const further = { key: 'further', points: [-20, 35, 30.01, 20, 35, 30.01] }
  const right = { key: 'right', points: [20, 35, 30, -20, 35, 30] }
  assert.equal(matchEdge(chosen, [wrongDir, further, right]), right)
  assert.equal(matchEdge(chosen, [wrongDir]), undefined)
})
test('select any displayed box edge, both face loops, parallel edges and true volume after a group round', async () => {
  const doc = { ...sample(), features: [block], selected: block.id }
  const m = buildSolids([block])[0]
  const draft = await beginEdges(doc, block, { mode: 'fillet' })
  try {
    const { edges } = draft.model
    const seen = new Set()
    for (let i = 0; i < m.edges.length / 6; i++) {
      const chosen = seed(m, i)
      const edge = matchEdge(chosen, edges)!
      assert.ok(edge.sharp)
      assert.equal(edgeLength(edge), chosen.length)
      seen.add(edge.key)
      const groups = edgeGroups(edges, edge)
      assert.equal(groups.length, 3)
      for (const set of groups) {
        assert.equal(set.edges.length, 4)
        assert.equal(new Set(set.edges).size, 4)
        assert.ok(set.edges.includes(edge))
        for (const e of set.edges) assert.equal(matchEdge(exactSeed(m.id, e), edges), e)
      }
    }
    assert.equal(seen.size, 12)
    const edge = edges.find((e) => edgeLength(e) === 30)!
    const parallel = edgeGroups(edges, edge).find((g) => g.name === 'Parallel')!
    for (const kind of ['fillet', 'chamfer'] as const) {
      const spec = { kind, size: 4, keys: parallel.edges.map((e) => e.key) }
      const result = edgeResult(draft, spec)
      const next = readDrawing({ ...doc, ...commitEdges(doc, draft, spec, result) })
      const model = await importSTEP(await exportSTEP(next.features))
      try {
        close(
          measureVolume(model),
          85 * 70 * 30 - 4 * 30 * 4 ** 2 * (kind === 'fillet' ? 1 - Math.PI / 4 : 0.5),
        )
      } finally {
        model.delete()
      }
    }
  } finally {
    draft.model.dispose()
  }
})
test('similar circular rims distinguish a coplanar group from the reverse side, excluding tangent seams', async () => {
  const doc = sample()
  const [mesh] = buildSolids(expand(doc.features))
  const draft = await beginEdges(doc, doc.features[0], { mode: 'fillet' })
  try {
    const { edges } = draft.model
    const set = edges
      .flatMap((edge) => edgeGroups(edges, edge))
      .find((g) => g.name === 'Same plane & Ø' && g.edges.length === 4)
    assert.ok(set)
    const all = edgeGroups(edges, set.edges[0]).find((g) => g.name === 'Same diameter')!
    assert.equal(all.edges.length, 8)
    assert.ok(set.edges.every((e) => e.sharp && e.key.startsWith('CIRCLE:')))
    assert.ok(edges.some((e) => !e.sharp && !edgeGroups(edges, e).length))
    const picked = new Set()
    for (let i = 0; i < mesh.edges.length / 6; i += 8) {
      const s = seed(mesh, i)
      if (!s) continue
      const match = matchEdge(s, edges)
      assert.ok(match)
      picked.add(match.key)
    }
    assert.ok(set.edges.every((e) => picked.has(e.key)))
    const result = edgeResult(draft, { kind: 'chamfer', size: 0.4, keys: set.edges.map((e) => e.key) })
    assert.ok(buildSolids([result])[0].volume < mesh.volume)
  } finally {
    draft.model.dispose()
  }
})
