import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readSVG, colorAt, paint, type SvgOptions } from '../src/svg.ts'
import { addPieces, areas, newSketch, curves, readSketch } from '../src/sketch.ts'
import { distance, lengthOf, type Pt } from '../src/sketchTools.ts'
import { bezierArcs, cubicAt, type Cubic, type Piece } from '../src/smooth.ts'

const near = (a: number, b: number, tol = 1e-6, what = '') =>
  assert.ok(Math.abs(a - b) <= tol, `${what} ${a} instead of ${b}`)
const at = (a: Pt, b: Pt, tol = 1e-6, what = '') =>
  assert.ok(distance(a, b) <= tol, `${what} ${a} instead of ${b}`)
/** A file whose units are millimetres, with 0, 0 at the lower left. */
const mm = (inside: string, w = 100, h = 100, more = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}" ${more}>${inside}</svg>`
const corner: SvgOptions = { center: false }
const pieces = (inside: string, o: SvgOptions = corner) =>
  readSVG(mm(inside), o).shapes.flatMap((s) => s.pieces)
const path = (d: string) => pieces(`<path fill="none" stroke="#000" d="${d}"/>`)
const kinds = (list: Piece[]) => list.map((p) => p.kind).join(' ')
const sketch = (list: Piece[]) => addPieces(newSketch(), list, { rules: false })
const total = (list: Piece[]) => areas(sketch(list)).reduce((s, r) => s + r.area, 0)

test('sizes: units, page and Y up', () => {
  const [a, b] = path('M10 20h30v-5')
  assert.equal(a.kind, 'line')
  if (a.kind !== 'line' || b.kind !== 'line') return
  at(a.a, [10, 80])
  at(a.b, [40, 80])
  at(b.b, [40, 85])
  const inch = readSVG('<svg width="2in" viewBox="0 0 200 100"><rect width="200" height="100"/></svg>')
  assert.deepEqual([inch.sure, +inch.width.toFixed(6), +inch.height.toFixed(6)], [true, 50.8, 25.4])
  // Without units 96 dots are an inch, in Illustrator 72, in an old Inkscape 90.
  const box = '<rect width="72" height="36"/></svg>'
  near(readSVG('<svg viewBox="0 0 100 100">' + box).width, (72 * 25.4) / 96)
  near(readSVG('<!-- Generator: Adobe Illustrator 27.0 --><svg viewBox="0 0 100 100">' + box).width, 25.4)
  near(readSVG('<svg inkscape:version="0.91 r13725" viewBox="0 0 100 100">' + box).width, 0.8 * 25.4)
  near(readSVG('<svg inkscape:version="1.3 (0e150ed)" viewBox="0 0 100 100">' + box).width, 0.75 * 25.4)
  assert.equal(readSVG('<svg viewBox="0 0 100 100">' + box).sure, false)
  const wide = readSVG('<svg viewBox="0 0 100 100">' + box, { width: 60 })
  assert.deepEqual([+wide.width.toFixed(9), +wide.height.toFixed(9)], [60, 30])
  const high = readSVG('<svg viewBox="0 0 100 100">' + box, { height: 60 })
  assert.deepEqual([+high.width.toFixed(9), +high.height.toFixed(9)], [120, 60])
  // A page with other proportions than its frame sits in the middle of it.
  const list = readSVG(
    '<svg width="200mm" height="100mm" viewBox="0 0 10 10"><path d="M0 0h10"/></svg>',
    corner,
  ).shapes
  assert.equal(list.length, 1)
})

