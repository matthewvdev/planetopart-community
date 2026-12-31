/**
 * Fonts for text in a sketch: the ones that come with the app, and TTF, OTF, TTC and WOFF files of the person's own.
 *
 *   const font = await loadFont('inter-700')
 *   const own = await openFont(bytes, 'Brand.otf')
 *   font.write('Café', { align: 'center' })       the outlines of the words, for Text.letters in lettering.ts
 *   await compose({ ...words, text: 'Hi' })       a text of a sketch with other words, another font or another size
 *   await fontList()                              what there is to choose from
 *
 * HarfBuzz puts the letters next to each other, as it does in Chrome, Firefox and Android. So kerning, ligatures and
 * accents are right, and so are Arabic, Hebrew, Hindi or Thai with a font that has them. It and a font are loaded when they
 * are first needed. Where letters overlap, as in handwriting, their outlines become one.
 */
import { unzlibSync } from 'fflate'
import { fontsKept, forgetFont, keepFont } from './fontShelf.ts'
import { LONGEST, readLetters, type Align, type Lettering, type Text } from './lettering.ts'
import { boxOf, corners, cubic, inRing, meet, straight, windings, type Part } from './outlines.ts'
import { findRegions, unite, type Region } from './regions.ts'
import {
  add,
  cross,
  distance,
  dot,
  endOf,
  startOf,
  sub,
  tangentAt,
  type Box,
  type Curve,
  type Pt,
} from './sketchTools.ts'
import {
  bezierPath,
  cubicAt,
  pieceCurves,
  speedAt,
  trueEdges,
  type Cubic,
  type Edge,
  type Splines,
} from './smooth.ts'

type Engine = typeof import('harfbuzzjs')
let engine: Promise<Engine> | undefined
const harfbuzz = () =>
  (engine ??= import('harfbuzzjs').catch((e) => {
    engine = undefined
    throw e
  }))

export interface FontInfo {
  key: string
  /** What to call it. */
  name: string
  /** What it is good for, in a word or two. */
  kind: string
  own?: boolean
}
export interface How {
  align?: Align
  level?: 'line' | 'middle'
  /** Extra space between letters, as a share of the height of a capital. */
  gap?: number
}
export interface Written extends Lettering {
  /** Letters this font does not have. */
  missing: string[]
}
export interface Font extends FontInfo {
  write(text: string, how?: How): Written
}

// ---------------------------------------------------------------- the files

interface Known extends FontInfo {
  /** The URL is worked out where the file is needed, so that the build finds it. */
  file: () => string
  axes?: Record<string, number>
}
const files = {
  inter: () => new URL('./fonts/Inter.woff', import.meta.url).href,
  bebas: () => new URL('./fonts/BebasNeue.woff', import.meta.url).href,
  slab: () => new URL('./fonts/RobotoSlab.woff', import.meta.url).href,
  playfair: () => new URL('./fonts/PlayfairDisplay.woff', import.meta.url).href,
  fredoka: () => new URL('./fonts/Fredoka.woff', import.meta.url).href,
  pacifico: () => new URL('./fonts/Pacifico.woff', import.meta.url).href,
  vibes: () => new URL('./fonts/GreatVibes.woff', import.meta.url).href,
  stencil: () => new URL('./fonts/SairaStencilOne.woff', import.meta.url).href,
  mono: () => new URL('./fonts/JetBrainsMono.woff', import.meta.url).href,
}
/** All under the SIL Open Font License or the Apache License, see fonts/LICENSES.txt. The first one is used for new text. */
export const FONTS: Known[] = [
  { key: 'inter-700', name: 'Inter Bold', kind: 'Plain', file: files.inter, axes: { wght: 700, opsz: 32 } },
  { key: 'inter-400', name: 'Inter', kind: 'Plain', file: files.inter, axes: { wght: 400, opsz: 32 } },
  { key: 'bebas-400', name: 'Bebas Neue', kind: 'Tall capitals', file: files.bebas },
  { key: 'slab-700', name: 'Roboto Slab Bold', kind: 'Sturdy', file: files.slab, axes: { wght: 700 } },
  {
    key: 'playfair-700',
    name: 'Playfair Display Bold',
    kind: 'Classic',
    file: files.playfair,
    axes: { wght: 700 },
  },
  { key: 'fredoka-600', name: 'Fredoka', kind: 'Round', file: files.fredoka, axes: { wght: 600 } },
  { key: 'pacifico-400', name: 'Pacifico', kind: 'Brush', file: files.pacifico },
  { key: 'vibes-400', name: 'Great Vibes', kind: 'Handwriting', file: files.vibes },
  { key: 'stencil-400', name: 'Saira Stencil', kind: 'Stencil, to cut right through', file: files.stencil },
  { key: 'mono-700', name: 'JetBrains Mono Bold', kind: 'Numbers', file: files.mono, axes: { wght: 700 } },
]
const loaded = new Map<string, Promise<Font>>()
/** The fonts of the app, then those the person opened on this device. */
export const fontList = async (): Promise<FontInfo[]> => [
  ...FONTS,
  ...(await fontsKept()).map(({ key, name }) => ({ key, name, kind: 'Your font', own: true })),
]

