import test from 'node:test'
import assert from 'node:assert/strict'
import { PathUI } from '../src/pathUI.ts'
import { lengthOf } from '../src/sketchTools.ts'

const near = (a, b, tol = 1e-4) => assert.ok(Math.abs(a - b) <= tol, `${a} should be ${b}`)
const at = (p, q, tol = 1e-4) => {
  near(p[0], q[0], tol)
  near(p[1], q[1], tol)
}
/** A fresh sketch. warnings collects what the user would be told, saves counts the undo steps. */
function draw(mode, start) {
  const seen = { warnings: [], saves: 0 }
  const ui = new PathUI(
    { id: 'p1', name: 'Path 1', plane: 'xy', hidden: false, level: 0, curves: [], guides: [] },
    {
      save: () => {
        seen.saves++
      },
      refresh: () => {},
      warn: (s) => seen.warnings.push(s),
    },
  )
  ui.choose(mode)
  if (start) ui.hit(start, 1)
  const type = (...keys) =>
    keys.flatMap((k) => (k.length > 1 && /^[A-Z]/.test(k) ? [k] : [...k])).map((k) => ui.entry(k))
  return {
    ui,
    seen,
    type,
    point: (p) => {
      ui.hover = p
    },
  }
}
const lines = (ui) => ui.item.curves.filter((c) => c.kind === 'line')