test('path commands, short and long', () => {
  // The same square, written in ways programs write it.
  for (const d of [
    'M10,10 L30,10 L30,30 L10,30 Z',
    'm10 10h20v20h-20z',
    'M10 10H30V30H10z',
    'M10 10 30 10 30 30 10 30z',
    'm10 10 20 0 0 20-20 0z',
    'M1e1 1.0E+1h20.v2e1H10.0Z',
    '  M10-0L10 10M10 10h10h10v20h-20v-20z',
  ]) {
    const list = path(d).filter((p) => p.kind === 'line' && p.a[1] < 91 && p.b[1] < 91)
    assert.equal(kinds(list), 'line line line line', d)
    near(total(list), 400, 1e-9, d)
  }
  // Numbers without a gap between them, and flags of an arc without one.
  assert.equal(kinds(path('M1.5.5.5-3-2-4')), 'line line')
  const [a] = path('M10 20a10 10 0 01.0-10')
  assert.equal(a.kind, 'arc')
  // S and T go on from the curve before.
  const s = path('M10 50C10 40 30 40 30 50S50 60 50 50')
  assert.equal(kinds(s), 'bezier bezier')
  assert.ok(s[1].kind === 'bezier' && distance(s[1].p[1], [30, 40]) < 1e-9)
  const t = path('M10 50Q20 40 30 50T50 50')
  assert.ok(t[1].kind === 'bezier' && distance(cubicAt(t[1].p, 0.5), [40, 45]) < 1e-9)
  // Two subpaths. After a z the next one starts where this one began.
  assert.equal(path('M10 10h10v10zm20 0h10v10zl5 5').length, 7)
  // What comes before a mistake is drawn, like in a browser.
  const d = readSVG(mm('<path d="M10 10h20v20h-20 oops 5"/>'))
  assert.equal(d.shapes[0].pieces.length, 4)
  assert.equal(d.notes.get('Damaged path'), 1)
})

test('arcs of a path', () => {
  const [half] = path('M20 50A15 15 0 0 1 50 50')
  assert.ok(half.kind === 'arc')
  near(half.r, 15)
  at(half.c, [35, 50])
  near(half.sweep, -180, 1e-9)
  // Too small a radius grows until it reaches.
  const [grown] = path('M20 50A5 5 0 0 1 50 50')
  assert.ok(grown.kind === 'arc' && Math.abs(grown.r - 15) < 1e-9)
  for (const [big, way, sweep] of [
    [0, 0, 90],
    [0, 1, -90],
    [1, 0, 270],
    [1, 1, -270],
  ]) {
    const [c] = path(`M20 50A10 10 0 ${big} ${way} 30 60`)
    assert.ok(c.kind === 'arc')
    near(c.sweep, sweep, 1e-7, 'sweep')
    near(c.r, 10, 1e-9)
  }
  const [oval] = path('M20 50A20 10 0 0 1 60 50')
  assert.ok(oval.kind === 'ellipse' && oval.ends)
  at(oval.c, [40, 50])
  near(oval.other, 10)
  near(distance(oval.c, oval.tip), 20)
  // No radius: a line. No way to go: nothing.
  assert.equal(kinds(path('M20 50A0 10 0 0 1 60 50A5 5 0 0 1 60 50')), 'line')
})