/** get reads the file at a URL. */
export function loadFont(key: string, get: (url: string) => Promise<Uint8Array> = fetchFile): Promise<Font> {
  const there = loaded.get(key)
  if (there) return there
  const known = FONTS.find((f) => f.key === key)
  const font = (async () => {
    if (known) return read(await get(known.file()), known, known.axes)
    const kept = (await fontsKept()).find((f) => f.key === key)
    if (!kept) throw Error('This font is not on this device. Choose another one, or open its file.')
    return read(kept.bytes, { key, name: kept.name, kind: 'Your font', own: true })
  })()
  loaded.set(key, font)
  font.catch(() => loaded.delete(key))
  return font
}
async function fetchFile(url: string): Promise<Uint8Array> {
  const answer = await fetch(url)
  if (!answer.ok) throw Error('This font could not be loaded.')
  return new Uint8Array(await answer.arrayBuffer())
}
/** A font file of the person's own. It stays on this device, also for the next time. */
export async function openFont(bytes: Uint8Array, file = 'Font'): Promise<Font> {
  const font = await read(bytes, { key: '', name: '', kind: 'Your font', own: true, fallback: file })
  loaded.set(font.key, Promise.resolve(font))
  await keepFont({ key: font.key, name: font.name, bytes })
  return font
}
/** Take a font of the person's own off this device. Text that uses it keeps its shape. */
export async function removeFont(key: string): Promise<void> {
  loaded.delete(key)
  await forgetFont(key)
}

/** Everything about a text but its letters. */
export type Wording = Omit<Text, 'letters' | 'fontName'>
/** A text with its letters. before: the text until now, whose letters are used again if only its size or turn changed. */
export async function compose(
  { text, font, size, turn, align, level, gap, flip }: Wording,
  before?: Text,
): Promise<{ words: Text; missing: string[] }> {
  const look = { size, turn, align, level, gap, ...(flip ? { flip } : {}) },
    alike = before && [text, font, align, level, gap].join('\n')
  if (before && alike === [before.text, before.font, before.align, before.level, before.gap].join('\n')) {
    const { fontName, letters } = before
    return { words: { text, font, fontName, ...look, letters }, missing: [] }
  }
  const { name, write } = await loadFont(font),
    { missing, ...letters } = write(text, { align, level, gap })
  return { words: { text, font, fontName: name, ...look, letters }, missing }
}

// ---------------------------------------------------------------- reading one

