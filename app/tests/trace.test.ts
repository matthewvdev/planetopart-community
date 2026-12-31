import assert from 'node:assert/strict'
import { test } from 'node:test'
import { importSTEP, measureVolume, type Shape3D } from 'replicad'
import { fitTrack } from '../src/arcFit.ts'
import { buildSolids, initKernel } from '../src/kernel.ts'
import { base, expand, readDrawing, uid, type Drawing, type Feature } from '../src/model.ts'
import { pictureInfo } from '../src/pictureFile.ts'
import { MOST_PIXELS, type Pixels } from '../src/pictures.ts'
import { pictureSketches } from '../src/pictureSketch.ts'
import { extrudeRegions } from '../src/regionTool.ts'
import { areas } from '../src/sketch.ts'
import type { Piece } from '../src/smooth.ts'
import { exportSTEP } from '../src/step.ts'
import { traceHint, tracePicture, type TraceOptions } from '../src/trace.ts'
await initKernel()

type RGBA = [number, number, number, number]
type Paint = (x: number, y: number) => RGBA
const WHITE: RGBA = [255, 255, 255, 255],
  NOTHING: RGBA = [0, 0, 0, 0],
  BLUE: RGBA = [35, 99, 221, 255],
  RED: RGBA = [201, 83, 10, 255],
  BLACK: RGBA = [16, 16, 16, 255]
/** Four places in a pixel, no two in a row or a column: how a graphics card looks at it. */
const CARD = [
  [0.375, 0.125],
  [0.875, 0.375],
  [0.125, 0.625],
  [0.625, 0.875],
]
/** A picture as a browser would draw it: every pixel is the mean of what is under it, at fine × fine places. */
function draw(width: number, height: number, paint: Paint, fine = 6, places?: number[][]): Pixels {
  const data = new Uint8ClampedArray(4 * width * height),
    all =
      places ??
      Array.from({ length: fine * fine }, (_, k) => [
        ((k % fine) + 0.5) / fine,
        (Math.floor(k / fine) + 0.5) / fine,
      ])
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0, 0]
      for (const [u, v] of all) {
        const c = paint(x + u, y + v)
        for (let m = 0; m < 3; m++) sum[m] += c[m] * c[3]
        sum[3] += c[3]
      }
      const i = 4 * (y * width + x)
      for (let m = 0; m < 3; m++) data[i + m] = sum[3] ? sum[m] / sum[3] : 0
      data[i + 3] = sum[3] / all.length
    }
  return { width, height, data }
}
const disc = (x: number, y: number, r: number) => (u: number, v: number) => Math.hypot(u - x, v - y) < r
const plate = (x: number, y: number, w: number, h: number, r: number) => (u: number, v: number) => {
  const [a, b] = [Math.abs(u - x - w / 2) - w / 2 + r, Math.abs(v - y - h / 2) - h / 2 + r]
  return Math.max(a, b) < r && Math.hypot(Math.max(a, 0), Math.max(b, 0)) < r
}
/** The same random numbers every time. */
function dice(seed = 7) {
  return () => {
    seed = (Math.imul(seed, 48271) >>> 0) % 0x7fffffff
    return seed / 0x7fffffff
  }
}
const kinds = (pieces: Piece[]) => {
  const out: Record<string, number> = {}
  for (const p of pieces) out[p.kind] = (out[p.kind] ?? 0) + 1
  return out
}
const near = (a: number, b: number, tol: number, what = '') =>
  assert.ok(Math.abs(a - b) <= tol, `${what} ${a} should be ${b} within ${tol}`)
/** The areas of each color in mm². */
const colors = (p: Pixels, o: TraceOptions = {}) => {
  const [{ painted }] = pictureSketches(tracePicture(p, o))
  return Object.fromEntries(painted.map((k) => [k.color, [k.picks.length, k.size]]))
}

// 200 × 120 pixels, 0.5 mm each: a rounded plate with a hole, an ellipse and a triangle.
const isPlate = plate(10.3, 9.6, 120, 100, 18),
  isHole = disc(70, 60, 22.4)
const logo: Paint = (x, y) =>
  isPlate(x, y) && !isHole(x, y)
    ? BLUE
    : Math.hypot((x - 164) / 25, (y - 40) / 14) < 1
      ? RED
      : y < 105.5 && y > 75 + Math.abs(x - 163) * 1.5
        ? BLACK
        : WHITE
const clean = draw(200, 120, logo)