test('a line gets the typed length in the direction of the pointer', () => {
  const { ui, seen, type, point } = draw('line', [5, 5])
  point([35, 45])
  assert.deepEqual(type('6', '0'), [true, true])
  at(ui.aim(ui.hover), [41, 53])
  assert.equal(ui.item.curves.length, 0)
  type('Enter')
  near(lengthOf(ui.item.curves[0]), 60)
  at(ui.item.curves[0].b, [41, 53])
  at(ui.from, [41, 53])
  assert.equal(ui.typed, '')
  assert.equal(seen.saves, 1)
  // It stays, like a size typed into its field, and the chain goes on.
  assert.deepEqual(
    ui.item.sketch.constraints.filter((r) => r.type === 'length').map((r) => r.value),
    [60],
  )
  point([41, 100])
  type('25', 'Enter')
  at(ui.item.curves[1].b, [41, 78])
  assert.equal(seen.saves, 2)
})
test('without a pointer the first line goes to the right', () => {
  const { ui, type } = draw('line', [0, 0])
  type('40', 'Enter')
  at(ui.item.curves[0].b, [40, 0])
})
test('the grid does not tilt a typed line, a snapped target does', () => {
  // The pointer is 2.6 mm beside the vertical, the grid makes that 5.
  const { ui, type } = draw('line', [30, -20])
  ui.hover = [25, 5]
  ui.pointer = [27.4, 5]
  type('40', 'Enter')
  at(ui.from, [30, 20])
  ui.hover = [10, 40]
  ui.pointer = [10, 40]
  type('10', 'Enter')
  at(ui.from, [30 - 5 * Math.SQRT2, 20 + 5 * Math.SQRT2])
  const other = draw('line', [30, -20])
  other.ui.hover = [27.4, 5]
  other.type('40', 'Enter')
  at(other.ui.from, [30 - (2.6 / Math.hypot(2.6, 25)) * 40, -20 + (25 / Math.hypot(2.6, 25)) * 40])
  // A hand that trembles on the start does not point anywhere yet.
  const still = draw('line', [30, -20])
  still.ui.hover = [30, -20]
  still.ui.pointer = [29.8, -20.3]
  still.type('15', 'Enter')
  at(still.ui.from, [45, -20])
})
test('a rectangle takes one or two sizes', () => {
  for (const [keys, pointer, want] of [
    [['60x40'], [10, 12], [0, 0, 60, 40]],
    [
      ['60', 'Tab', '40'],
      [-10, 12],
      [-60, 0, 0, 40],
    ],
    [['60 40'], [10, -12], [0, -40, 60, 0]],
    [['60'], [10, 12], [0, 0, 60, 12]],
    [['25'], undefined, [0, 0, 25, 25]],
  ]) {
    const { ui, type, point } = draw('rect', [0, 0])
    if (pointer) point(pointer)
    type(...keys, 'Enter')
    const ps = lines(ui).flatMap((c) => [c.a, c.b]),
      xs = ps.map((p) => p[0]),
      ys = ps.map((p) => p[1])
    assert.deepEqual([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], want, keys.join())
    const sizes = ui.item.sketch.constraints.filter((r) => r.type === 'length').map((r) => r.value)
    assert.deepEqual(sizes, keys.join('').match(/\d+/g).map(Number))
  }
})
test('a circle takes its diameter, a bend its radius', () => {
  const round = draw('circle', [3, 4])
  round.point([8, 4])
  round.type('30', 'Enter')
  assert.equal(round.ui.item.curves[0].r, 15)
  at(round.ui.item.curves[0].c, [3, 4])
  const { ui, type, point } = draw('line', [0, 0])
  point([40, 0])
  type('40', 'Enter')
  ui.choose('tangent')
  point([60, 20])
  type('12.5', 'Enter')
  const bend = ui.item.curves[1]
  assert.equal(bend.kind, 'arc')
  near(bend.r, 12.5)
  at(ui.from, [52.5, 12.5])
})
test('units and sums work, nonsense is refused', () => {
  const { ui, seen, type, point } = draw('line', [0, 0])
  point([10, 0])
  type('3/8in', 'Enter')
  at(ui.from, [9.525, 0])
  point([9.525, 50])
  type('25+2.5', 'Enter')
  at(ui.from, [9.525, 27.5])
  for (const bad of ['0', '5-9', '3/', '(', '99999']) {
    point([200, 27.5])
    type(...bad, 'Enter')
    assert.equal(ui.item.curves.length, 2, bad)
    assert.match(seen.warnings.at(-1), /Enter a size/)
    type('Escape')
    assert.equal(ui.typed, '')
  }
  type('4', '1', 'Backspace', 'Enter')
  assert.equal(ui.item.curves.length, 3)
  at(ui.from, [13.525, 27.5])
})
test('a click with a typed size takes the direction from the click', () => {
  const { ui, type } = draw('line', [0, 0])
  type('50')
  ui.hit([0, 7], 1)
  at(ui.from, [0, 50])
  // Coordinates entered in the panel stay as they are.
  type('50')
  ui.hit([30, 50], 0.0001)
  at(ui.from, [30, 50])
})
test('other keys stay free for the shortcuts', () => {
  const { ui, type } = draw('line', [0, 0])
  assert.deepEqual(type('l', 'c', 'Enter', 'Escape', 'Backspace', '-', 'x'), Array(7).fill(false))
  assert.equal(draw('line').ui.entry('5'), false)
  assert.equal(draw('select').ui.entry('5'), false)
  type('6')
  assert.equal(ui.entry('k'), false)
  assert.equal(ui.typed, '6')
  ui.choose('circle')
  assert.equal(ui.typed, '')
})
test('a number right after drawing something changes its size', () => {
  const { ui } = draw('circle', [0, 0])
  ui.hit([10, 0], 1)
  assert.equal(ui.pickRecent('x'), false)
  assert.equal(ui.pickRecent('3'), true)
  assert.equal(ui.mode, 'select')
  assert.equal(ui.selected.kind, 'circle')
  const box = draw('rect', [0, 0]).ui
  box.hit([50, 30], 1)
  assert.equal(box.pickRecent('8'), true)
  near(lengthOf(box.selected), 50)
  near(box.selected.a[1], box.selected.b[1])
  const other = draw('rect', [0, 0]).ui
  other.hit([50, 30], 1)
  other.choose('line')
  assert.equal(other.pickRecent('8'), false)
})
test('without auto constraints a typed size is drawn but not locked', () => {
  const { ui, type, point } = draw('line', [0, 0])
  ui.rules = false
  point([10, 0])
  type('60', 'Enter')
  at(ui.from, [60, 0])
  assert.equal(ui.item.sketch.constraints.length, 0)
})