const big = 60_000_000
const refuse = () => Error('This font file cannot be read. Choose a TTF or OTF file.')
/** The plain font out of a WOFF file, which is the same with its tables packed. */
export function unpack(bytes: Uint8Array): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    kind = bytes.length > 44 ? view.getUint32(0) : 0
  if (bytes.length > big) throw Error('This font file is too large.')
  if (kind === 0x774f4632) throw Error('This is a font for web pages (WOFF2). Choose its TTF or OTF file.')
  // 1.0, OTTO, true and ttcf.
  if ([0x00010000, 0x4f54544f, 0x74727565, 0x74746366].includes(kind)) return bytes
  if (kind !== 0x774f4646) throw refuse()
  const count = view.getUint16(12),
    size = view.getUint32(16)
  if (!count || count > 200 || size > big || 44 + 20 * count > bytes.length) throw refuse()
  const out = new Uint8Array(size),
    to = new DataView(out.buffer),
    power = 2 ** Math.floor(Math.log2(count))
  to.setUint32(0, view.getUint32(4))
  to.setUint16(4, count)
  to.setUint16(6, 16 * power)
  to.setUint16(8, Math.log2(power))
  to.setUint16(10, 16 * (count - power))
  let at = 12 + 16 * count
  for (let i = 0; i < count; i++) {
    const row = 44 + 20 * i,
      [tag, from, packed, full, sum] = [0, 4, 8, 12, 16].map((k) => view.getUint32(row + k))
    if (packed > full || from + packed > bytes.length || at + full > size) throw refuse()
    const part = bytes.subarray(from, from + packed)
    // It never gets more room than the file says it needs.
    out.set(packed < full ? unzlibSync(part, { out: new Uint8Array(full) }) : part, at)
    ;[tag, sum, at, full].forEach((v, k) => to.setUint32(12 + 16 * i + 4 * k, v))
    at += (full + 3) & ~3
  }
  return out
}

/** Scripts that need their own rules. A line is cut where one begins or ends. */
const SCRIPTS = [
  'Arabic',
  'Hebrew',
  'Syriac',
  'Thaana',
  'Nko',
  'Devanagari',
  'Bengali',
  'Gurmukhi',
  'Gujarati',
  'Oriya',
  'Tamil',
  'Telugu',
  'Kannada',
  'Malayalam',
  'Sinhala',
  'Thai',
  'Lao',
  'Tibetan',
  'Myanmar',
  'Khmer',
  'Mongolian',
].map((s) => new RegExp('\\p{Script=' + s + '}', 'u'))
/** Those that are read from the right. */
const LEFTWARD = 5
interface Stretch {
  text: string
  /** Which script, -1 for all others. */
  script: number
}
/** A line as stretches of one script each, in the order they stand on the page from left to right. */
export function stretches(line: string): Stretch[] {
  const out: Stretch[] = []
  for (const c of line) {
    const last = out.at(-1),
      own = SCRIPTS.findIndex((s) => s.test(c)),
      left = last && last.script >= 0 && last.script < LEFTWARD
    // Spaces, signs and accents go with what they follow. Numbers and plain letters do not, next to script from the right.
    if (last && own < 0 && !(left ? /[\p{L}\p{N}]/u : /\p{L}/u).test(c)) last.text += c
    else if (last && last.script === own) last.text += c
    else out.push({ text: c, script: own })
  }
  const leftward = (s: Stretch) => s.script >= 0 && s.script < LEFTWARD,
    first = out.find((s) => /\p{L}/u.test(s.text))
  if (!first || !leftward(first)) {
    // Read from the left, but words from the right that follow each other change places.
    return out
  }
  // What was put at the end of a number or a plain word, such as a space, belongs between it and what follows.
  return out
    .flatMap((s) => {
      const gap = leftward(s) ? undefined : /^(.*?)([\s\p{P}]+)$/su.exec(s.text)
      return gap?.[1]
        ? [
            { ...s, text: gap[1] },
            { text: gap[2], script: s.script },
          ]
        : [s]
    })
    .reverse()
}