test('A clean logo comes out as the lines, arcs, circle and ellipse it was drawn with', () => {
  const d = tracePicture(clean, { width: (189 - 10.3) / 2 })
  assert.deepEqual(kinds(d.pieces), { line: 7, arc: 4, circle: 1, ellipse: 1 })
  // The ellipse is what reaches furthest to the right, the plate to the left.
  const [hole] = d.pieces.filter((p) => p.kind === 'circle')
  near(hole.r, 11.2, 0.02, 'radius')
  for (const p of d.pieces) {
    if (p.kind !== 'arc') continue
    near(p.r, 9, 0.12, 'corner')
    near(Math.abs(p.sweep), 90, 0.5, 'a quarter')
  }
  const [oval] = d.pieces.filter((p) => p.kind === 'ellipse')
  near(oval.other, 7, 0.03, 'half height')
  near(Math.hypot(oval.tip[0] - oval.c[0], oval.tip[1] - oval.c[1]), 12.5, 0.03, 'half width')
  // Sides that were level stay so.
  const flat = d.pieces.filter((p) => p.kind === 'line' && (p.a[0] === p.b[0] || p.a[1] === p.b[1]))
  assert.equal(flat.length, 5)
  assert.deepEqual([...d.notes], [['White background', 1]])
  assert.deepEqual(d.rough, [])
  assert.ok(d.within < 0.05, String(d.within))
  assert.equal(d.sure, false)
  assert.match(traceHint(d), /^Estimated trace deviation is <?0\.0\d mm\. Verify critical dimensions\.$/)
  const size = colors(clean, { width: (189 - 10.3) / 2 })
  near(size['#2363dd'][1], 60 * 50 - (4 - Math.PI) * 81 - Math.PI * 11.2 ** 2, 2, 'plate')
  near(size['#c9530a'][1], Math.PI * 12.5 * 7, 0.6, 'ellipse')
  assert.equal(size['#101010'][0], 1)
  // Without a size the longer side is 100 mm, and a height is as good as a width.
  near(tracePicture(clean).width, 100, 1e-9)
  near(tracePicture(clean, { height: 30 }).height, 30, 1e-9)
  // Up is up, and down for what goes into a solid.
  const [upright, over] = [false, true].map((intoPage) => tracePicture(clean, { intoPage }))
  const middle = (t: typeof d) => t.pieces.find((p) => p.kind === 'ellipse')!.c[1]
  assert.ok(middle(upright) > 5)
  near(middle(over), -middle(upright), 1e-9)
})

test('A see-through background and holes stay open', () => {
  const ring: Paint = (x, y) => {
    const r = Math.hypot(x - 60, y - 60)
    return (r < 50 && r > 32.5) || r < 12 ? BLUE : NOTHING
  }
  const p = draw(120, 120, ring),
    d = tracePicture(p, { width: 100 })
  assert.deepEqual(kinds(d.pieces), { circle: 3 })
  assert.deepEqual([...d.notes], [])
  const size = colors(p, { width: 100 })
  assert.deepEqual(Object.keys(size), ['#2363dd'])
  assert.equal(size['#2363dd'][0], 2, 'the ring and the dot, not what is between them')
  near(size['#2363dd'][1], Math.PI * (50 ** 2 - 32.5 ** 2 + 12 ** 2), 8)
  assert.equal(d.colorAt([22, 0]), undefined)
  assert.equal(d.colorAt([40, 0]), '#2363dd')
  // Where the picture lies, to show it under the curves.
  near(d.frame[0], -60, 0.1)
  near(d.frame[3], 60, 0.1)
  // The same in black on a black that is not there.
  const black = draw(120, 120, (x, y) => (ring(x, y)[3] ? [0, 0, 0, 255] : NOTHING))
  assert.deepEqual(kinds(tracePicture(black).pieces), { circle: 3 })
})

test('Two colors that touch share their border', () => {
  const p = draw(160, 100, (x, y) => (disc(80, 50, 40)(x, y) ? (x < 80.5 ? BLUE : RED) : WHITE)),
    d = tracePicture(p, { width: 80 })
  // Two halves of the circle and the line between them, once.
  assert.deepEqual(kinds(d.pieces), { arc: 2, line: 1 })
  const size = colors(p, { width: 80 })
  near(size['#2363dd'][1] + size['#c9530a'][1], Math.PI * 1600, 4)
  near(size['#2363dd'][1] - size['#c9530a'][1], 2 * 80 * 0.5, 3)
})

