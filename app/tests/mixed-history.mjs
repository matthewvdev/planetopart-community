// Independent reference volumes for axis-aligned CSG. Integrate the rectangular
// cells between all input face coordinates. Exercise editing and copying two-step
// combinations of 3 boxes against this result, then re-open a subset through STEP.
import assert from 'node:assert/strict'
import { base, sample, readDrawing, expand } from '../src/model.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { solidExport } from '../src/print.ts'
import { checkedOperation } from '../src/bodyOperations.ts'
import { transformBodies } from '../src/transform.ts'
import { exportSTEP } from '../src/step.ts'
import { importSTEP, measureVolume } from 'replicad'
await initKernel()
let seed = 125000
const random = (n) => {
  seed = (seed * 16807) % 2147483647
  return seed % n
}
const block = (id) => ({
  ...base,
  id,
  body: id,
  name: id,
  x: random(12),
  y: random(12),
  z: random(12),
  w: random(16) + 6,
  d: random(16) + 6,
  h: random(16) + 6,
  size: 0,
  radius: 0,
})
const op = (how, a, b) => (how === 'join' ? a || b : how === 'cut' ? a && !b : a && b)
function integrated([a, b, c], how, then) {
  const coords = (axis) =>
    [
      ...new Set(
        [a, b, c].flatMap((f) =>
          axis === 2
            ? [f.z, f.z + f.h]
            : axis
              ? [f.y - f.d / 2, f.y + f.d / 2]
              : [f.x - f.w / 2, f.x + f.w / 2],
        ),
      ),
    ].sort((a, b) => a - b)
  const xs = coords(0),
    ys = coords(1),
    zs = coords(2)
  let solid = 0,
    first = 0
  for (let i = 1; i < xs.length; i++)
    for (let j = 1; j < ys.length; j++)
      for (let k = 1; k < zs.length; k++) {
        const inside = (f) =>
          Math.abs(xs[i] + xs[i - 1] - f.x * 2) < f.w &&
          Math.abs(ys[j] + ys[j - 1] - f.y * 2) < f.d &&
          zs[k - 1] >= f.z &&
          zs[k] <= f.z + f.h
        const local = op(how, inside(a), inside(b))
        const v = (xs[i] - xs[i - 1]) * (ys[j] - ys[j - 1]) * (zs[k] - zs[k - 1])
        if (local) first += v
        if (op(then, local, inside(c))) solid += v
      }
  return { solid, first }
}
const choices = ['join', 'cut', 'intersect']
let total = 0,
  guarded = 0,
  changed = 0,
  step = 0
const make = (d) => readDrawing(JSON.parse(JSON.stringify(d)))
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-4, a + ' vs ' + b)
for (let iter = 0; iter < 225; iter++) {
  const features = ['a', 'b', 'c'].map(block)
  const how = choices[iter % 3],
    then = choices[Math.floor(iter / 3) % 3]
  const doc = {
    ...sample(),
    selected: 'a',
    features,
    combines: [
      { id: 'first', a: 'a', b: 'b', op: how },
      { id: 'last', a: 'a', b: 'c', op: then },
    ],
  }
  const { solid, first } = integrated(features, how, then)
  if (!first || !solid) continue
  const loaded = make(doc),
    result = buildSolids(expand(loaded.features), loaded.combines)
  assert.equal(result.length, 1)
  close(result[0].volume, solid)
  total++
  const shift = transformBodies(loaded, [features[0]], { by: [120, 30, 10], angle: 90, copy: true })
  const clone = make({ ...loaded, ...shift })
  const single = solidExport(clone, clone.selected)
  assert.equal(single.features.length, 3)
  assert.equal(single.combines.length, 2)
  close(buildSolids(expand(single.features), single.combines)[0].volume, solid)
  const alt = choices[(iter + 1) % 3]
  const expected = integrated(features, alt, then)
  if (!expected.first || !expected.solid) {
    assert.throws(() => checkedOperation(loaded, { ...loaded.combines[0], op: alt }))
    guarded++
  } else {
    const next = make({ ...loaded, ...checkedOperation(loaded, { ...loaded.combines[0], op: alt }) })
    close(buildSolids(expand(next.features), next.combines)[0].volume, expected.solid)
    changed++
  }
  if (iter % 16 === 0) {
    const shape = await importSTEP(await exportSTEP(single.features, single.combines))
    try {
      close(measureVolume(shape), solid)
    } finally {
      shape.delete()
    }
    step++
  }
}
console.log({ total, guarded, changed, step })
