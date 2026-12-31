import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PathUI } from '../src/pathUI.ts'
import { circle, rectangle, line, arc, pointAt, slot, distance, type Pt } from '../src/sketchTools.ts'
import { initialRepeat, repeatCurves } from '../src/sketchPattern.ts'
import { curves, add, newSketch, areas } from '../src/sketch.ts'
import { validSketch, type WireSketch } from '../src/pathTypes.ts'
const blank: WireSketch = { id: 's0', name: 'A', guides: [], level: 0, plane: 'xy', curves: [], hidden: false }
const init = initialRepeat(true)
const pattern = (item: WireSketch) =>
  new PathUI(item, {
    save: (s) => assert.ok(validSketch(s)),
    warn: (s) => {
      throw Error(s)
    },
    refresh: () => {},
  })
test('rectangular array includes the original and creates editable closed curves without copying guides', () => {
  const ui = pattern({ ...blank })
  ui.extendWith(rectangle([-5, -5], [5, 5]))
  ui.extendWith([line([-10, -10], [10, -10])], true)
  ui.startRepeat()
  ui.repeat = { ...ui.repeat!, cols: 4, rows: 3, dx: -15, dy: 20 }
  assert.equal(ui.previewRepeat!.copies.length, 44)
  ui.commitRepeat()
  assert.equal(ui.item.curves.length, 49)
  assert.equal(ui.item.guides.length, 1)
  assert.equal(areas(ui.data).length, 12)
})
test('polar arrays use the specified center and include partial-turn endpoints only once', () => {
  const s = { ...blank, curves: [circle([12, 3], 2, 'c')] }
  for (const degrees of [180, -180, 360, -360]) {
    const copies = repeatCurves(s, ['c'], { ...init, mode: 'polar', x: 2, y: 3, count: 5, degrees }).copies
    assert.equal(copies.length, 4)
    assert.equal(areas(add(newSketch(), s.curves.concat(copies))).length, 5)
    if (Math.abs(degrees) === 180) assert.ok(distance(pointAt(copies.at(-1)!, 0), [-6, 3]) < 1e-5)
  }
})
test('mirror around a diagonal line maps arcs point by point and preserves tangencies', () => {
  const s = { ...blank, curves: [line([1, 1], [4, 4], 'm'), arc([23, 6], 5, 87, -215, 'a')] }
  const [mirrored] = repeatCurves(s, [], { ...init, mode: 'mirror', axis: 'm' }).copies
  for (const t of [0, 0.25, 0.85, 1]) {
    const [x, y] = pointAt(s.curves[1], t)
    assert.ok(distance(pointAt(mirrored, t), [y, x]) < 1e-6)
  }
  const k = add(newSketch(), slot([10, 10], [40, 10], 4))
  const p = repeatCurves({ ...blank, curves: curves(k) }, [], { ...init, mode: 'mirror' })
  const fresh = add(k, p.copies)
  assert.equal(areas(fresh).length, 2)
})
test('preview and cancel do not add geometry and excessive counts do not allocate', () => {
  const ui = pattern({ ...blank })
  ui.extendWith([circle([20, 20], 3)])
  const s = ui.item
  ui.startRepeat()
  assert.ok(ui.previewRepeat?.copies.length)
  ui.cancelRepeat()
  assert.equal(ui.item, s)
  assert.ok(repeatCurves(s, [], { ...init, cols: 128, rows: 128 }).error)
  assert.ok(repeatCurves(s, [], { ...init, dx: 0 }).error)
})