test('Paper goes, a colored background stays, and it can be asked for', () => {
  const on = (back: RGBA) => draw(100, 80, (x, y) => (disc(50, 40, 25)(x, y) ? BLACK : back))
  assert.deepEqual(Object.keys(colors(on(WHITE))), ['#101010'])
  assert.deepEqual(Object.keys(colors(on(BLUE))), ['#2363dd', '#101010'])
  const kept = tracePicture(on(WHITE), { background: true })
  assert.deepEqual(kinds(kept.pieces), { line: 4, circle: 1 })
  assert.deepEqual([...kept.notes], [])
})

test('Specks and grain do not become curves, and a photo says that it is one', () => {
  const roll = dice(),
    noisy = Uint8ClampedArray.from(clean.data)
  for (let k = 0; k < 60; k++) {
    const i = 4 * Math.floor(roll() * 200 * 120)
    for (let c = 0; c < 3; c++) noisy[i + c] = 90
  }
  const specks = tracePicture({ ...clean, data: noisy })
  assert.deepEqual(kinds(specks.pieces), kinds(tracePicture(clean).pieces))
  // Uneven light, a warm lamp and the grain of a camera.
  const big = draw(420, 260, (x, y) => logo(x / 2.1, y / 2.1), 3),
    photo = Uint8ClampedArray.from(big.data)
  for (let y = 0; y < 260; y++)
    for (let x = 0; x < 420; x++)
      for (let c = 0; c < 3; c++) {
        const i = 4 * (y * 420 + x) + c,
          light = (0.92 - (0.3 * x) / 420 - (0.12 * y) / 260) * [1, 0.97, 0.9][c]
        photo[i] = photo[i] * light + (roll() + roll() + roll() - 1.5) * 24
      }
  const d = tracePicture({ width: 420, height: 260, data: photo }, { width: (189 - 10.3) / 2 }),
    count = kinds(d.pieces)
  assert.ok(d.rough.includes('photo'))
  assert.match(traceHint(d), /^Approximate, because it is a photo or a scan/)
  assert.equal(count.circle, 1)
  assert.ok(d.pieces.length < 26, JSON.stringify(count))
  near(d.pieces.find((p) => p.kind === 'circle')!.r, 11.2, 0.15)
  const [{ painted }] = pictureSketches(d)
  assert.equal(painted.length, 3, 'paper with a bright and a dark side is still paper')
})

test('Steps of whole pixels and pictures that were made larger give smooth curves too', () => {
  const steps = draw(200, 120, logo, 1),
    a = tracePicture(steps, { width: (189 - 10.3) / 2 })
  assert.ok(a.rough.includes('no soft edges'))
  assert.ok(a.pieces.length < 40, JSON.stringify(kinds(a.pieces)))
  const round = a.pieces.filter((p) => p.kind === 'circle' || p.kind === 'ellipse')
  assert.ok(round.length >= 1)
  // Soft, but with three shades only. Each is off by an eighth of a pixel.
  const card = tracePicture(draw(200, 120, logo, 0, CARD), { width: (189 - 10.3) / 2 })
  assert.deepEqual(kinds(card.pieces), { line: 7, arc: 4, circle: 1, ellipse: 1 })
  assert.deepEqual(card.rough, [])
  // Three times as large, with soft steps between the old pixels.
  const large = new Uint8ClampedArray(4 * 600 * 360)
  for (let y = 0; y < 360; y++)
    for (let x = 0; x < 600; x++) {
      const [u, v] = [Math.min(198.999, Math.max(0, (x - 1) / 3)), Math.min(118.999, Math.max(0, (y - 1) / 3))],
        [i, j] = [Math.floor(u), Math.floor(v)],
        at = (a: number, b: number, c: number) => clean.data[4 * (b * 200 + a) + c]
      for (let c = 0; c < 4; c++)
        large[4 * (y * 600 + x) + c] =
          (at(i, j, c) * (1 - u + i) + at(i + 1, j, c) * (u - i)) * (1 - v + j) +
          (at(i, j + 1, c) * (1 - u + i) + at(i + 1, j + 1, c) * (u - i)) * (v - j)
    }
  const b = tracePicture({ width: 600, height: 360, data: large }, { width: (189 - 10.3) / 2 })
  assert.ok(b.rough.includes('blurred'))
  assert.deepEqual(kinds(b.pieces), { line: 7, arc: 4, circle: 1, ellipse: 1 })
  near(b.pieces.find((p) => p.kind === 'circle')!.r, 11.2, 0.08)
})

