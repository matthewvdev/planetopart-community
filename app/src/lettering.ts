/**
 * Words in a sketch. A text is one thing and hangs on one point, however many curves its letters have. A design carries
 * the outlines of the letters with it, so it looks the same on every device, also where the font is missing. The font is
 * only needed to write other words: see fonts.ts.
 *
 *   textCurves('t5', text, at)    all letters as curves. Their names say whose they are: t5_0, t5_1, t5_2~0a ...
 *   textSplines('t5', text, at)   the Bézier curves behind them, for STEP
 *   textOf('t5_2~0a')             't5'
 *   inked(text, at, p)            whether there is ink at p, and not the inside of an O
 *
 * Pure functions, millimetres and degrees.
 */
import { boxOf, corners, cubic, mapPart, move, piecesOf, straight, windings } from './outlines.ts'
import type { Matrix, Outline, Part } from './outlines.ts'
import { add, sub, type Box, type Curve, type Pt } from './sketchTools.ts'
import { bezierPath, ownerOf, pieceCurves, type Piece, type Splines } from './smooth.ts'

/** The outlines of written words, in units of the font, Y up, seen from the point they hang on. */
export interface Lettering {
  /** How high a capital letter is. */
  capital: number
  /** Closed outlines as M, L, Q, C and Z with absolute numbers. What they go around is ink, unless they undo each other. */
  path: string
  /** Left, bottom, right and top of the lines, spaces included. */
  box: Box
}
export type Align = 'left' | 'center' | 'right'
export interface Text {
  text: string
  /** The name of the font, as fonts.ts knows it, and what to call it where it does not. */
  font: string
  fontName: string
  /** mm. The height of a capital letter. */
  size: number
  /** Degrees. */
  turn: number
  align: Align
  /** Where the point is: on the first line, or half way up. */
  level: 'line' | 'middle'
  /** Extra space between letters, as a share of the size. */
  gap: number
  /** Read from behind. */
  flip?: boolean
  letters: Lettering
}
export const LONGEST = 500

/** The text a curve is part of. Other curves only have themselves. */
export const textOf = (id = '') => {
  const name = ownerOf(id),
    k = name.indexOf('_')
  return k < 0 ? name : name.slice(0, k)
}

/** Curves without the letters among them. Nobody wants to snap to every corner of a word. */
export const withoutText = (curves: Curve[]) => curves.filter((c) => textOf(c.id) === ownerOf(c.id))

// ---------------------------------------------------------------- outlines