function read(
  file: Uint8Array,
  info: FontInfo & { fallback?: string },
  axes: Record<string, number> = {},
): Promise<Font> {
  return harfbuzz().then((hb) => {
    const face = new hb.Face(new hb.Blob(unpack(file))),
      font = new hb.Font(face),
      chars = face.collectUnicodes().length
    if (!chars) throw refuse()
    const has = face.getAxisInfos()
    font.setVariations(
      Object.entries(axes)
        .filter(([k]) => has[k])
        .map(([k, v]) => new hb.Variation(k, v)),
    )
    const named = (id: number) => face.getName(id, 'en').trim(),
      family = named(16) || named(1),
      style = named(17) || named(2),
      name =
        info.name ||
        [family, /^regular$/i.test(style) ? '' : style].filter(Boolean).join(' ').slice(0, 80) ||
        info.fallback!.replace(/\.\w+$/, '').slice(0, 80),
      key = info.key || 'own ' + (name.replace(/[^\w. -]+/g, '') || 'font').slice(0, 70)
    // Numbers as high as capitals, where a font also has others.
    const figures = [new hb.Feature('lnum', 1)]
    /** From top to bottom, but without a swing that goes far below the line. */
    const tall = (c: string) => {
        const g = font.nominalGlyph(c.codePointAt(0)!),
          k = g === undefined ? undefined : font.glyphExtents(g)
        return !k ? 0 : -k.height < 1.05 * k.yBearing ? -k.height : k.yBearing
      },
      capital = tall('H') || tall('E') || 0.7 * face.upem,
      { ascender, descender, lineGap } = font.hExtents(),
      down = Math.max(ascender - descender + lineGap, 1.2 * capital)

    const drawn = new Map<number, Glyph>(),
      groups = new Map<string, string>()
    /** The outlines of a letter, with those that overlap joined, in as few curves as it takes. */
    function glyph(id: number): Glyph {
      const there = drawn.get(id)
      if (there) return there
      const plain = fewer(font.glyphToPath(id), 0.0007 * face.upem),
        path = union(plain, 100 / capital) ?? ccw(plain),
        outlines = readLetters(path),
        made = {
          path,
          box: boxOf(outlines.flatMap((o) => o.parts)),
          rings: outlines.map((o) => o.parts.flatMap(corners)),
        }
      drawn.set(id, made)
      return made
    }
    /** One line of glyphs, beginning at 0. */
    function set(line: string, gap: number, missing: Set<string>) {
      const glyphs: { id: number; at: Pt }[] = []
      let x = 0
      for (const { text } of stretches(line)) {
        const buffer = new hb.Buffer()
        buffer.addText(text)
        buffer.guessSegmentProperties()
        hb.shape(font, buffer, figures)
        const where = buffer.getGlyphPositions()
        buffer.getGlyphInfos().forEach(({ codepoint: id, cluster }, i) => {
          const { xAdvance, xOffset, yOffset } = where[i]
          if (!id) missing.add(String.fromCodePoint(text.codePointAt(cluster)!))
          else glyphs.push({ id, at: [x + xOffset, yOffset] })
          // An accent has no width and stays with its letter.
          if (id) x += xAdvance + (xAdvance ? gap : 0)
        })
      }
      return { glyphs, width: Math.max(0, x - (glyphs.length ? gap : 0)) }
    }
    return {
      key,
      name,
      kind: info.kind,
      ...(info.own ? { own: true } : {}),
      write(text, { align = 'left', level = 'line', gap = 0 } = {}) {
        const missing = new Set<string>(),
          lines = text
            .slice(0, LONGEST)
            .replace(/\r\n?/g, '\n')
            .replace(/\t/g, '    ')
            // Signs that cannot be seen do nothing here but show up as empty boxes.
            .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\ufeff]/g, '')
            .split('\n')
            .map((l) => set(l, gap * capital, missing)),
          top = level === 'middle' ? ((lines.length - 1) * down - capital) / 2 : 0,
          side = { left: 0, center: 0.5, right: 1 }[align],
          widest = Math.max(...lines.map((l) => l.width))
        return {
          capital,
          path: together(
            lines.flatMap(({ glyphs, width }, i) =>
              glyphs.map(({ id, at: [x, y] }) => ({
                glyph: glyph(id),
                id,
                at: [x - side * width, y + top - i * down] as Pt,
              })),
            ),
            100 / capital,
            groups,
          ),
          box: [-side * widest, top - (lines.length - 1) * down, (1 - side) * widest, top + capital],
          missing: [...missing],
        }
      },
    }
  })
}
/** The path of a glyph somewhere else. */
function shift(path: string, x: number, y: number): string {
  let k = 0
  return path.replace(/[A-Z]|-?\d*\.?\d+/g, (s) => {
    if (/[A-Z]/.test(s)) {
      k = 0
      return s
    }
    return String(+(+s + (k++ % 2 ? y : x)).toFixed(3))
  })
}