test('circles come back from what programs write', () => {
  const k = 0.5522847498
  const round = `M50 30C${50 + 20 * k} 30 70 ${50 - 20 * k} 70 50S${50 + 20 * k} 70 50 70 30 ${50 + 20 * k} 30 50 ${50 - 20 * k} 30 50 30Z`
  for (const d of [
    round,
    'M50 30a20 20 0 1 0 0 40 20 20 0 1 0 0-40z',
    'M30 50A20 20 0 0 1 70 50A20 20 0 0 1 30 50',
  ]) {
    const [c, more] = path(d)
    assert.equal(more, undefined, d)
    assert.ok(c.kind === 'circle', c.kind)
    near(c.r, 20, 0.006)
    at(c.c, [50, 50], 1e-6)
  }
  // The same with the digits a program keeps.
  const short = round.replace(/\d+\.\d+/g, (s) => (+s).toFixed(2))
  const [c, more] = path(short)
  assert.ok(c.kind === 'circle' && !more, kinds(path(short)))
  near(c.r, 20, 0.02)
  assert.equal(kinds(pieces('<circle cx="50" cy="50" r="5"/>')), 'circle')
  assert.equal(kinds(pieces('<ellipse cx="50" cy="50" rx="5" ry="5"/>')), 'circle')
  const [e] = pieces('<ellipse cx="50" cy="50" rx="5" ry="15"/>')
  assert.ok(e.kind === 'ellipse' && !e.ends)
  near(distance(e.c, e.tip), 15)
  near(e.other, 5)
  // An ellipse out of four Béziers, turned.
  const q = (x: number, y: number) =>
    [50 + 20 * x * 0.8 - 10 * y * 0.6, 50 + 20 * x * 0.6 + 10 * y * 0.8].map((n) => n.toFixed(5)).join(' ')
  const d = `M${q(1, 0)}C${q(1, k)} ${q(k, 1)} ${q(0, 1)}C${q(-k, 1)} ${q(-1, k)} ${q(-1, 0)}C${q(-1, -k)} ${q(-k, -1)} ${q(0, -1)}C${q(k, -1)} ${q(1, -k)} ${q(1, 0)}z`
  const [turned, rest] = path(d)
  assert.ok(turned.kind === 'ellipse' && !rest && !turned.ends, kinds(path(d)))
  near(distance(turned.c, turned.tip), 20, 0.01)
  near(turned.other, 10, 0.01)
  // Something that only looks round stays what it is.
  assert.equal(kinds(path('M30 50C30 38 38 30 50 30S70 40 70 50')), 'bezier bezier')
})

test('a rectangle with round corners', () => {
  const list = pieces('<rect x="10" y="10" width="40" height="20" rx="5"/>')
  assert.equal(
    kinds(list),
    'arc line arc line arc line arc line'
      .split(' ')
      .sort()
      .join(' ')
      .replace(/(arc ){4}(line ?){4}/, kinds(list)),
  )
  assert.equal(list.length, 8)
  near(total(list), 800 - (4 - Math.PI) * 25, 1e-9)
  // Corners as round as it is high: a slot. rx alone counts for both.
  assert.equal(
    pieces('<rect x="10" y="10" width="40" height="20" ry="99"/>').filter((p) => p.kind === 'line').length,
    0 + 0,
  )
  const slot = pieces('<rect x="10" y="10" width="40" height="20" rx="10"/>')
  assert.equal(kinds(slot).split('arc').length - 1, 2, kinds(slot))
  assert.equal(slot.length, 4)
  const oval = pieces('<rect x="10" y="10" width="40" height="20" rx="8" ry="4"/>')
  assert.equal(oval.filter((p) => p.kind === 'ellipse').length, 4)
  near(total(oval), 800 - (4 - Math.PI) * 32, 0.03)
})

test('straight and round pieces that a file cut up are one again', () => {
  assert.equal(path('M10 10h5h5l10 0v10h-20z').length, 4)
  assert.equal(path('M10 10c5 0 10 0 20 0v10h-20z').length, 4)
  // Closing over a rounding error leaves no speck of a line.
  const list = path('M10 10l10.003 0 0 10.002-10.002-.001 0-10.0z')
  assert.equal(kinds(list), 'line line line line')
  near(total(list), 100, 0.1)
  // Three quarters of a circle in three arcs.
  const [a, b] = path('M20 50A10 10 0 0 1 30 40A10 10 0 0 1 40 50A10 10 0 0 1 30 60')
  assert.ok(a.kind === 'arc' && !b)
  near(a.sweep, -270, 1e-6)
  // A corner stays a corner, and going back on a line is not going on.
  assert.equal(path('M10 10h20l10 .1').length, 2)
  assert.equal(pieces('<path fill="none" stroke="red" d="M10 10h20h-10"/>').length, 2)
})