/** What a path of letters says. Only what fonts.ts writes: absolute M, L, Q, C and Z. */
export function readLetters(path: string): Outline[] {
  const out: Outline[] = []
  let now: Pt = [0, 0],
    begin = now,
    parts: Part[] = []
  for (const [, kind, rest] of path.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const v = (rest.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number),
      p = (i: number): Pt => [v[2 * i], v[2 * i + 1]]
    if (kind === 'M') begin = now = p(0)
    else if (kind === 'L') parts.push(straight(now, (now = p(0))))
    else if (kind === 'C') parts.push(cubic([now, p(0), p(1), (now = p(2))]))
    else if (kind === 'Q') {
      const [a, by, b] = [now, p(0), p(1)]
      parts.push(cubic([a, add(a, sub(by, a), 2 / 3), add(b, sub(by, b), 2 / 3), b]))
      now = b
    } else {
      if (now[0] !== begin[0] || now[1] !== begin[1]) parts.push(straight(now, begin))
      if (parts.length) out.push({ parts, closed: true })
      parts = []
    }
  }
  return out
}
const known = new Map<string, Outline[]>()
function lettersOf(path: string): Outline[] {
  const there = known.get(path) ?? readLetters(path)
  if (known.size > 40) known.delete(known.keys().next().value!)
  known.set(path, there)
  return there
}
/** From units of the font to where the text stands. */
export function placeOf({ size, turn, flip, letters }: Text, at: Pt): Matrix {
  const k = size / letters.capital,
    [c, s] = [Math.cos((turn * Math.PI) / 180) * k, Math.sin((turn * Math.PI) / 180) * k],
    side = flip ? -1 : 1
  return [side * c, side * s, -s, c, at[0], at[1]]
}
/** What was worked out for a text, for as long as it stays the same and in its place. */
interface Made {
  at: Pt
  pieces: Piece[]
  curves?: Curve[]
  rings?: Pt[][]
}
const made = new WeakMap<Text, Made>()
function make(text: Text, at: Pt): Made {
  let k = made.get(text)
  if (k && k.at[0] === at[0] && k.at[1] === at[1]) return k
  const m = placeOf(text, at),
    // Fonts have whole numbers, so any place can be off by a half.
    grain = (0.75 * text.size) / text.letters.capital
  k = {
    at,
    pieces: lettersOf(text.letters.path).flatMap((o) =>
      piecesOf({ closed: true, parts: o.parts.map((p) => mapPart(p, m)) }, grain),
    ),
  }
  made.set(text, k)
  return k
}
export const letterPieces = (text: Text, at: Pt): Piece[] => make(text, at).pieces
export function textCurves(id: string, text: Text, at: Pt): Curve[] {
  const k = make(text, at)
  if (!k.curves || !k.curves[0]?.id?.startsWith(id + '_'))
    k.curves = k.pieces.flatMap((p, i) => pieceCurves(p, id + '_' + i))
  return k.curves
}
export const textSplines = (id: string, text: Text, at: Pt): Splines =>
  Object.fromEntries(
    make(text, at).pieces.flatMap((p, i) => (p.kind === 'bezier' ? [[id + '_' + i, bezierPath(p.p)]] : [])),
  )
export function inked(text: Text, at: Pt, p: Pt): boolean {
  const k = make(text, at)
  if (!k.rings) {
    const m = placeOf(text, at)
    k.rings = lettersOf(text.letters.path).map((o) => o.parts.flatMap(corners).map((q) => move(m, q)))
  }
  return windings(k.rings, p) !== 0
}
/** The four corners of the lines, the first one at the start of the last line: for a frame, and to grab it. */
export function frameOf(text: Text, at: Pt): Pt[] {
  const [a, b, c, d] = text.letters.box,
    m = placeOf(text, at)
  return [
    [a, b],
    [c, b],
    [c, d],
    [a, d],
  ].map((p) => move(m, p as Pt))
}
/** What the letters themselves take up, without the spaces, as if they stood upright at 0, 0. mm. */
export function inkBox(text: Text): Box {
  const k = text.size / text.letters.capital
  return boxOf(lettersOf(text.letters.path).flatMap((o) => o.parts)).map((v) => v * k) as Box
}

// ---------------------------------------------------------------- files

const number = (n: unknown, lo: number, hi: number) =>
  typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi
/** Whether a text from a file can be trusted. */
export function validText(v: unknown): v is Text {
  const t = v as Text,
    l = t?.letters
  return (
    !!t &&
    typeof t.text === 'string' &&
    t.text.length <= LONGEST &&
    typeof t.font === 'string' &&
    /^[\w. -]{1,80}$/.test(t.font) &&
    typeof t.fontName === 'string' &&
    t.fontName.length <= 80 &&
    number(t.size, 0.1, 10_000) &&
    number(t.turn, -360, 360) &&
    ['left', 'center', 'right'].includes(t.align) &&
    ['line', 'middle'].includes(t.level) &&
    number(t.gap, -1, 10) &&
    (t.flip === undefined || typeof t.flip === 'boolean') &&
    !!l &&
    number(l.capital, 1, 1e6) &&
    typeof l.path === 'string' &&
    l.path.length > 0 &&
    l.path.length <= 1_000_000 &&
    /^M[MLQCZ\d.,\s-]*Z$/.test(l.path) &&
    Array.isArray(l.box) &&
    l.box.length === 4 &&
    l.box.every((n) => number(n, -1e7, 1e7))
  )
}