// ---------------------------------------------------------------- fewer curves

/**
 * TrueType fonts draw every bend with many short curves, a round O with 16 or more. Where one curve does the same within
 * tol it takes their place, so that a word has a third of the sides once it is a solid.
 */
function fewer(path: string, tol: number): string {
  const digits = (p: Pt) => +p[0].toFixed(3) + ',' + +p[1].toFixed(3)
  return readLetters(path)
    .map(({ parts }) => written(simpler(parts, tol), digits))
    .join('')
}
/** An outline as text again. */
function written(list: Part[], digits: (p: Pt) => string): string {
  let out = 'M' + digits(list[0].a)
  list.forEach((p, i) => {
    if (p.kind === 'cubic') out += 'C' + p.p.slice(1).map(digits).join(' ')
    // Z draws the last side, if it is a straight one.
    else if (i < list.length - 1) out += 'L' + digits(p.b)
  })
  return out + 'Z'
}
/** With ink to the left of every outline. TrueType has it on the right, and two letters of a kind each would undo each other. */
function ccw(path: string): string {
  const all = readLetters(path),
    area = all.reduce((sum, { parts }) => {
      const ring = parts.flatMap(corners)
      return sum + ring.reduce((s, p, i) => s + cross(p, ring[(i + 1) % ring.length]) / 2, 0)
    }, 0)
  if (area >= 0) return path
  const digits = (p: Pt) => +p[0].toFixed(3) + ',' + +p[1].toFixed(3)
  return all
    .map(({ parts }) =>
      written(
        parts
          .slice()
          .reverse()
          .map((p) => (p.kind === 'cubic' ? cubic(p.p.slice().reverse() as Cubic) : straight(p.b, p.a))),
        digits,
      ),
    )
    .join('')
}
const ways = (c: Cubic): [Pt, Pt] => {
  // A handle that sits on its end says nothing about the way there. The next one does.
  const pick = (...v: Pt[]) => v.find((w) => Math.hypot(...w) > 1e-6) ?? [0, 0],
    unit = (v: Pt): Pt => [v[0] / (Math.hypot(...v) || 1), v[1] / (Math.hypot(...v) || 1)],
    [a, b, d, e] = c
  return [unit(pick(sub(b, a), sub(d, a), sub(e, a))), unit(pick(sub(e, d), sub(e, b), sub(e, a)))]
}
const angle = (a: Pt, b: Pt) => Math.atan2(cross(a, b), dot(a, b))
export function simpler(parts: Part[], tol: number): Part[] {
  // Where there is a corner, or a straight side, nothing can be joined. Begin there, or else at a tip.
  const smooth = (i: number) => {
    const [p, q] = [parts.at(i - 1)!, parts[i]]
    return p.kind === 'cubic' && q.kind === 'cubic' && Math.abs(angle(ways(p.p)[1], ways(q.p)[0])) < 0.06
  }
  let first = parts.findIndex((_, i) => !smooth(i))
  if (first < 0) {
    const low = Math.min(...parts.map((p) => p.a[1]))
    first = parts.findIndex((p) => p.a[1] === low)
  }
  const list = [...parts.slice(first), ...parts.slice(0, first)],
    out: Part[] = []
  for (let i = 0; i < list.length;) {
    let best = 1,
      made: Part = list[i],
      turn = 0
    for (let n = 2; i + n <= list.length && smooth((first + i + n - 1) % parts.length); n++) {
      const [p, q] = [list[i + n - 2], list[i + n - 1]] as Extract<Part, { kind: 'cubic' }>[]
      if (n === 2) turn = angle(...ways(p.p))
      const more = angle(...ways(q.p))
      // One curve for what bends one way, a quarter turn at most.
      if (more * turn < 0 && Math.min(Math.abs(more), Math.abs(turn)) > 0.02) break
      turn += more
      if (Math.abs(turn) > 1.65) break
      const one = through(
        list.slice(i, i + n).map((k) => (k as typeof p).p),
        tol,
      )
      if (one) [best, made] = [n, cubic(one)]
      else if (n > best + 2) break
    }
    out.push(made)
    i += best
  }
  return out.length > 1 ? out : parts
}
/** One cubic that does what several after each other do, or undefined. */
function through(list: Cubic[], tol: number): Cubic | undefined {
  const [a, d] = [list[0][0], list.at(-1)![3]],
    [u] = ways(list[0]),
    [, v] = ways(list.at(-1)!),
    each = Math.max(3, Math.ceil(16 / list.length)),
    places = list.flatMap((c) => Array.from({ length: each }, (_, k) => cubicAt(c, k / each))).slice(1),
    far = [0]
  for (const [i, p] of [...places, d].entries()) far.push(far[i] + distance(p, i ? places[i - 1] : a))
  const whole = far.at(-1)!
  let at = places.map((_, i) => far[i + 1] / whole),
    c: Cubic | undefined
  for (let round = 0; round < 6; round++) {
    // The lengths of both handles that come closest, by least squares.
    let [xx, xy, yy, xr, yr] = [0, 0, 0, 0, 0]
    places.forEach((p, i) => {
      const t = at[i],
        s = 1 - t,
        [f, g] = [3 * s * s * t, 3 * s * t * t],
        x: Pt = [u[0] * f, u[1] * f],
        y: Pt = [-v[0] * g, -v[1] * g],
        r = sub(p, add([a[0] * (s ** 3 + f), a[1] * (s ** 3 + f)], d, t ** 3 + g))
      ;[xx, xy, yy, xr, yr] = [xx + dot(x, x), xy + dot(x, y), yy + dot(y, y), xr + dot(x, r), yr + dot(y, r)]
    })
    const det = xx * yy - xy * xy
    if (!(det > 1e-12 * xx * yy)) return
    const [m, n] = [(xr * yy - yr * xy) / det, (yr * xx - xr * xy) / det]
    if (!(m > 0.02 * whole && n > 0.02 * whole && m + n < 1.6 * whole)) return
    c = [a, add(a, u, m), add(d, v, -n), d]
    // The place on it that is nearest to each of the others.
    at = places.map((p, i) => {
      const t = at[i],
        w = sub(cubicAt(c!, t), p),
        q = speedAt(c!, t),
        l = dot(q, q)
      return l ? Math.max(0, Math.min(1, t - dot(w, q) / l)) : t
    })
  }
  return c && places.every((p, i) => distance(cubicAt(c!, at[i]), p) <= tol) ? c : undefined
}

