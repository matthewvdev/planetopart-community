import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sample, expand, base, readDrawing } from '../src/model.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { allViews, orthographic, cleanStrokes } from '../src/orthographic.ts'
import {
  makeSheet,
  sheetDefaults,
  validSheets,
  markValue,
  fromPaper,
  snapDimension,
  validMark,
  diameter,
  type Mark,
  type SavedSheet,
} from '../src/sheet.ts'
import { distance } from '../src/sketchTools.ts'
await initKernel()
const d = sample(),
  meshes = buildSolids(expand(d.features)),
  views = allViews(meshes)
const defaults = sheetDefaults(d.name)
const close = (a: number, b: number, err = 0.001) => assert.ok(Math.abs(a - b) < err, a + ' vs ' + b)
test('cardinal projections drop all hidden box edges and facing triangle seams', () => {
  const box = { ...base, size: 0, radius: 0 }
  const [top, front, right, iso] = allViews(buildSolids([box]))
  for (const p of [top, front, right]) {
    assert.equal(p.lines.length, 4)
    assert.equal(p.hidden.length, 0)
  }
  assert.deepEqual(top.size, [116, 80])
  assert.deepEqual(front.size, [116, 15])
  assert.deepEqual(right.size, [80, 15])
  assert.equal(iso.lines.length, 9)
  const [cylinder] = buildSolids([{ ...box, shape: 'circle', w: 30, d: 30 }])
  assert.equal(orthographic([cylinder], 'right').lines.length, 4)
})
test('hidden lines clipped across a nearer object, joined on a common axis and suppressed under visible edges', () => {
  const a = { ...base, radius: 0, size: 0, w: 100, d: 40, h: 10 }
  const b = { ...a, id: 'b', body: 'b', w: 20, d: 90, z: 12 }
  const top = orthographic(buildSolids([a, b]), 'top')
  assert.equal(top.hidden.length, 2)
  for (const [p, q] of top.hidden) close(distance(p, q), 20)
  const cleaned = cleanStrokes(
    [
      [
        [1, 0],
        [3, 0],
      ],
      [
        [6, 0],
        [3, 0],
      ],
    ],
    [
      [
        [8, 0],
        [0, 0],
      ],
    ],
  )
  assert.equal(cleaned.lines.length, 1)
  assert.equal(cleaned.hidden.length, 2)
})
test('third-angle projections share centers and scale with printable units and hidden detail', () => {
  const { items, k, page } = makeSheet(views, defaults)
  assert.equal(k, 1)
  assert.equal(items[0].at[0], items[1].at[0])
  assert.equal(items[1].at[1], items[2].at[1])
  assert.ok(items[1].hidden.length > 0)
  assert.ok(page.svg().includes('width="297mm"'))
  const no = makeSheet(views, { ...defaults, unit: 'in', hidden: false, centers: false, paper: 'Letter' })
  assert.ok(!no.page.svg().includes('stroke-dasharray'))
  assert.ok(no.page.svg().includes('4.5669'))
  assert.throws(() => makeSheet(views, { ...defaults, scale: 5 }), /scale/)
})
test('snap a pair of hole centers and a bore, restore references, flag moved centers', () => {
  const {
    items: [v],
  } = makeSheet(views, defaults)
  const a = snapDimension(v, [-44.08, 26.1], 1, true)!
  const b = snapDimension(v, [44.2, 25.8], 1, true)!
  const mark: Mark = { a, b, pos: [0, 35], axis: 'x', view: 'top' }
  close(markValue(mark), 88)
  assert.ok(validMark(v, mark))
  assert.ok(!validMark(v, { ...mark, a: [-39, 26] }))
  const n = diameter(v, [15.55, 0], 0.1)!
  close(markValue(n), 31)
  assert.ok(validMark(v, n))
  close(distance(fromPaper(v, v.toPaper(b)), b), 0)
  const sheet: SavedSheet = { scope: '', options: defaults, marks: [mark, n] }
  assert.ok(validSheets([sheet]))
  assert.deepEqual(readDrawing({ ...d, sheets: [sheet] }).sheets, [sheet])
  assert.throws(() => readDrawing({ ...d, sheets: [{ ...sheet, marks: [{ ...mark, a: ['x', 3] }] }] }))
  assert.throws(() => readDrawing({ ...d, sheets: [{ ...sheet, options: { ...defaults, paper: 'valueOf' } }] }))
})
test('SVG escapes titles and PDF offsets and streams are byte-exact', async () => {
  const page = makeSheet(views, { ...defaults, title: 'Case #2 <script> & Ø7 (1/8)' }).page
  assert.match(page.svg(), /&lt;script&gt; &amp; Ø7/)
  assert.doesNotMatch(page.svg(), /<script>/)
  const s = await page.pdf().text()
  const x = Number(s.match(/startxref\n(\d+)/)![1])
  assert.equal(s.slice(x, x + 4), 'xref')
  const offsets = s.slice(x).split('\n').slice(3, 9)
  offsets.forEach((line, i) => assert.ok(s.slice(Number(line.slice(0, 10))).startsWith(i + 1 + ' 0 obj')))
  const stream = s.match(/\/Length (\d+) >>\nstream\n([\s\S]*?)endstream/)!
  assert.equal(+stream[1], stream[2].length)
  assert.ok(!s.includes('NaN'))
})