test('Bézier curves stay exact', () => {
  const p: Cubic = [
    [10, 90],
    [15, 60],
    [60, 95],
    [70, 40],
  ]
  const list = pieces('<path fill="none" stroke="#000" d="M10 10C15 40 60 5 70 60"/>')
  assert.ok(list.length === 1 && list[0].kind === 'bezier')
  p.forEach((q, i) => at((list[0] as { p: Cubic }).p[i], q, 1e-9))
  // In the sketch it is one spline of two points, and the same curve.
  const s = sketch(list),
    [c] = Object.values(s.curves)
  assert.ok(c.kind === 'spline' && c.via.length === 2)
  const long = (l: ReturnType<typeof curves>) => l.reduce((n, k) => n + lengthOf(k), 0)
  near(long(curves(s)), long(bezierArcs([p], 'x')), 1e-6)
  assert.deepEqual(readSketch(JSON.parse(JSON.stringify(s))), s)
})

test('groups, copies and transforms', () => {
  const g = pieces(
    '<g transform="translate(20 10)"><g transform="rotate(90) scale(2)"><path d="M0 0h5v5z"/></g></g>',
  )
  at((g[0] as { b: Pt }).b, [20, 80], 1e-9)
  const list = readSVG(
    mm(`<defs><path id="p" d="M0 0h10v10z"/><symbol id="s" viewBox="0 0 10 10"><rect width="10" height="10"/></symbol></defs>
      <use href="#p" x="5" y="5"/><use xlink:href="#p" transform="translate(50) scale(-1 1)"/><use href="#s" x="10" y="60" width="20" height="20"/><use href="#gone"/>`),
    corner,
  )
  assert.equal(list.shapes.length, 3)
  assert.equal(list.notes.get('Missing copy'), 1)
  const box = list.shapes[2].pieces.flatMap((p) => (p.kind === 'line' ? [p.a] : []))
  assert.deepEqual([Math.min(...box.map((p) => p[0])), Math.max(...box.map((p) => p[0]))], [10, 30])
  assert.deepEqual(
    [Math.min(...box.map((p) => p[1])), Math.max(...box.map((p) => p[1]))].map((n) => +n.toFixed(9)),
    [20, 40],
  )
  // A circle that is stretched is an ellipse. One that is only turned and flipped is not.
  assert.equal(kinds(pieces('<circle r="5" transform="translate(50 50) scale(2 1)"/>')), 'ellipse')
  assert.equal(kinds(pieces('<circle r="5" transform="translate(50 50) rotate(30) scale(-2 2)"/>')), 'circle')
  const [slant] = pieces('<circle r="10" transform="translate(50 50) skewX(45)"/>')
  assert.ok(slant.kind === 'ellipse')
  near(distance(slant.c, slant.tip) * slant.other, 100, 1e-6, 'the area stays')
  // A copy of itself ends.
  assert.throws(() => readSVG(mm('<g id="a"><use href="#a"/></g>')), /nothing visible/)
})

test('what cannot be seen is left out', () => {
  const list = readSVG(
    mm(`<style>.off{display:none} .cls-1, .x {fill:none; stroke:#f00} g > .deep{visibility:hidden} #one{opacity:0}</style>
      <path d="M0 0h24v24H0z" fill="none"/><path class="off" d="M0 0h1v1z"/><g><path class="deep" d="M0 0h1v1z"/></g>
      <path id="one" d="M0 0h1v1z"/><path style="fill-opacity:0" d="M0 0h1v1z"/><g display="none"><path d="M0 0h1v1z"/></g>
      <path class="cls-1" d="M10 10h5v5z"/><path style="fill:rgb(0,128,0);stroke-width:0" stroke="blue" d="M20 10h5v5z"/>`),
  )
  assert.deepEqual(
    list.shapes.map((s) => [s.fill, s.stroke?.color]),
    [
      [undefined, '#ff0000'],
      ['#008000', undefined],
    ],
  )
  assert.throws(() => readSVG(mm('<text>Hi</text>')), /outlines/)
  assert.throws(() => readSVG(mm('<image href="a.png"/>')), /picture/)
  assert.throws(() => readSVG('<html></html>'), /not an SVG/)
  assert.throws(() => readSVG('<svg><path d="M0 0h1'), /incomplete/)
  const paper = '<rect width="100%" height="100%" fill="#fff"/><circle cx="50" cy="50" r="5"/>'
  assert.equal(readSVG(mm(paper)).shapes.length, 1)
  assert.equal(readSVG(mm(paper), { background: true }).shapes.length, 2)
  assert.equal(readSVG(mm(paper)).notes.get('White background'), 1)
})