test('A picture that is out of focus keeps its proportions', () => {
  // Edges five pixels wide. Fewer pixels do for that, and 203 rows do not become a whole number of them.
  const soft = draw(
      401,
      203,
      (x, y) => (disc(100, 100, 70)(x, y) || (x > 220 && x < 380 && y > 30 && y < 170) ? BLUE : WHITE),
      2,
    ),
    data = Uint8ClampedArray.from(soft.data)
  for (let y = 2; y < 201; y++)
    for (let x = 2; x < 399; x++)
      for (let c = 0; c < 3; c++) {
        let sum = 0
        for (let v = -2; v <= 2; v++)
          for (let u = -2; u <= 2; u++) sum += soft.data[4 * ((y + v) * 401 + x + u) + c]
        data[4 * (y * 401 + x) + c] = sum / 25
      }
  const d = tracePicture({ width: 401, height: 203, data }, { width: 350 })
  assert.ok(d.rough.includes('blurred'))
  assert.deepEqual(kinds(d.pieces), { circle: 1, line: 4 })
  near(d.pieces.find((p) => p.kind === 'circle')!.r, 70, 0.1, 'radius')
  near(d.height, 140, 0.15, 'height')
  // Where the picture lies: 30 pixels to the left of the disc, and 201 or so are left of it at the right.
  near(d.frame[0], -175 - 30, 0.2)
  near(d.frame[2] - d.frame[0], 401, 0.3)
  near(d.frame[3] - d.frame[1], 203, 0.2)
})

test('Too many details are simplified or left out with a note, or refused, and never cut off in silence', () => {
  // 1392 squares around a plate would be 5600 curves.
  const dots =
    (half: number): Paint =>
    (x, y) => {
      if (plate(150, 150, 200, 200, 20)(x, y)) return BLUE
      const far = Math.max(Math.abs((x % 12) - 6), Math.abs((y % 12) - 6))
      return x < 492 && y < 492 && far < half ? RED : WHITE
    }
  // So small that a circle says as much.
  const small = tracePicture(draw(500, 500, dots(2.2), 3)),
    count = kinds(small.pieces)
  assert.ok(small.pieces.length <= 2000)
  assert.ok(count.circle > 1300, JSON.stringify(count))
  assert.deepEqual(small.rough, ['small details simplified'])
  assert.match(traceHint(small), /smallest details had to be simplified or left out/)
  // Larger ones go. The plate stays as it was.
  const large = tracePicture(draw(500, 500, dots(3.4), 3), { width: 200 })
  assert.ok(large.pieces.length < 14, JSON.stringify(kinds(large.pieces)))
  near(large.width, 200, 1e-9)
  assert.ok(large.notes.get('Small detail')! > 1300)
  assert.ok(large.within < 0.3)
  // What makes up the picture cannot be left out.
  const board = draw(600, 600, (x, y) => ((Math.floor(x / 15) + Math.floor(y / 15)) % 2 ? BLUE : WHITE), 1)
  assert.throws(() => tracePicture(board), /too many details/)
})

test('A QR code becomes squares, whatever the size of its pixels', () => {
  const roll = dice(5),
    n = 25,
    dark = Array.from({ length: n }, () => Array.from({ length: n }, () => roll() > 0.5))
  // Its corners, so that all of it is seen.
  for (const [x, y] of [
    [0, 0],
    [n - 1, 0],
    [0, n - 1],
    [n - 1, n - 1],
  ])
    dark[y][x] = true
  const code = (px: number) =>
      draw(
        px,
        px,
        (x, y) => (dark[Math.floor((y * 33) / px) - 4]?.[Math.floor((x * 33) / px) - 4] ? BLACK : WHITE),
        1,
      ),
    want = dark.flat().filter(Boolean).length
  // One, two and four pixels for each square, then five here and six there.
  for (const px of [33, 66, 132, 180]) {
    const d = tracePicture(code(px), { width: n })
    assert.deepEqual(Object.keys(kinds(d.pieces)), ['line'], String(px))
    assert.ok(d.pieces.every((p) => p.kind === 'line' && (p.a[0] === p.b[0] || p.a[1] === p.b[1])))
    assert.deepEqual(d.rough, [])
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        assert.equal(!!d.colorAt([x + 0.5 - n / 2, n / 2 - y - 0.5]), dark[y][x], `${px}: ${x}, ${y}`)
    const [{ painted }] = pictureSketches(d)
    near(painted[0].size, want, px === 180 ? 6 : 1e-6, 'area')
  }
})

