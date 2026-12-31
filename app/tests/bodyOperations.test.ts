import test from 'node:test'
import assert from 'node:assert/strict'
import { base, modify, readDrawing, type Combine, type Feature, type Drawing } from '../src/model.ts'
import { checkOrder, checkedOperation, operands } from '../src/bodyOperations.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
await initKernel()
const block = (id: string, x: number): Feature => ({
  ...base,
  id,
  body: id,
  x,
  w: 30,
  d: 30,
  h: 30,
  size: 0,
  radius: 0,
})
const document: Drawing = {
  id: 'demo',
  name: 'Demo',
  features: [block('a', 0), block('b', 15), block('c', 30)],
  selected: 'a',
  modified: 0,
}
const op = (id: string, a: string, b: string, operation: Combine['op'] = 'join'): Combine => ({
  id,
  a,
  b,
  op: operation,
  hidden: false,
})
test('swap earlier operands and update dependent steps without changing source', () => {
  const original = { ...document, combines: [op('1', 'a', 'b'), op('2', 'a', 'c', 'cut')] }
  const edited = checkedOperation(original, op('1', 'b', 'a'))
  assert.equal(edited.combines[1].a, 'b')
  assert.equal(original.combines[1].a, 'a')
  assert.equal(operands(original, 0).length, 3)
  assert.equal(operands(original, 1).length, 2)
  assert.equal(operands({ ...original, ...edited })[0].id, 'b')
  const [mesh] = buildSolids(edited.features, edited.combines)
  assert.equal(mesh.volume, 30 ** 3)
  assert.throws(() => checkedOperation(original, op('1', 'a', 'c')), /reuse/)
  assert.throws(() => checkedOperation(original, op('1', 'c', 'b')), /needed/)
  assert.throws(() => checkedOperation(original, op('1', 'a', 'a')), /different/)
  assert.deepEqual(readDrawing({ ...original, ...edited }).combines, edited.combines)
})
test('empty volume at any affected step stops a commit with no mutation', () => {
  const original = { ...document, combines: [op('1', 'a', 'b'), op('2', 'a', 'c', 'intersect')] }
  assert.throws(() => checkedOperation(original, op('1', 'a', 'c', 'intersect')), /reuse/)
  assert.throws(() => checkedOperation(original, op('1', 'a', 'b', 'intersect')), /later/)
  assert.throws(() => checkedOperation(document, op('1', 'a', 'c', 'intersect')), /Empty/)
  assert.equal(original.combines[0].op, 'join')
})
test('source sketch extrusion and height synchronization survive operation edits', () => {
  const planar = { ...document, features: document.features.map((f) => ({ ...f, h: 0 })) }
  const plan = checkedOperation(planar, op('1', 'a', 'b', 'cut'))
  assert.deepEqual(
    plan.features.map((f) => f.h),
    [10, 10, 0],
  )
  assert.equal(plan.combines[0].syncHeight, true)
  const edit = checkedOperation({ ...planar, ...plan }, op('1', 'b', 'a', 'intersect'))
  assert.equal(edit.combines[0].syncHeight, true)
  assert.equal(buildSolids(edit.features, edit.combines)[0].volume, 15 * 30 * 10)
  const different = checkedOperation({ ...planar, ...plan }, op('1', 'a', 'c', 'join'))
  assert.equal(different.combines[0].syncHeight, false)
})
test('re-enabling suppressed operands checks consumers. project loading checks ambiguous identifiers', () => {
  const steps = [op('1', 'a', 'b'), op('2', 'c', 'b')]
  assert.throws(() => checkOrder(steps), /reuse/)
  steps[0].hidden = true
  assert.doesNotThrow(() => checkOrder(steps))
  assert.throws(() => readDrawing({ ...document, combines: [steps[1], steps[1]] }), /valid/)
})
test('root planes propagate to parallel children and cross-plane translations keep world position', () => {
  const body = block('a', 0),
    child: Feature = { ...block('b', 10), body: 'a', op: 'join', support: 'a', z: 30 }
  const edited = modify([body, child], 'a', { plane: 'yz', h: 40, x: 7 })
  assert.equal(edited[1].plane, 'yz')
  assert.equal(edited[1].x, 17)
  assert.equal(edited[1].z, 40)
  const mixed: Feature = { ...child, plane: 'xz', support: undefined }
  const [, moved] = modify([body, mixed], 'a', { x: 7, y: 9, z: 5 })
  assert.deepEqual([moved.x, moved.y, moved.z], [17, 5, 21])
})