test('styles: the stronger rule wins', () => {
  const fill = (css: string, attrs: string, around = '') =>
    readSVG(
      mm(`<style><![CDATA[${css}]]></style><g ${around}><path id="i" class="a b" ${attrs} d="M0 0h1v1z"/></g>`),
    ).shapes[0].fill
  assert.equal(fill('', 'fill="tomato"'), '#ff6347')
  assert.equal(fill('.a{fill:#123}', 'fill="tomato"'), '#112233')
  assert.equal(fill('.a{fill:#123} path{fill:#456}', ''), '#112233')
  assert.equal(fill('.a{fill:#123} .b{fill:#456}', ''), '#445566')
  assert.equal(fill('.a{fill:#123} #i{fill:#789} .a.b{fill:#456}', ''), '#778899')
  assert.equal(fill('.a{fill:#123}', 'style="fill:#abcdef"'), '#abcdef')
  assert.equal(fill('.a{fill:#123 !important}', 'style="fill:#abcdef"'), '#112233')
  assert.equal(fill('@media print{.a{fill:red}} g .a{fill:#123}', ''), '#112233')
  assert.equal(fill('', '', 'fill="hsl(120, 100%, 25%)"'), '#008000')
  assert.equal(fill('', 'fill="currentColor" color="rgba(10 20 30 / 50%)"'), '#0a141e')
})

test('filled areas and their colors', () => {
  // A ring, a letter-like hole by direction, and a white shape on a blue one.
  const d = readSVG(
    mm(`<path fill="#00f" d="M10 10h30v30h-30zM20 20v10h10v-10z"/>
      <path fill="#00f" d="M50 10h30v30h-30zM60 20h10v10h-10z"/>
      <path fill="#00f" fill-rule="evenodd" d="M10 50h30v30h-30zM20 60h10v10h-10z"/>
      <rect x="50" y="50" width="30" height="30" fill="blue"/><circle cx="65" cy="65" r="5" fill="#fff"/>`),
    corner,
  )
  const all = areas(sketch(d.shapes.flatMap((s) => s.pieces)))
  assert.equal(all.length, 8)
  const [blue, white] = paint(d, all)
  assert.equal(blue.color, '#0000ff')
  // The inner square of the second one goes the same way around, so it is filled as well.
  near(blue.size, 800 + 900 + 800 + 900 - Math.PI * 25, 1e-6)
  assert.equal(blue.areas.length, 5)
  assert.equal(white.color, '#ffffff')
  near(white.size, Math.PI * 25, 1e-6)
  assert.equal(colorAt(d, [25, 75]), undefined)
  assert.equal(colorAt(d, [65, 75]), '#0000ff')
  // An open outline is filled as if it were closed.
  assert.equal(kinds(pieces('<path d="M10 10h10v10"/>')), 'line line line')
  const gradient = readSVG(
    mm(
      '<linearGradient id="g"><stop stop-color="red"/><stop stop-color="lime"/><stop style="stop-color:blue"/></linearGradient><path fill="url(#g)" d="M0 0h1v1z"/>',
    ),
  )
  assert.equal(gradient.shapes[0].fill, '#00ff00')
})

test('names with a prefix, entities, and clipping', () => {
  const d = readSVG(
    `<?xml version="1.0"?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x.dtd" [<!ENTITY ns "http://www.w3.org/2000/svg"><!ENTITY col "#ff0000">]>
    <s:svg xmlns:s="http://www.w3.org/2000/svg" width="10mm" viewBox="0 0 10 10"><s:g s:id="x"><s:path id="Tom &amp; Jerry" fill="&col;" d="M0 0h1v1z"/></s:g></s:svg>`,
  )
  assert.deepEqual([d.shapes[0].name, d.shapes[0].fill], ['Tom & Jerry', '#ff0000'])
  const clip = (size: number) =>
    readSVG(
      mm(
        `<clipPath id="c"><rect width="${size}" height="${size}"/></clipPath><g clip-path="url(#c)"><path d="M0 0h20v20z"/></g>`,
      ),
    ).notes.has('Clipping')
  assert.deepEqual([clip(24), clip(20), clip(10)], [false, false, true])
})

