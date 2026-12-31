import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FONTS, loadFont, openFont, stretches, unpack, type How } from '../src/fonts.ts'
import { frameOf, inkBox, textCurves, textOf, validText, type Text } from '../src/lettering.ts'
import * as K from '../src/sketch.ts'
import { validSketch, names, type WireSketch } from '../src/pathTypes.ts'
import { distance, type Pt } from '../src/sketchTools.ts'

const file = async (url: string) => new Uint8Array(readFileSync(new URL(url)))
const say = async (
  text: string,
  change: Partial<Text> = {},
  key = 'inter-700',
  how: How = {},
): Promise<Text> => {
  const font = await loadFont(key, file),
    { missing: _, ...letters } = font.write(text, {
      align: change.align,
      level: change.level,
      gap: change.gap,
      ...how,
    })
  return {
    ...{ text, font: key, fontName: font.name, size: 10, turn: 0, align: 'left', level: 'line', gap: 0 },
    ...change,
    letters,
  }
}
const near = (a: number, b: number, tol: number, why = '') =>
  assert.ok(Math.abs(a - b) <= tol, `${why} ${a} should be ${b}`)
const ink = (s: K.SketchDoc) => {
  const at = Object.values(s.curves).flatMap((c) => (c.kind === 'text' ? [c] : []))
  assert.equal(at.length, 1)
  return K.areas(s).filter((r) => K.textAt(s, r.inside))
}
const wire = (sketch: K.SketchDoc): WireSketch => ({
  ...{ id: 'w', name: 'Text', hidden: false, plane: 'xy', level: 0, guides: [] },
  curves: K.curves(sketch),
  sketch,
})