test('Small shapes keep their corners, and thin ends stay where they are', () => {
  const at = (paint: (x: number, y: number) => boolean) =>
    tracePicture(draw(60, 60, (x, y) => (paint(x - 30.23, y - 29.61) ? BLUE : WHITE), 8))
  const six = (r: number) => (x: number, y: number) =>
    Math.max(Math.abs(x), Math.abs(x / 2 + y * 0.866), Math.abs(x / 2 - y * 0.866)) < r
  for (const r of [3, 4, 6, 10]) {
    assert.deepEqual(
      kinds(at((x, y) => Math.max(Math.abs(x), Math.abs(y)) < r).pieces),
      { line: 4 },
      `square ${r}`,
    )
    assert.deepEqual(kinds(at((x, y) => Math.hypot(x, y) < r).pieces), { circle: 1 }, `circle ${r}`)
    if (r > 3) assert.deepEqual(kinds(at(six(r)).pieces), { line: 6 }, `six sides ${r}`)
  }
  // A wedge that is cut off where it is two pixels wide. Its sides alone would go on for eight more.
  const wedge = at((x, y) => x > -20 && x < 12 && Math.abs(y) < (20 - x) / 8),
    scale = (wedge.frame[2] - wedge.frame[0]) / 60
  near(wedge.width / scale, 32, 0.3, 'length')
  // And one that is not.
  const spike = at((x, y) => x > -20 && Math.abs(y) < (20 - x) / 8)
  assert.deepEqual(kinds(spike.pieces), { line: 3 })
  near(spike.width / ((spike.frame[2] - spike.frame[0]) / 60), 40, 0.6, 'length')
})

test('The diagonal edges of a chamfered plate survive soft and stepped pixel edges', () => {
  for (const [fine, samples] of [
    [6, undefined],
    [2, CARD],
  ] as const) {
    const part = draw(
      292,
      174,
      (x, y) => {
        const u = Math.abs(x - 144.45),
          v = Math.abs(y - 86.35)
        return u < 120 && v < 64 && u + v < 176 ? BLUE : WHITE
      },
      fine,
      samples,
    )
    const d = tracePicture(part, { width: 120 })
    assert.deepEqual(kinds(d.pieces), { line: 8 })
    const bevels = d.pieces.filter(
      (p) => p.kind === 'line' && Math.abs(p.a[0] - p.b[0]) > 1 && Math.abs(p.a[1] - p.b[1]) > 1,
    )
    assert.equal(bevels.length, 4)
    for (const b of bevels)
      if (b.kind === 'line') {
        near(Math.abs(b.a[0] - b.b[0]), 4, 0.2, 'setback X')
        near(Math.abs(b.a[1] - b.b[1]), 4, 0.2, 'setback Y')
      }
  }
})

test('What cannot be traced is refused in words', () => {
  assert.throws(() => tracePicture(draw(40, 40, () => WHITE, 1)), /only one color/)
  assert.throws(() => tracePicture(draw(40, 40, () => NOTHING, 1)), /only one color/)
  assert.throws(() => tracePicture({ width: 40, height: 40, data: new Uint8Array(100) }), /cannot be read/)
  assert.throws(() => tracePicture({ width: 40.5, height: 2, data: new Uint8Array(324) }), /cannot be read/)
  assert.throws(() => tracePicture({ width: 1, height: 1, data: new Uint8Array(4) }), /too small/)
  const huge = {
    width: 10_000,
    height: 1 + MOST_PIXELS / 10_000,
    data: { length: 4 * (MOST_PIXELS + 10_000) },
  }
  assert.throws(() => tracePicture(huge as Pixels), /50 megapixels/)
  // Random colors: no shapes, but also no endless work.
  const roll = dice(3),
    data = Uint8ClampedArray.from({ length: 4 * 150 * 150 }, (_, i) => (i % 4 < 3 ? roll() * 255 : 255))
  try {
    assert.ok(tracePicture({ width: 150, height: 150, data }).pieces.length <= 2000)
  } catch (e) {
    assert.match((e as Error).message, /details|only one color/)
  }
})

test('Fewer colors on request, and more than were used is said', () => {
  const stripes = draw(
      180,
      60,
      (x) => [20 + 20 * Math.floor(x / 15), 200 - 15 * Math.floor(x / 15), 90, 255],
      2,
    ),
    d = tracePicture(stripes, { colors: 3 })
  assert.ok(d.rough.includes('similar colors joined'))
  assert.equal(pictureSketches(d)[0].painted.length, 3)
})