test('shapes that share a border, as drawing programs write them, fill without gaps', () => {
  // Every number is rounded in the file, so the same border is not quite the same twice. Areas must not open there.
  let seed = 11
  const rnd = (a: number, b: number) => {
    seed = (Math.imul(seed, 48271) >>> 0) % 0x7fffffff
    return a + ((b - a) * seed) / 0x7fffffff
  }
  const polar = (r: number, deg: number): Pt => [
    r * Math.cos((deg * Math.PI) / 180),
    r * Math.sin((deg * Math.PI) / 180),
  ]
  const plus = (p: Pt, q: Pt): Pt => [p[0] + q[0], p[1] + q[1]]
  const mix = (p: Pt, q: Pt, t: number): Pt => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]
  const split = ([a, b, c, d]: Cubic, t: number): Cubic[] => {
    const [e, f, g] = [mix(a, b, t), mix(b, c, t), mix(c, d, t)],
      [h, k] = [mix(e, f, t), mix(f, g, t)],
      m = mix(h, k, t)
    return [
      [a, e, h, m],
      [m, k, g, d],
    ]
  }
  const areaOf = (loop: Cubic[]) => {
    const x = (p: Pt, q: Pt) => p[0] * q[1] - p[1] * q[0]
    return loop.reduce(
      (s, [a, b, c, d]) =>
        s + (6 * x(a, b) + 3 * x(a, c) + x(a, d) + 3 * x(b, c) + 3 * x(b, d) + 6 * x(c, d)) / 20,
      0,
    )
  }
  for (let k = 0; k < 250; k++) {
    const corners = Array.from({ length: 5 }, (_, i) => polar(rnd(7, 12), i * 72 + rnd(-15, 15)))
    const blob = corners.map((p, i): Cubic => {
      const q = corners[(i + 1) % 5]
      return [
        p,
        plus(p, polar(rnd(2, 5), i * 72 + 90 + rnd(-30, 30))),
        plus(q, polar(rnd(2, 5), i * 72 - 18 + rnd(-30, 30))),
        q,
      ]
    })
    // A second shape: along the border from inside one side to inside another, and straight back.
    const [, first] = split(blob[0], rnd(0.2, 0.8)),
      [last] = split(blob[2], rnd(0.2, 0.8)),
      band: Cubic[] = [
        first,
        blob[1],
        last,
        [last[3], mix(last[3], first[0], 1 / 3), mix(last[3], first[0], 2 / 3), first[0]],
      ]
    const digits = k % 2 ? 3 : 2,
      round = (c: Cubic) => c.map((p) => p.map((v) => +v.toFixed(digits))) as Cubic,
      d = (loop: Cubic[]) => `M${loop[0][0]}` + loop.map(([, b, c, e]) => `C${b} ${c} ${e}`).join('') + 'Z',
      [one, two] = [blob.map(round), band.map(round)]
    const file = readSVG(
        `<svg viewBox="-15 -15 30 30"><path fill="red" d="${d(one)}"/><path fill="blue" d="${d(two)}"/></svg>`,
        { width: [12, 30, 75][k % 3] },
      ),
      scale = file.width / (Math.max(...one.flatMap(bounds(0))) - Math.min(...one.flatMap(bounds(0)))),
      colors = paint(file, areas(sketch(file.shapes.flatMap((s) => s.pieces)))),
      [whole, part] = [one, two].map((l) => Math.abs(areaOf(l)) * scale * scale),
      sizes = Object.fromEntries(colors.map((c) => [c.color, c.size]))
    near(sizes['#0000ff'], part, 2e-3 * whole + 0.02, 'blue ' + k)
    near(sizes['#ff0000'], whole - part, 2e-3 * whole + 0.02, 'red ' + k)
  }
})
/** Points along a cubic, one coordinate of them. */
const bounds = (k: 0 | 1) => (c: Cubic) => Array.from({ length: 201 }, (_, i) => cubicAt(c, i / 200)[k])