// A larger boss on the underside must never become a top diameter when
// hidden detail is disabled, even within a phone-sized snap tolerance.
test('diameters, center snaps, SVG and PDF follow the visibility of the referenced rim', async () => {
  const plate = { ...base, id: 'plate', body: 'plate', w: 48, d: 48, z: 4, h: 12, radius: 0, size: 0 }
  const boss = {
    ...plate,
    id: 'underside',
    op: 'join' as const,
    shape: 'circle' as const,
    w: 26,
    d: 26,
    z: 0,
    h: 4.2,
  }
  const bore = { ...boss, id: 'bore', op: 'cut' as const, w: 6.5, d: 6.5, z: -1, h: 18 }
  const recess = { ...bore, id: 'recess', w: 13, d: 13, z: 13.5, h: 3.5 }
  const projections = allViews(buildSolids([plate, boss, bore, recess]))
  const on = { ...defaults, dimensions: false }
  const off = { ...on, hidden: false }
  const a = makeSheet(projections, on).items[0]
  const b = makeSheet(projections, off).items[0]
  const mark = diameter(a, [13, 0], 12)!
  close(markValue(mark), 26)
  assert.equal(diameter(b, [13, 0], 12), undefined)
  assert.equal(diameter(b, [24, 0], 12), undefined)
  assert.equal(diameter(a, [24, 0], 12), undefined)
  const visible = diameter(b, [6.5, 0], 12)!
  close(markValue(visible), 13)
  close(markValue(diameter(b, [0, 3.25], 12)!), 6.5)
  assert.ok(!validMark(b, mark))
  assert.ok(validMark(a, mark))
  const omitted = makeSheet(projections, off, [mark, visible])
  assert.deepEqual(omitted.live, [visible])
  assert.deepEqual(omitted.suppressed, [mark])
  assert.doesNotMatch(omitted.page.svg(), /Ø26/)
  assert.match(omitted.page.svg(), /Ø13/)
  const restored = makeSheet(projections, on, [mark, visible])
  assert.match(restored.page.svg(), /Ø26/)
  assert.equal(restored.suppressed.length, 0)
  const shownPDF = await restored.page.pdf().text(),
    hiddenPDF = await omitted.page.pdf().text()
  assert.match(shownPDF, /<d83236>/i)
  assert.doesNotMatch(hiddenPDF, /<d83236>/i)
  assert.match(hiddenPDF, /<d83133>/i)
  const offset = allViews(buildSolids([plate, { ...boss, x: 7 }]))
  const noCenters = makeSheet(offset, off)
  assert.equal(snapDimension(noCenters.items[0], [7, 0], 0.1, false), undefined)
  assert.ok(snapDimension(noCenters.items[0], [7, 0], 0.1, true))
  assert.equal(noCenters.page.svg(), makeSheet(offset, { ...off, centers: false }).page.svg())
})
test('partial occlusion requires visibility at both arrowheads and shared rims can remain visible', () => {
  const disc = { ...base, shape: 'circle' as const, w: 32, d: 32, z: 0, h: 4, size: 0, radius: 0 }
  const cover = { ...base, id: 'cover', body: 'cover', w: 12, d: 40, h: 3, x: 15, z: 7, size: 0, radius: 0 }
  const projections = allViews(buildSolids([disc, cover]))
  const v = makeSheet(projections, { ...defaults, hidden: false }).items[0]
  assert.equal(diameter(v, [16, 0], 0.5), undefined)
  assert.equal(diameter(v, [-16, 0], 0.5), undefined)
  close(markValue(diameter(v, [0, 16], 0.5)!), 32)
  const m = diameter(makeSheet(projections, defaults).items[0], [16, 0], 0.5)!
  assert.equal(validMark(v, m), false)
  const front = { ...disc, id: 'front', body: 'front', z: 16 }
  const w = makeSheet(allViews(buildSolids([disc, cover, front])), { ...defaults, hidden: false }).items[0]
  assert.equal(w.rings.length, 1)
  assert.ok(validMark(w, m))
})