test('A traced logo becomes solids with the right volume, also in STEP and after a backup', async () => {
  const d = tracePicture(clean, { width: (189 - 10.3) / 2 }),
    [{ path, painted }] = pictureSketches(d, 'Badge'),
    regions = areas(path.sketch!)
  let doc: Drawing = { id: uid(), modified: 0, selected: '', name: 'Badge', features: [], paths: [path] }
  for (const { picks } of painted) {
    const picked = new Set(picks.map((k) => regions.findIndex((r) => r.id === k.id)))
    assert.ok(!picked.has(-1))
    doc = {
      ...doc,
      ...extrudeRegions(doc, {
        ...{ areas: regions, op: 'new', source: [], paths: [], sketchId: path.id, plane: 'xy', level: 0 },
        ...{ picked, height: 4 },
      }),
    }
  }
  const saved = readDrawing(JSON.parse(JSON.stringify(doc))),
    want = 4 * painted.reduce((n, k) => n + k.size, 0)
  const solids = buildSolids(expand(saved.features))
  assert.equal(solids.length, 3)
  near(
    solids.reduce((n, m) => n + m.volume, 0),
    want,
    2,
  )
  const step = (await importSTEP(await exportSTEP(saved.features))) as Shape3D
  try {
    near(measureVolume(step), want, 0.5)
  } finally {
    step.delete()
  }
  assert.equal({ ...base, ...(saved.features[0] as Feature) }.pathLink?.path, path.id)
})

test('Points along a rounded outline become tangent lines and arcs', () => {
  const roll = dice(11),
    x: number[] = [],
    y: number[] = []
  const put = (u: number, v: number) => (x.push(u + 0.02 * (roll() - 0.5)), y.push(v + 0.02 * (roll() - 0.5)))
  for (let k = 0; k < 50; k++) put(k, 0)
  for (let k = 0; k < 24; k++)
    put(50 + 15 * Math.sin((k * Math.PI) / 48), 15 - 15 * Math.cos((k * Math.PI) / 48))
  for (let k = 0; k < 40; k++) put(65, 15 + k)
  const track = { x: Float64Array.from(x), y: Float64Array.from(y), w: new Float64Array(x.length).fill(1) },
    bits = fitTrack({ ...track, closed: false }, 0.02)
  assert.deepEqual(
    bits.map((b) => b.kind),
    ['line', 'arc', 'line'],
  )
  const [first, bend] = bits
  assert.ok(bend.kind === 'arc' && first.kind === 'line')
  near(4 * Math.atan(bend.bulge), Math.PI / 2, 0.004)
  // The line runs into the arc without a corner.
  const chord = Math.atan2(bend.b[1] - bend.a[1], bend.b[0] - bend.a[0]) - 2 * Math.atan(bend.bulge)
  near(chord, Math.atan2(first.b[1] - first.a[1], first.b[0] - first.a[0]), 0.002)
})

test('The size of a picture is known before it is unpacked', () => {
  const bytes = (text: string) => Uint8Array.from(Buffer.from(text, 'hex')),
    pad = '00'.repeat(20)
  assert.deepEqual(pictureInfo(bytes('89504e470d0a1a0a0000000d49484452000001410000007b0802000000' + pad)), {
    type: 'image/png',
    width: 321,
    height: 123,
  })
  assert.deepEqual(pictureInfo(bytes('4749463837614101' + '7b00' + '8100' + pad)), {
    type: 'image/gif',
    width: 321,
    height: 123,
  })
  // With a part for the camera before the one that has the size.
  assert.deepEqual(pictureInfo(bytes('ffd8ffe100064578' + '6966' + 'ffc2001108007b0141' + '03012200' + pad)), {
    type: 'image/jpeg',
    width: 321,
    height: 123,
  })
  assert.deepEqual(
    pictureInfo(
      bytes(
        '52494646' + '52010000' + '57454250' + '56503858' + '0a000000' + '10000000' + '400100' + '7a0000' + pad,
      ),
    ),
    {
      type: 'image/webp',
      width: 321,
      height: 123,
    },
  )
  for (const no of [
    '',
    '3c737667',
    'ffd8ffe1ffff',
    'ffd8' + 'ff'.repeat(60),
    '25504446' + pad + pad,
    '474946123456' + pad + pad,
    '89504e47000000000000000d49484452' + pad,
    '52494646520100005745425058585858' + pad,
  ])
    assert.equal(pictureInfo(bytes(no)), undefined)
})