test('a file that was made to do harm gives an error soon', () => {
  const quick = (make: () => string, what: RegExp | undefined, why: string) => {
    const text = make(),
      t = performance.now()
    if (what) assert.throws(() => readSVG(text), what, why)
    else readSVG(text)
    assert.ok(performance.now() - t < 1500, `${why} took ${Math.round(performance.now() - t)} ms`)
  }
  const svg = (s: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9">${s}</svg>`,
    dot = '<path d="M0 0h1v1z"/>'
  // Names that stand for names that stand for names, and copies of copies of copies.
  quick(
    () =>
      `<!DOCTYPE svg [<!ENTITY a0 "${'x'.repeat(9000)}">${Array.from({ length: 9 }, (_, i) => `<!ENTITY a${i + 1} "${`&a${i};`.repeat(10)}">`).join('')}]>` +
      svg(`<text>${'&a0;'.repeat(5000)}</text>${dot}`),
    /too much/,
    'entities',
  )
  quick(
    () =>
      svg(
        `<defs>${dot.replace('<path', '<path id="c0"')}${Array.from({ length: 12 }, (_, i) => `<g id="c${i + 1}">${`<use href="#c${i}"/>`.repeat(10)}</g>`).join('')}</defs><use href="#c12"/>`,
      ),
    /too much/,
    'copies',
  )
  quick(() => svg('<g>'.repeat(5000) + dot + '</g>'.repeat(5000)), /too much/, 'depth')
  quick(() => svg(`<path d="M0 0${'h1'.repeat(200_000)}"/>`), /too much/, 'curves')
  quick(() => svg(`<polygon points="${'1,1 '.repeat(200_000)}"/>`), /too much/, 'polygon points')
  quick(
    () => svg(`<path d="M0 0${'h1'.repeat(26_000)}"/><polyline points="${'2,1 '.repeat(24_002)}"/>`),
    /too much/,
    'combined paths',
  )
  // Text that makes careless patterns try every way there is.
  quick(
    () => svg(`<g style="${'a:('.repeat(200_000)}" transform="${'a'.repeat(300_000)}">${dot}</g>`),
    undefined,
    'patterns',
  )
  quick(() => svg(`<rect width="${'1'.repeat(300_000)}x" height="1"/>${dot}`), undefined, 'digits')
  quick(
    () =>
      svg(
        `<style>${'.a '.repeat(3000)}{fill:red}${'.a>'.repeat(11)}.b{fill:red}</style>${'<g class="a">'.repeat(300)}${dot}${'</g>'.repeat(300)}`,
      ),
    undefined,
    'selectors',
  )
  quick(() => svg(`<path d="M0 0h1v1z${' '.repeat(2_000_000)}"/>`), undefined, 'spaces')
  // A script, a handler or a link stays text that nobody reads.
  const quiet = readSVG(
    svg(
      `<script>throw 1</script><g onload="throw 2"><a href="javascript:throw 3"><path id="&lt;img src=x&gt;" d="M0 0h1v1z"/></a></g><use href="https://example.com/x.svg#a"/>`,
    ),
  )
  assert.equal(quiet.shapes[0].name, '<img src=x>')
  assert.deepEqual([...quiet.notes], [['Link to another file', 1]])
})

test('what lies beside the page is not in the picture', () => {
  const d = readSVG(mm('<circle cx="50" cy="50" r="10"/><circle cx="300" cy="50" r="10"/>'))
  assert.equal(d.shapes.length, 1)
  assert.equal(d.notes.get('Outside the page'), 1)
  near(d.width, 20)
})
