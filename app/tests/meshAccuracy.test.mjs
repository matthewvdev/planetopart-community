import test from 'node:test'
import assert from 'node:assert/strict'
import { loftGeometry } from '../src/step.ts'

const at = (z, d) => ({ shape: 'circle', z, w: d, d, x: 0, y: 0, rotation: 0, radius: 0 })
/** Volume of a closed mesh, and the number of edges that are not shared by two triangles. */
function measure(p) {
  let volume = 0
  const edges = new Map(),
    key = (i) => [p[i], p[i + 1], p[i + 2]].map((v) => Math.round(v * 1e4)).join()
  for (let i = 0; i < p.length; i += 9) {
    volume +=
      (p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7]) -
        p[i + 1] * (p[i + 3] * p[i + 8] - p[i + 5] * p[i + 6]) +
        p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6])) /
      6
    const ks = [key(i), key(i + 3), key(i + 6)]
    ks.forEach((a, j) => {
      const b = ks[(j + 1) % 3]
      edges.set(a + '|' + b, (edges.get(a + '|' + b) ?? 0) + 1)
    })
  }
  let open = 0
  for (const [k, n] of edges) {
    const [a, b] = k.split('|')
    if (edges.get(b + '|' + a) !== n) open++
  }
  return { volume, open, triangles: p.length / 9 }
}
test('smooth shapes of everyday size get a mesh of sensible size', async () => {
  // The volumes come from the same shapes meshed at 0.01 mm.
  for (const [name, sections, volume, most] of [
    ['vase', [at(0, 80), at(75, 120), at(150, 60)], 1287625, 40000],
    ['tall vase', [at(0, 80), at(60, 140), at(130, 90), at(200, 60), at(250, 100)], 2016910, 40000],
    ['bottle', [at(0, 70), at(120, 70), at(160, 30), at(200, 25)], 1024828, 40000],
  ]) {
    const m = measure(await loftGeometry({ sections, ruled: false }))
    assert.equal(m.open, 0, name)
    assert.ok(m.triangles < most, `${name}: ${m.triangles} triangles`)
    assert.ok(Math.abs(m.volume / volume - 1) < 0.001, `${name}: ${m.volume}`)
  }
})
test('a large planter is no longer refused', async () => {
  const m = measure(await loftGeometry({ sections: [at(0, 300), at(150, 400), at(300, 350)], ruled: false }))
  assert.equal(m.open, 0)
  assert.ok(m.triangles < 60000)
})
test('small parts keep the fine mesh', async () => {
  const m = measure(await loftGeometry({ sections: [at(0, 20), at(8, 30), at(16, 24)], ruled: false }))
  assert.ok(m.triangles > 15000, String(m.triangles))
  assert.ok(Math.abs(m.volume - 9484.3) < 1)
})