// ---------------------------------------------------------------- letters that overlap

/** A letter of a font: its outlines, the box around them, and their corners. */
interface Glyph {
  path: string
  box: Box
  rings: Pt[][]
}
/** The letters of a text where they stand, with one outline around those that lie on each other. known: such groups. */
function together(
  list: { glyph: Glyph; id: number; at: Pt }[],
  k: number,
  known: Map<string, string>,
): string {
  const all = list.filter((l) => l.glyph.path),
    group = all.map((_, i) => i),
    find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])))
  all.forEach(({ glyph: { box: a, rings }, at }, i) => {
    for (let j = 0; j < i; j++) {
      const { glyph, at: from } = all[j],
        [x, y] = sub(from, at),
        b = glyph.box
      if (a[0] > b[2] + x || b[0] + x > a[2] || a[1] > b[3] + y || b[1] + y > a[3] || find(i) === find(j))
        continue
      const others = glyph.rings.map((r) => r.map((p) => add(p, [x, y])))
      if (rings.some((r) => others.some((o) => meet(r, o) || inRing(r[0], o) || inRing(o[0], r))))
        group[find(i)] = find(j)
    }
  })
  const heaps = new Map<number, typeof all>()
  all.forEach((l, i) => heaps.set(find(i), [...(heaps.get(find(i)) ?? []), l]))
  return [...heaps.values()]
    .map((heap) => {
      const [{ glyph, at }] = heap
      if (heap.length < 2) return shift(glyph.path, ...at)
      // While somebody types, the words before stay what they are.
      const key = heap.map((l) => [l.id, ...sub(l.at, at).map((n) => n.toFixed(2))].join(' ')).join('|')
      let path = known.get(key)
      if (path === undefined) {
        const apart = heap.map((l) => shift(l.glyph.path, ...sub(l.at, at))).join('')
        path = union(apart, k) ?? apart
        if (known.size > 300) known.clear()
        known.set(key, path)
      }
      return shift(path, ...at)
    })
    .join('')
}
/** One outline around all that is ink. k: to mm. undefined when nothing overlaps, or when it does not come out right. */
function union(path: string, k: number): string | undefined {
  const splines: Splines = {},
    curves: Curve[] = [],
    big = (p: Pt): Pt => [p[0] * k, p[1] * k],
    outlines = readLetters(path)
  let n = 0
  for (const { parts } of outlines)
    for (const p of parts) {
      const name = 'u' + n++
      if (p.kind === 'cubic') {
        const c = p.p.map(big) as Cubic
        splines[name] = bezierPath(c)
        curves.push(...pieceCurves({ kind: 'bezier', p: c }, name))
      } else if (p.kind === 'line') curves.push({ kind: 'line', a: big(p.a), b: big(p.b), id: name })
    }
  const rings = outlines.map((o) => o.parts.flatMap(corners).map(big)),
    ink = findRegions(curves).filter((r) => windings(rings, r.inside)),
    whole = unite(ink),
    sides = (list: Region[]) => list.reduce((s, r) => s + r.outer.length + r.holes.flat().length, 0),
    area = (list: Region[]) => list.reduce((s, r) => s + r.area, 0)
  // Letters that only stand close to each other have no side in common.
  if (sides(whole) === sides(ink) || Math.abs(area(whole) - area(ink)) > 1e-3 * area(ink)) return
  const digits = (p: Pt) => +(p[0] / k).toFixed(3) + ',' + +(p[1] / k).toFixed(3)
  return whole
    .flatMap((r) => [r.outer, ...r.holes])
    .map((loop) => draw(trueEdges(loop, splines), digits))
    .join('')
}
function draw(edges: Edge[], digits: (p: Pt) => string): string {
  // What is left of a curve can be a single arc. As a cubic it is the same.
  const list = edges.map((e): Part => {
    if (e.kind === 'line') return straight(e.a, e.b)
    if (e.kind === 'spline' && e.poles.length === 4) return cubic(e.poles as Cubic)
    if (e.kind !== 'arc') throw Error('Unexpected curve.')
    const [a, b] = [startOf(e), endOf(e)],
      reach = (4 / 3) * Math.tan((e.sweep * Math.PI) / 720) * e.r
    return cubic([a, add(a, tangentAt(e, 0), Math.abs(reach)), add(b, tangentAt(e, 1), -Math.abs(reach)), b])
  })
  return written(list, digits)
}