test('a capital is as high as the size says, in every font, and the words stand where they should', async () => {
  for (const f of FONTS) {
    const [, low, , high] = inkBox(await say('H', { size: 12.5 }, f.key))
    // Handwriting swings far below the line, and only counts from there. A round font reaches a little over it.
    near(low < -0.6 ? high : high - low, 12.5, 0.02, f.name)
    if (!['Handwriting', 'Brush'].includes(f.kind)) near(low, 0, 0.2, f.name)
  }
  const box = (t: Text) => t.letters.box.map((v) => (v * t.size) / t.letters.capital)
  const [left, middle, right] = [
    box(await say('Hello')),
    box(await say('Hello', { align: 'center' })),
    box(await say('Hello', { align: 'right' })),
  ]
  near(left[0], 0, 1e-9)
  near(middle[0], -middle[2], 1e-6)
  near(right[2], 0, 1e-9)
  near(left[2] - left[0], right[2] - right[0], 1e-6)
  // Half way up: the point is in the middle of the capitals, or of all the lines.
  const [, a, , b] = inkBox(await say('H', { level: 'middle' }))
  near(a, -5, 0.02)
  near(b, 5, 0.02)
  const two = inkBox(await say('H\nH', { level: 'middle' }))
  near(two[1], -two[3], 0.02)
  // More space between letters, but none after the last.
  const wide = box(await say('Hello', { gap: 0.2 }))
  near(wide[2] - left[2], 4 * 2, 1e-6)
})
test('letters are areas with their holes, and a text is one thing in the sketch', async () => {
  const words = await say('BOA 8'),
    s = K.addText(K.newSketch(), [5, 7], words)
  assert.deepEqual(Object.keys(s.curves), ['t2'])
  assert.deepEqual(Object.keys(s.points), ['p1'])
  assert.deepEqual(
    ink(s)
      .map((r) => r.holes.length)
      .sort(),
    [1, 1, 2, 2],
  )
  // Four letters, and six holes that are areas of their own.
  assert.equal(K.areas(s).length, 10)
  assert.equal(names(K.curves(s)).size, 1)
  assert.ok(validSketch(wire(s)))
  assert.ok(K.curves(s).every((c) => textOf(c.id) === 't2'))
  // Taken by the edge, by the ink, and not by the hole of the O.
  const o = ink(s).find((r) => r.holes.length === 1)!
  assert.deepEqual(K.under(s, o.inside, 0.1), { kind: 'curve', id: 't2' })
  assert.equal(K.under(s, K.areas(s).filter((r) => !K.textAt(s, r.inside))[0].inside, 0.1)?.kind, 'area')
  assert.deepEqual(K.under(s, [5, 7], 1), { kind: 'point', id: 'p1' })
  // The same words again in the same place are no second text.
  assert.equal(K.addText(s, [5, 7], { ...words }), s)
})
test('a text moves with its point, turns, and keeps to what its point is tied to', async () => {
  const words = await say('Up', { align: 'center' })
  let s = K.addLine(K.newSketch(), [0, 0], [40, 0])
  s = K.addText(s, [20, 0], words)
  const [id] = Object.keys(s.curves).filter((k) => s.curves[k].kind === 'text')
  assert.ok(s.constraints.some((c) => c.type === 'midpoint'))
  // The line grows, and the text stays in its middle.
  const long = K.setSize(s, Object.keys(s.curves)[0], 60)
  assert.ok(long.ok)
  const at = (k: K.SketchDoc) => k.points[(k.curves[id] as { at: string }).at],
    [p, q] = Object.values(long.sketch.curves).flatMap((c) =>
      c.kind === 'line' ? [long.sketch.points[c.a], long.sketch.points[c.b]] : [],
    )
  near(distance(at(long.sketch), [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]), 0, 1e-6)
  const free = K.addText(K.newSketch(), [3, 4], words),
    moved = K.dragCurve(free, 't2', [3, 4], [13, -6])
  assert.deepEqual(
    moved.points.p1.map((v) => +v.toFixed(6)),
    [13, -6],
  )
  // Turned by 90 degrees the capital reaches to the left.
  const [, , c] = frameOf({ ...words, turn: 90, align: 'left' }, [0, 0])
  near(c[0], -10, 1e-6)
  const turned = K.setText(free, 't2', { ...words, turn: 90 })
  near(ink(turned)[0].area, ink(free)[0].area, 1e-6)
  assert.equal(K.setText(free, 't2', { ...words }), free)
  // Rules that make no sense for letters are not offered, and not accepted.
  assert.deepEqual(K.offers(free, ['t2']), [])
  assert.equal(K.constrain(s, { type: 'on', point: Object.keys(s.points)[0], curve: id }).ok, false)
  assert.equal(K.trimAt(free, [3.5, 6], 5), free)
  assert.equal(Object.keys(K.erase(free, ['t2']).points).length, 0)
})
test('copies, mirrored ones too', async () => {
  const s = K.addText(K.newSketch(), [10, 5], await say('Fg', { turn: 20 })),
    more = K.repeat(
      s,
      ['t2'],
      [
        { at: ([x, y]) => [-x, y], flip: true },
        { at: ([x, y]) => [-y + 60, x], flip: false },
      ],
    ),
    texts = Object.values(more.curves).flatMap((c) => (c.kind === 'text' ? [c.words] : []))
  assert.deepEqual(
    texts.map((t) => [Math.round(t.turn * 1e6) / 1e6, !!t.flip]),
    [
      [20, false],
      [-20, true],
      [110, false],
    ],
  )
  // Every place of the letters went where it was sent.
  const spots = ink(s).map((r) => r.inside),
    all = K.areas(more)
  for (const [x, y] of spots)
    for (const p of [
      [-x, y],
      [-y + 60, x],
    ] as Pt[])
      assert.ok(
        all.some((r) => K.textAt(more, p) && r.area > 1),
        `${p}`,
      )
  near(
    all.reduce((n, r) => n + r.area, 0),
    3 * K.areas(s).reduce((n, r) => n + r.area, 0),
    1e-3,
  )
})
test('a sketch with text is saved whole, and damage is found', async () => {
  const s = K.addText(
      K.newSketch(),
      [10, 5],
      await say('Grüße\n& 1', { turn: 20, align: 'center' }, 'pacifico-400'),
    ),
    json = JSON.stringify(s)
  assert.deepEqual(K.readSketch(JSON.parse(json)), s)
  assert.ok(json.length < 30_000, `${json.length}`)
  const broken = (change: (t: any) => void) => {
    const k = JSON.parse(json)
    change(Object.values(k.curves)[0])
    assert.throws(() => K.readSketch(k), /damaged/)
  }
  broken((c) => (c.words.size = -1))
  broken((c) => (c.words.letters.path = 'M0,0<script>Z'))
  broken((c) => (c.words.letters.path = ''))
  broken((c) => (c.words.letters.box = [0, 0, 1]))
  broken((c) => (c.words.text = 'x'.repeat(501)))
  broken((c) => (c.words.align = 'justify'))
  broken((c) => (c.at = 'nowhere'))
  broken((c) => delete c.words)
})
test('letters that lie on each other have one outline', async () => {
  const one = async (text: string, key: string) =>
    ink(K.addText(K.newSketch(), [0, 0], await say(text, {}, key)))
  // Handwriting runs through. A dot on the i stands alone.
  assert.equal((await one('mm', 'pacifico-400')).length, 1)
  assert.equal((await one('Min', 'pacifico-400')).length, 2)
  assert.equal((await one('mm', 'inter-700')).length, 2)
  // The e of this font crosses itself, and its ink still counts once.
  assert.deepEqual(
    (await one('e', 'inter-700')).map((r) => r.holes.length),
    [1],
  )
  // As few curves as it takes, all of them closed.
  const curves = textCurves('t1', await say('O', {}, 'inter-700'), [0, 0])
  assert.ok(new Set(curves.map((c) => c.id!.split('~')[0])).size <= 12)
})
test('signs a font lacks are named, and what cannot be seen is left out', async () => {
  const font = await loadFont('inter-700', file)
  assert.deepEqual(font.write('A漢B').missing, ['漢'])
  assert.deepEqual(font.write('A\u0007\ufeffB').missing, [])
  assert.equal(font.write('A\r\nB').path, font.write('A\nB').path)
  assert.equal(font.write('   ').path, '')
  assert.ok(!validText(await say('   ')))
})
test('a line is cut where the way of writing changes', () => {
  const list = (s: string) => stretches(s).map((k) => k.text)
  assert.deepEqual(list('Teil 12, rund'), ['Teil 12, rund'])
  // Hebrew is read from the right, the number in it from the left.
  assert.deepEqual(list('דגם 12 גדול'), ['גדול', ' ', '12', 'דגם '])
  assert.deepEqual(list('Type א'), ['Type ', 'א'])
})
test('font files: what is one, and what is not', async () => {
  const woff = await file(FONTS.find((f) => f.key === 'bebas-400')!.file()),
    own = await openFont(woff, 'brand.woff')
  assert.equal(own.name, 'Bebas Neue')
  assert.equal(own.own, true)
  assert.equal(own.key, 'own Bebas Neue')
  assert.equal((await loadFont('own Bebas Neue')).name, 'Bebas Neue')
  assert.equal(new DataView(unpack(woff).buffer).getUint32(0), 0x00010000)
  const no = async (bytes: Uint8Array, why: RegExp) => assert.rejects(() => openFont(bytes), why)
  await no(new TextEncoder().encode('<svg>'.repeat(40)), /cannot be read/)
  await no(new Uint8Array(0), /cannot be read/)
  await no(Uint8Array.from([0x77, 0x4f, 0x46, 0x32, ...new Array(60).fill(0)]), /WOFF2/)
  // Cut off, or with sizes that are not true.
  await no(woff.slice(0, 2000), /cannot be read/)
  const wrong = woff.slice()
  new DataView(wrong.buffer).setUint32(16, 0xffffffff)
  await no(wrong, /cannot be read/)
  const plain = unpack(woff)
  await no(plain.slice(0, 300), /cannot be read/)
  await assert.rejects(() => loadFont('nothing'), /not on this device/)
})
