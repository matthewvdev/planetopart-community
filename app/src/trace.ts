/**
 * A picture as sketch curves: a logo, a drawing on paper, a silhouette. PNG, JPG or WebP, once the browser has read it.
 *
 *   const pixels = await pixelsOf(bytes)              see pictureFile.ts
 *   const d = tracePicture(pixels, { width: 60 })     60 mm wide, Y up, centered
 *   pictureSketches(d, 'Logo')                        the path of a design, and which areas have which color. As svgSketches()
 *   traceHint(d)                                      how close it is, in a sentence for the person
 *
 * It tells the flat colors apart, follows the borders between them, and finds the lines, arcs, circles and ellipses these
 * borders were drawn with. A soft edge says where the border runs to about a twentieth of a pixel, so a clean logo comes out
 * as if somebody had drawn it again. Two colors that touch share their border, so nothing overlaps and no gap is left.
 *
 * Pure functions without a browser, so they also run in a worker and in tests.
 */
import { fitTrack, scatter, type Bit, type Track } from './arcFit.ts'
import { boxOf, oval, straight, type Part } from './outlines.ts'
import { LIMIT } from './pathTypes.ts'
import { prepare, type Pixels, type Prepared } from './pictures.ts'
import {
  add,
  arcBulge,
  distance,
  dot,
  nearest as nearestOn,
  sub,
  type Box,
  type Curve,
  type Pt,
} from './sketchTools.ts'
import type { Piece } from './smooth.ts'

export interface TraceOptions {
  /** mm. How wide or how high all of it should be. Left out, its longer side is 100 mm. */
  width?: number
  height?: number
  /** Colors to tell apart at most. Left out, as many as there are, up to 8. */
  colors?: number
  /** Specks smaller than this many pixels belong to what is around them. */
  speck?: number
  /** Auto removes white paper. True keeps paper, false removes the prevailing border color. */
  background?: boolean
  /** Keep page Y down when the working plane itself faces into a solid. */
  intoPage?: boolean
}
/** Colors a picture can be taken apart into. */
export const MOST_COLORS = 12
/** Why the curves are only close to what was drawn. */
export type Rough =
  'photo' | 'no soft edges' | 'blurred' | 'few pixels' | 'similar colors joined' | 'small details simplified'
export interface TracedPicture {
  /** Lines, arcs, circles and ellipses in mm. Every border is there once, also where two colors touch. */
  pieces: Piece[]
  /** mm, measured around the curves. */
  width: number
  height: number
  /** A picture never says how large it was meant to be. */
  sure: false
  /** What was left out, and how often. The same words as for an SVG file. */
  notes: Map<string, number>
  /** mm. Nineteen of twenty places on the borders are no further than this from the curves. */
  within: number
  /** Nothing in it for a clean picture with soft edges. */
  rough: Rough[]
  /** mm. Where the picture lies under the curves, to show it there. */
  frame: Box
  /** The color at a place, as #rrggbb. undefined where there is only paper, or nothing. */
  colorAt(p: Pt): string | undefined
}

// ---------------------------------------------------------------- colors

/** Four numbers per color: red, green and blue as far as they cover, then how much that is. Mixing is a straight line in it. */
type Color = [number, number, number, number]
const NONE: Color = [0, 0, 0, 0]
interface Canvas {
  w: number
  h: number
  c: Uint8Array
  /** How much one flat color differs from pixel to pixel. */
  noise: number
  /** Whether a pixel is like those beside it. */
  flat: Uint8Array
}
function canvasOf({ width: w, height: h, data }: Pixels): Canvas {
  const n = w * h,
    c = new Uint8Array(4 * n)
  for (let i = 0; i < 4 * n; i += 4) {
    const a = data[i + 3] ?? 255
    c[i] = (data[i] * a) / 255
    c[i + 1] = (data[i + 1] * a) / 255
    c[i + 2] = (data[i + 2] * a) / 255
    c[i + 3] = a
  }
  // The largest step to a neighbour, for every pixel.
  const steps = new Uint8Array(n),
    count = new Uint32Array(256)
  const step = (i: number, j: number) => {
    let d = 0
    for (let k = 0; k < 4; k++) d = Math.max(d, Math.abs(c[4 * i + k] - c[4 * j + k]))
    if (d > steps[i]) steps[i] = d
    if (d > steps[j]) steps[j] = d
  }
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      if (x + 1 < w) step(i, i + 1)
      if (y + 1 < h) step(i, i + w)
    }
  for (const s of steps) count[s]++
  let noise = 0,
    seen = count[0]
  while (seen < 0.6 * n && noise < 255) seen += count[++noise]
  noise = Math.min(noise, 24)
  const most = Math.max(8, 2 * noise + 6)
  return { w, h, c, noise, flat: steps.map((s) => (s <= most ? 1 : 0)) }
}
const colorAt = ({ c }: Canvas, i: number): Color => [c[4 * i], c[4 * i + 1], c[4 * i + 2], c[4 * i + 3]]
const far = (a: Color, b: Color) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3])

interface Pot {
  n: number
  sum: Color
}
const mean = ({ n, sum }: Pot): Color => sum.map((v) => v / n) as Color
/** Colors of these pixels in groups of nearly the same, the largest first. */
function pots(p: Canvas, take: (i: number) => boolean, near: number): Pot[] {
  const bins = new Map<number, Pot>()
  for (let i = 0; i < p.w * p.h; i++) {
    if (!take(i)) continue
    const c = colorAt(p, i),
      key = ((c[0] >> 3) << 15) | ((c[1] >> 3) << 10) | ((c[2] >> 3) << 5) | (c[3] >> 3),
      bin = bins.get(key)
    if (bin) {
      bin.n++
      for (let k = 0; k < 4; k++) bin.sum[k] += c[k]
    } else bins.set(key, { n: 1, sum: c })
  }
  const out: { pot: Pot; mid: Color }[] = []
  for (const bin of [...bins.values()].sort((a, b) => b.n - a.n)) {
    const c = mean(bin)
    let best = near,
      to: (typeof out)[number] | undefined
    for (const o of out) {
      const d = far(o.mid, c)
      if (d < best) [best, to] = [d, o]
    }
    if (!to) {
      if (out.length < 400) out.push({ pot: { n: bin.n, sum: [...bin.sum] }, mid: c })
      continue
    }
    to.pot.n += bin.n
    for (let k = 0; k < 4; k++) to.pot.sum[k] += bin.sum[k]
  }
  return out.map((o) => o.pot).sort((a, b) => b.n - a.n)
}
/** How far a color is from any mixture of two, and how much of the second is in it. */
function mixture(c: Color, a: Color, b: Color): { off: number; share: number } {
  let [ab, ac] = [0, 0]
  for (let k = 0; k < 4; k++) {
    const d = b[k] - a[k]
    ab += d * d
    ac += d * (c[k] - a[k])
  }
  const share = ab ? Math.max(0, Math.min(1, ac / ab)) : 0
  let off = 0
  for (let k = 0; k < 4; k++) off += (c[k] - a[k] - share * (b[k] - a[k])) ** 2
  return { off: Math.sqrt(off), share }
}
/** noise: of the picture as it came. soft: pixels an edge is wide. */
function paletteOf(
  p: Canvas,
  most: number,
  grain: number,
  soft: number,
  noise: number,
): { colors: Color[]; joined: boolean } {
  const all = p.w * p.h,
    near = 18 + Math.min(50, 2.6 * noise),
    // Away from every edge. The middle of a thin soft line is as flat, but neither ink nor paper.
    edge = around(
      Uint16Array.from(p.flat, (f) => 1 - f),
      p.w,
      p.h,
      Math.ceil(soft / 2),
    ),
    few = Math.max(6 * grain * grain, all * 4e-5)
  const list = pots(p, (i) => !edge[i], near).filter((k) => k.n >= few)
  let joined = false
  // Too many: the two that are most alike become one, and small ones give way before large ones.
  const join = (limit: number) => {
    while (list.length > limit) {
      let [best, x, y] = [Infinity, 0, 1]
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++) {
          const d = far(mean(list[i]), mean(list[j])) ** 2 * Math.sqrt(Math.min(list[i].n, list[j].n))
          if (d < best) [best, x, y] = [d, i, j]
        }
      const [a, b] = [list[x], list[y]]
      if (far(mean(a), mean(b)) > 1.6 * near) joined = true
      a.n += b.n
      a.sum = a.sum.map((v, k) => v + b.sum[k]) as Color
      list.splice(y, 1)
    }
  }
  // Counting all pairs of hundreds takes long, and most of them are shades of a photo.
  if (list.length > 60) list.splice(60)
  // Those that are nearly the same.
  for (let i = 1; i < list.length; i++) {
    const to = list.slice(0, i).findIndex((k) => far(mean(k), mean(list[i])) < near)
    if (to < 0) continue
    list[to].n += list[i].n
    list[to].sum = list[to].sum.map((v, k) => v + list[i].sum[k]) as Color
    list.splice(i--, 1)
  }
  join(most + 3)
  // Thin lines have no flat pixel at all. What no mixture explains is a color of its own.
  for (let tries = 0; tries < 3; tries++) {
    const out = list.map(mean)
    const odd = pots(
      p,
      (i) => {
        if (!edge[i]) return false
        const c = colorAt(p, i)
        for (let a = 0; a < out.length; a++)
          for (let b = a; b < out.length; b++) if (mixture(c, out[a], out[b]).off < 40 + noise) return false
        return true
      },
      40,
    ).filter((k) => k.n >= 1.5 * few)
    if (!odd.length) break
    // The one furthest from all others is the ink, those between are its soft edges.
    const apart = (k: Pot) => Math.min(...out.map((o) => far(o, mean(k))), 1e9)
    list.push(odd.slice(0, 12).reduce((a, b) => (apart(b) > apart(a) ? b : a)))
  }
  join(most)
  return { colors: list.map(mean), joined }
}

/** For every pixel which colors are nearer than r, a bit for each. */
function around(own: Uint16Array, w: number, h: number, r: number): Uint16Array {
  let now = own
  for (const [step, inside] of [
    [1, (i: number, j: number) => Math.floor(i / w) === Math.floor(j / w)],
    [w, () => true],
  ] as const)
    // Steps of 1, 2, 4 reach 7 pixels in three rounds.
    for (let far = 0, k = 1; far < r; far += k, k = Math.min(2 * k, r - far)) {
      const next = now.slice(),
        d = k * step
      for (let i = 0; i + d < w * h; i++) {
        if (!inside(i, i + d)) continue
        next[i] |= now[i + d]
        next[i + d] |= now[i]
      }
      now = next
    }
  return now
}
/** Which color each pixel belongs to. A pixel on a soft edge goes to the side that has more of it. */
function sortPixels(p: Canvas, colors: Color[], soft: number): Uint8Array {
  const { w, h, flat } = p,
    out = new Uint8Array(w * h),
    own = new Uint16Array(w * h)
  const nearest = (c: Color) => {
    let [best, to] = [Infinity, 0]
    for (let k = 0; k < colors.length; k++) {
      const d = far(c, colors[k])
      if (d < best) [best, to] = [d, k]
    }
    return to
  }
  // Any whole number can be a color, also -1.
  let last = NaN,
    before = 0
  for (let i = 0; i < w * h; i++) {
    if (!flat[i]) continue
    const key = p.c[4 * i] | (p.c[4 * i + 1] << 8) | (p.c[4 * i + 2] << 16) | (p.c[4 * i + 3] << 24)
    if (key !== last) [last, before] = [key, nearest(colorAt(p, i))]
    out[i] = before
    own[i] = 1 << before
  }
  const near = around(own, w, h, soft),
    wide = around(near, w, h, soft),
    room = 14 + p.noise,
    lists = new Map<number, number[]>()
  for (let i = 0; i < w * h; i++) {
    if (flat[i]) continue
    const c = colorAt(p, i),
      // Two colors that are near say what it is a mixture of.
      bits = near[i] & (near[i] - 1) ? near[i] : wide[i]
    let beside = lists.get(bits)
    if (!beside) lists.set(bits, (beside = colors.flatMap((_, k) => (bits & (1 << k) ? [k] : []))))
    let [best, to] = [Infinity, 0]
    const look = (a: number, b: number, extra: number) => {
      const { off, share } = mixture(c, colors[a], colors[b])
      if (off + extra < best) [best, to] = [off + extra, share < 0.5 ? a : b]
    }
    for (const a of beside) for (const b of beside) if (a <= b) look(a, b, 0)
    // Something thin, or a color that has no flat place near here.
    if (best > room)
      for (let b = 0; b < colors.length; b++) {
        for (const a of beside) look(a, b, room / 2)
        if (!beside.length) for (let a = b; a < colors.length; a++) look(a, b, a === b ? 0 : room / 2)
      }
    out[i] = to
  }
  return out
}
/** Specks become what is mostly around them. */
function clean(label: Uint8Array, w: number, h: number, least: number) {
  const n = w * h,
    seen = new Int32Array(n).fill(-1),
    stack = new Int32Array(n)
  for (let round = 0; round < 3; round++) {
    let found = false
    seen.fill(-1)
    for (let s = 0; s < n; s++) {
      if (seen[s] >= 0) continue
      const own = label[s],
        around = new Map<number, number>()
      let [size, k] = [1, 0]
      stack[0] = s
      seen[s] = s
      while (k < size) {
        const i = stack[k++],
          x = i % w
        for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
          if (j < 0 || j >= n) continue
          if (label[j] !== own) around.set(label[j], (around.get(label[j]) ?? 0) + 1)
          else if (seen[j] < 0) {
            seen[j] = s
            stack[size++] = j
          }
        }
      }
      if (size >= least || !around.size) continue
      const [to] = [...around].reduce((a, b) => (b[1] > a[1] ? b : a))
      for (let m = 0; m < size; m++) label[stack[m]] = to
      found = true
    }
    if (!found) return
  }
}

// ---------------------------------------------------------------- borders

/** A border between two colors, or all around one. */
interface Border {
  track: Track
  /** Where it begins and ends, for one that is not closed: a place where three colors meet. */
  from?: number
  to?: number
  /** Along the sides of the pixels, where that is what the picture is made of. */
  stairs?: Bit[]
}
/** right, down, left, up. */
const STEP = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
]
/**
 * All borders of a picture. around: the color that everything outside of it has, or 255 for its frame. plain: the same picture
 * before it got four pixels for each.
 */
function borders(
  p: Canvas,
  label: Uint8Array,
  colors: Color[],
  around: number,
  kind: Prepared,
  plain?: Canvas,
): { list: Border[]; knots: Map<number, Pt> } {
  const { w, h } = p,
    { soft, edge, square } = kind,
    W = w + 2,
    H = h + 2,
    at = new Uint8Array(W * H).fill(around),
    // Further than this from all mixtures of two colors is neither of them.
    odd = 60 + 2 * p.noise
  for (let y = 0; y < h; y++) at.set(label.subarray(y * w, (y + 1) * w), (y + 1) * W + 1)
  // Corner (x, y) is up and left of pixel (x, y) of that larger picture.
  const corner = (x: number, y: number) => y * W + x,
    seen = new Uint8Array(2 * W * H),
    // Each stretch between two corners by the corner at its left or upper end: 0 across, 1 down.
    name = (v: number, d: number) =>
      d === 0 ? 2 * v : d === 1 ? 2 * v + 1 : d === 2 ? 2 * (v - 1) : 2 * (v - W) + 1,
    there = (v: number, d: number) =>
      d === 0
        ? at[v - W] !== at[v]
        : d === 1
          ? at[v - 1] !== at[v]
          : d === 2
            ? at[v - W - 1] !== at[v - 1]
            : at[v - W - 1] !== at[v - W],
    ways = (v: number) => [0, 1, 2, 3].filter((d) => there(v, d))
  const isKnot = (v: number) => {
    const n = ways(v).length
    return n === 3 || (n === 4 && at[v - W - 1] !== at[v] && at[v - W] !== at[v - 1])
  }
  /** What a pixel would be as a mixture of color a and color b, and how far it is from being one. */
  const mixed = (i: number, a: number, b: number) => {
    const x = (i % W) - 1,
      y = Math.floor(i / W) - 1
    if (x < 0 || y < 0 || x >= w || y >= h) return { off: 0, share: at[i] === b ? 1 : 0 }
    return mixture(colorAt(p, y * w + x), colors[a] ?? NONE, colors[b] ?? NONE)
  }
  const share = (i: number, a: number, b: number) => mixed(i, a, b).share
  /** Where four pixels of two colors meet: whether those at the upper left and lower right hang together. */
  const slants = (v: number) => {
    const [a, b] = [at[v], at[v - 1]]
    if (at[v - W - 1] !== a) return false
    if (at[v - W] !== b) return true
    return share(v - W - 1, a, b) + share(v, a, b) + share(v - W, a, b) + share(v - 1, a, b) < 2
  }
  /** The way on at a corner, having come along d. */
  const onward = (v: number, d: number): number => {
    const list = ways(v),
      back = (d + 2) % 4
    if (list.length === 2) return list[0] === back ? list[1] : list[0]
    // Up goes with right and left with down, or up with left and right with down.
    return slants(v) ? [3, 2, 1, 0][back] : [1, 0, 3, 2][back]
  }
  /**
   * The place where the border crosses a row of the picture as it came. The pixels it was drawn with say that to the last bit:
   * each has as much of a color as the color covers of it. undefined where something else is near.
   */
  const placeIn = (q: Canvas, [px, py]: Pt, n: Pt, a: number, b: number): Pt | undefined => {
    const [x, y] = [(px - 1) / 2, (py - 1) / 2],
      level = n[0] !== 0,
      way = n[0] + n[1],
      line = Math.floor(level ? y : x),
      from = level ? x : y,
      // Between two pixels. The ones on the side of a are the way back from here.
      ref = Math.round(from),
      long = level ? q.w : q.h
    let [by, soft] = [0, 0]
    for (const [own, other, go] of [
      [a, b, -way],
      [b, a, way],
    ]) {
      let before = 1
      for (let i = go > 0 ? ref : ref - 1, m = 0; ; m++, i += go) {
        const out = i < 0 || i >= long
        if (out && own === around) break
        if (out || m > 3) return
        const { off, share } = mixture(
          colorAt(q, level ? line * q.w + i : i * q.w + line),
          colors[own],
          colors[other],
        )
        if (off > 16 + q.noise || share > before + 0.02) return
        if (share < 0.02) break
        // An edge that runs across takes two pixels at most. Any more, and a corner is near.
        if (share < 0.98 && ++soft > 2) return
        by += go * share
        before = share
      }
    }
    const at = 2 * (ref + by) + 1,
      center = 2 * line + 2
    return Math.abs(ref + by - from) < 1.6 ? (level ? [at, center] : [center, at]) : undefined
  }
  /** The place where the border crosses the way between the two pixels beside a stretch, from corner v along d. */
  const place = (v: number, d: number): Place => {
    const [l, r] =
        d === 0 ? [v - W, v] : d === 1 ? [v, v - 1] : d === 2 ? [v - 1, v - W - 1] : [v - W - 1, v - W],
      x = v % W,
      y = Math.floor(v / W),
      // The middle of the stretch, and the way from its left pixel to its right one.
      p: Pt = [x + STEP[d][0] / 2, y + STEP[d][1] / 2],
      n: Pt = [(r % W) - (l % W), Math.floor(r / W) - Math.floor(l / W)],
      [a, b] = [at[l], at[r]]
    if (a === 255 || b === 255) return { p, across: n, sure: true }
    const better = plain && placeIn(plain, p, n, a, b)
    if (better) return { p: better, across: n, sure: true, exact: true }
    // All that is of the other color on either side moves it by as much.
    let by = 0,
      sure = true
    for (const [first, own, other, way] of [
      [l, a, b, -1],
      [r, b, a, 1],
    ] as const) {
      const go = (n[0] + n[1] * W) * way
      let before = 1
      for (let i = first, m = 0; m < 2 + soft; m++, i += go) {
        if (i < 0 || i >= W * H || at[i] !== own) {
          // Something else begins here before this side is of one color.
          if (before > 0.15) sure = false
          break
        }
        const { off, share: s } = mixed(i, own, other)
        // The rest of a speck.
        if (off > odd) {
          sure = false
          break
        }
        if (s > before + 0.02 || s < 0.03) break
        by += way * s
        before = s
      }
    }
    return { p: add(p, n, by), across: n, sure }
  }
  /** How much of the space between two sides that meet at q is of color b and not of a. See Track. 0 if a third color is near. */
  const missing = (q: Pt, between: (p: Pt) => boolean, a: number, b: number, from?: Pt) => {
    // The pixels as they came say it best.
    const by = plain ? 2 : 1,
      way = from && sub(q, from),
      [cx, cy] = way ? add(from, way, 0.5) : q,
      far = (1.5 * soft + (way ? Math.hypot(...way) / 2 : 0)) / by,
      own = (u: number, v: number) => {
        if (!plain) return at[(v + 1) * W + u + 1]
        const i = 2 * (v * W + u) + W + 1
        // All four of it.
        return at[i] === at[i + 1] && at[i] === at[i + W] && at[i] === at[i + W + 1] ? at[i] : -1
      }
    let [sum, m] = [0, 1]
    for (let v = Math.floor((cy - 1) / by - far); v <= (cy - 1) / by + far; v++)
      for (let u = Math.floor((cx - 1) / by - far); u <= (cx - 1) / by + far; u++) {
        if (way && dot(sub([(u + 0.5) * by + 1, (v + 0.5) * by + 1], from), way) < 0) continue
        // Points spread evenly, and in each pixel others. The same ones would all be wrong by as much along a side.
        let n = 0
        for (let k = 0; k < 32; k++, m++)
          if (between([(u + ((m * 0.7548776662) % 1)) * by + 1, (v + ((m * 0.569840291) % 1)) * by + 1])) n++
        // What an edge that is out of focus lacks inside is outside of it. Around a thin tip there can be other things.
        if (!n && from) continue
        const out = u < 0 || v < 0 || u >= w / by || v >= h / by,
          c = out ? around : own(u, v)
        if (c !== a && c !== b && c !== -1) return 0
        sum +=
          n / 32 -
          (out ? +(c === a) : 1 - mixture(colorAt(plain ?? p, (v * w) / by + u), colors[a], colors[b]).share)
      }
    return sum * by * by
  }
  const list: Border[] = [],
    knots = new Map<number, Pt>()
  const follow = (start: number, d: number) => {
    let stairs: Bit[] | undefined
    const points: Place[] = [],
      // The colors to the right of the way and to its left. With Y down the right one is where arcFit has its left.
      [own, other] =
        d === 0
          ? [at[start], at[start - W]]
          : d === 1
            ? [at[start - 1], at[start]]
            : d === 2
              ? [at[start - W - 1], at[start - 1]]
              : [at[start - W], at[start - W - 1]]
    // Where the way turns.
    const turns: Pt[] = [],
      spot = (k: number): Pt => [k % W, Math.floor(k / W)]
    let v = start,
      closed = false
    for (;;) {
      seen[name(v, d)] = 1
      if (!square) points.push(place(v, d))
      v += STEP[d][0] + STEP[d][1] * W
      if (isKnot(v)) break
      const next = onward(v, d)
      if (next !== d) turns.push(spot(v))
      d = next
      if (seen[name(v, d)]) {
        closed = true
        break
      }
    }
    // A square of a few pixels without soft edges would do as a circle too, but this is what can be seen.
    if (square || (closed && edge === 1 && turns.length === 4)) {
      const list = closed ? turns : [spot(start), ...turns, spot(v)]
      stairs = list.flatMap((a, i): Bit[] => (closed || i ? [{ kind: 'line', a: list.at(i - 1)!, b: a }] : []))
    }
    const track = trackOf(edge === 1 ? steps(points, closed) : points, closed, Math.round(soft / 2))
    if (own !== 255 && other !== 255)
      track.missing = (q, between, left, from) =>
        left ? missing(q, between, own, other, from) : missing(q, between, other, own, from)
    list.push({ track, ...(closed ? {} : { from: start, to: v }), ...(stairs && { stairs }) })
    if (!closed) for (const k of [start, v]) knots.set(k, spot(k))
  }
  for (let y = 1; y < H; y++)
    for (let x = 1; x < W; x++) {
      const v = corner(x, y)
      if (at[v] === at[v - 1] && at[v] === at[v - W] && at[v] === at[v - W - 1]) continue
      if (isKnot(v)) for (const d of ways(v)) if (!seen[name(v, d)]) follow(v, d)
    }
  for (let y = 1; y < H; y++)
    for (let x = 1; x < W; x++) {
      const v = corner(x, y)
      for (const d of [0, 1]) if (there(v, d) && !seen[name(v, d)]) follow(v, d)
    }
  return { list, knots }
}
/**
 * Without soft edges a slanted line is a flight of steps. It runs through the middle of each step, and what is left and right
 * of there says nothing. A side between two corners is no step.
 */
function steps(points: Place[], closed: boolean): Place[] {
  const n = points.length,
    level = (i: number) => points[(i + n) % n].across[0] === 0,
    // Stretches of the same direction, each with where it ends.
    runs: { from: number; to: number }[] = []
  let first = 0
  if (closed) while (first < n && level(first) === level(first - 1)) first++
  if (first === n) return points
  for (let i = first; i < first + n;) {
    let to = i + 1
    while (to < first + n && level(to) === level(i)) to++
    runs.push({ from: i, to })
    i = to
  }
  const out = points.map((k) => ({ ...k })),
    m = runs.length,
    size = (k: number) => runs[(k + m) % m].to - runs[(k + m) % m].from,
    way = (k: number, side: 0 | 1) => {
      const run = runs[(k + m) % m],
        [a, b] = [points[run.from % n], points[(run.to - 1) % n]]
      return Math.sign(b.p[side] - a.p[side]) || Math.sign(side === 1 ? -a.across[0] : a.across[1])
    }
  runs.forEach(({ from, to }, k) => {
    const l = to - from
    if (l < 2 || (!closed && (k === 0 || k === m - 1)) || m < 3) return
    // Steps up on one side and on the other as well: it goes on like that.
    const side = level(from) ? 1 : 0
    if (size(k - 1) !== 1 || size(k + 1) !== 1 || way(k - 1, side) !== way(k + 1, side)) return
    for (let i = from; i < to; i++) {
      const off = Math.abs(i - (from + to - 1) / 2)
      out[i % n].weight = off < 0.6 ? l / (l % 2 ? 1 : 2) : 0
    }
  })
  return out
}
interface Place {
  p: Pt
  across: Pt
  sure: boolean
  /** From the pixels a line of the picture has there, and nothing else. */
  exact?: boolean
  /** How many places it stands for, when it is not just itself. */
  weight?: number
}
/** Places along a border, and how much each says about it. */
function trackOf(points: Place[], closed: boolean, grain: number): Track {
  const n = points.length,
    x = Float64Array.from(points, (k) => k.p[0]),
    y = Float64Array.from(points, (k) => k.p[1]),
    w = new Float64Array(n),
    at = (i: number) => (closed ? (i + 2 * n) % n : Math.max(0, Math.min(n - 1, i))),
    way = (i: number, j: number): Pt => [x[at(j)] - x[at(i)], y[at(j)] - y[at(i)]],
    reach = Math.max(1, Math.min(3 * grain, Math.floor(n / 8)))
  const bend = new Float64Array(n),
    // Close to exact places the others say little. They are those at corners.
    known = (i: number) => {
      for (let k = 1; k <= 3 * grain; k++) if (points[at(i - k)].exact || points[at(i + k)].exact) return true
      return false
    }
  for (let i = 0; i < n; i++) {
    const v = way(i - reach, i + reach),
      l = Math.hypot(...v) || 1,
      { across, sure, exact, weight = 1 } = points[i],
      // A place counts where it lies across the way the border goes. Along it, it says nothing.
      c = Math.abs(across[0] * v[1] - across[1] * v[0]) / l
    w[i] = c < 0.5 ? 0 : c * c * weight * (sure ? 1 : 0.15) * (!exact && known(i) ? 0.35 : 1)
    const [a, b] = [way(i - 5 * grain, i), way(i, i + 5 * grain)],
      s = Math.hypot(...a) * Math.hypot(...b)
    bend[i] =
      s && (closed || (i > 2 * grain && i < n - 1 - 2 * grain))
        ? Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1]) / s)))
        : 0
  }
  const bends: number[] = []
  for (let i = 0; i < n; i++) {
    if (bend[i] < 0.6 || n <= 16 * grain) continue
    const ease = (bend[at(i - 8 * grain)] + bend[at(i + 8 * grain)]) / 2
    if (
      bend[i] > 1.8 * ease &&
      Array.from({ length: 4 * grain }, (_, k) => k + 1).every(
        (k) => bend[i] >= bend[at(i - k)] && bend[i] >= bend[at(i + k)],
      )
    )
      bends.push(i)
  }
  // Where three colors meet, a pixel is a mixture of all of them.
  if (!closed && n > 5 * grain) for (let k = 0; k < 2 * grain; k++) w[k] = w[n - 1 - k] = 0
  return { x, y, w, closed, bends, grain }
}

// ---------------------------------------------------------------- the drawing

const paper = ([r, g, b, a]: Color) =>
  a > 250 && Math.min(r, g, b) > 150 && Math.max(r, g, b) - Math.min(r, g, b) < 45
const hex = ([r, g, b, a]: Color) =>
  '#' +
  [r, g, b]
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(a ? (v * 255) / a : 0)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
/** px, across the lines and arcs. */
function boxAround(bits: Bit[]): Box {
  const parts = bits.map((b): Part => {
    if (b.kind === 'line') return straight(b.a, b.b)
    if (b.kind === 'circle') return oval(b.c, [b.r, 0], [0, b.r])
    if (b.kind === 'ellipse') {
      const u = sub(b.tip, b.c),
        k = b.other / Math.hypot(...u)
      return oval(b.c, u, [-u[1] * k, u[0] * k])
    }
    const c = arcBulge(b.a, b.b, b.bulge)
    if (c.kind !== 'arc') return straight(b.a, b.b)
    const rad = Math.PI / 180
    return oval(c.c, [c.r, 0], [0, c.r], c.start * rad, (c.start + c.sweep) * rad, b.a, b.b)
  })
  return boxOf(parts)
}
/** The point nearest to all lines that end at a knot, not far from where the pixels put it. */
function knotOf(at: Pt, ends: { p: Pt; way: Pt }[]): Pt {
  let [xx, xy, yy, xr, yr] = [0.02, 0, 0.02, 0, 0]
  for (const { p, way } of ends) {
    const l = Math.hypot(...way)
    if (!l) continue
    const n: Pt = [-way[1] / l, way[0] / l],
      d = n[0] * (p[0] - at[0]) + n[1] * (p[1] - at[1])
    ;[xx, xy, yy, xr, yr] = [xx + n[0] * n[0], xy + n[0] * n[1], yy + n[1] * n[1], xr + n[0] * d, yr + n[1] * d]
  }
  const det = xx * yy - xy * xy,
    by: Pt = [(xr * yy - yr * xy) / det, (yr * xx - xr * xy) / det],
    l = Math.hypot(...by)
  return add(at, by, l > 1.2 ? 1.2 / l : 1)
}

/** A picture as lines, arcs, circles and ellipses, still in pixels. */
interface Traced {
  list: Border[]
  drawn: Bit[][]
  /** Curves in it, or about as many as there would be if it is far too many. */
  size: number
  /** Which color each pixel belongs to, and which of them is what lies around the drawing, or -1. */
  label: Uint8Array
  ground: number
}
/** The pixels of a picture by color, and its paper. */
function sorted({ pixels, plain: before, grain, soft, noise, square }: Prepared, options: TraceOptions) {
  const canvas = canvasOf(pixels),
    plain = before && canvasOf(before),
    { w, h } = canvas,
    many = Math.max(2, Math.min(MOST_COLORS, Math.round(options.colors ?? 8)))
  // No pixel of a picture made of squares is on an edge.
  if (square) canvas.flat.fill(1)
  const { colors, joined } = paletteOf(canvas, many, grain, soft, noise),
    label = sortPixels(canvas, colors, soft)
  // What is all around the drawing is not a part of it, if it is nothing or plain paper.
  const rim = new Uint32Array(colors.length)
  for (let x = 0; x < w; x++) (rim[label[x]]++, rim[label[(h - 1) * w + x]]++)
  for (let y = 0; y < h; y++) (rim[label[y * w]]++, rim[label[y * w + w - 1]]++)
  const none = colors.findIndex((c) => c[3] < 60),
    most = rim.indexOf(Math.max(...rim)),
    remove =
      none < 0 &&
      (options.background === false ||
        (options.background === undefined && rim[most] > 1.2 * (w + h) && paper(colors[most])))
  return {
    canvas,
    plain,
    colors,
    joined,
    label,
    white: remove && paper(colors[most]),
    border: remove && !paper(colors[most]),
    ground: none >= 0 ? none : remove ? most : -1,
  }
}
/**
 * speck: how many pixels wide something has to be. coarse: 1, or more to do with fewer curves. small: the same for what is only
 * a few pixels large.
 */
function follow(
  ready: Prepared,
  { canvas, plain, colors, label, ground }: ReturnType<typeof sorted>,
  speck: number,
  coarse = 1,
  small = 1,
): Traced {
  const { noise, grain } = ready
  if (!ready.square) clean(label, canvas.w, canvas.h, (speck * grain) ** 2)
  const { list, knots } = borders(canvas, label, colors, ground >= 0 ? ground : 255, ready, plain)
  const done = (drawn: Bit[][], size = drawn.reduce((n, bits) => n + bits.length, 0)): Traced => {
    return { list, drawn, size, label, ground }
  }
  if (ready.square) return done(list.map((b) => b.stairs!))
  // Each border is a curve at least.
  if (list.length > LIMIT) return done([], 4 * list.length)
  const spread = list
      .map((b) => scatter(b.track))
      .filter(Boolean)
      .sort((a, b) => a - b),
    usual = 1.25 * (spread[Math.floor(spread.length * 0.6)] ?? 0),
    // What is left of the grain of a photo is the same for several places in a row, so it counts for more than its size.
    sigma = Math.max(ready.off, 0.022 * noise, Math.min(0.6, usual)) * grain * coarse,
    fit = (track: Track) => {
      // Neighboring samples interpolated from one pixel are correlated. On
      // long sides, over-weighting them can split a line at a sharp tip or
      // fit several different radii to a single round. Keep the finer
      // tolerance for small features and independent samples.
      const s =
        track.closed && track.x.length < 60 * grain
          ? (sigma * small) / coarse
          : grain > 1 && track.x.length >= 60 * grain
            ? Math.max(sigma, 0.14 * grain)
            : sigma
      // A side that is off by less than this from being level or upright was meant to be.
      return fitTrack(track, s, Math.min(5 * s, 0.4 * grain))
    }
  // First every border by itself, then again with the places where they meet.
  const alone = list.map((b) => b.stairs ?? fit(b.track)),
    ends = new Map<number, { p: Pt; way: Pt }[]>()
  const note = (k: number | undefined, bit: Bit | undefined, last: boolean) => {
    if (k === undefined || !bit || bit.kind === 'circle' || bit.kind === 'ellipse') return
    const [x, y] = sub(bit.b, bit.a),
      // The straight way from end to end, turned by half of what the arc turns.
      half = bit.kind === 'arc' ? 2 * Math.atan(bit.bulge) * (last ? 1 : -1) : 0,
      way: Pt = [x * Math.cos(half) - y * Math.sin(half), x * Math.sin(half) + y * Math.cos(half)]
    ends.set(k, [...(ends.get(k) ?? []), { p: last ? bit.b : bit.a, way }])
  }
  list.forEach((b, i) => {
    note(b.from, alone[i][0], false)
    note(b.to, alone[i].at(-1), true)
  })
  for (const [k, p] of knots) knots.set(k, knotOf(p, ends.get(k) ?? []))
  const drawn = list.map((b, i) =>
    b.from === undefined ? alone[i] : fit({ ...b.track, from: knots.get(b.from), to: knots.get(b.to!) }),
  )
  return done(drawn)
}
const curveOf = (b: Bit): Curve | undefined =>
  b.kind === 'circle'
    ? b
    : b.kind === 'ellipse'
      ? undefined
      : b.kind === 'line'
        ? b
        : arcBulge(b.a, b.b, b.bulge)
/** px. How far nineteen of twenty places on the borders are from what was drawn there at most. */
function spreadOf({ list, drawn }: Traced): number {
  const off: number[] = []
  list.forEach(({ track: { x, y, w } }, i) => {
    const curves = drawn[i].flatMap((b) => curveOf(b) ?? []),
      // Thousands of places say as much as all of them.
      step = Math.max(1, Math.floor(x.length / 400))
    if (curves.length < drawn[i].length) return
    for (let k = 0; k < x.length; k += step)
      if (w[k] > 0.3) off.push(Math.min(...curves.map((c) => nearestOn(c, [x[k], y[k]]).d)))
  })
  off.sort((a, b) => a - b)
  return off[Math.floor(off.length * 0.95)] ?? 0
}

/** What to do with more than a sketch can hold: how much larger small things have to be, and how much rougher they and all may be. */
const STEPS = [
  [1, 1, 1],
  [1, 1.8, 1],
  [1.6, 1.8, 1],
  [2.6, 2.6, 1.6],
  [4.2, 4.2, 2.6],
  [6.8, 6.8, 5],
]
export function tracePicture(picture: Pixels, options: TraceOptions = {}): TracedPicture {
  const ready = prepare(picture),
    { width: w, height: h } = ready.pixels,
    notes = new Map<string, number>(),
    rough: Rough[] = [],
    speck = options.speck ?? (ready.noise > 3 ? 4 : 2.5)
  let own = sorted(ready, options),
    traced = follow(ready, own, speck)
  const all = traced.list.length
  let step = 0
  // The further there is to go, the larger the steps. At last with fewer colors, if nobody asked for that many.
  for (let n = traced.size; n > LIMIT && !ready.square; n = traced.size) {
    if (step === STEPS.length - 1) {
      const colors = options.colors ? 0 : own.colors.length > 4 ? 4 : own.colors.length > 2 ? 2 : 0
      if (!colors) break
      own = sorted(ready, { ...options, colors })
    } else
      step = Math.min(STEPS.length - 1, step + (n > 12 * LIMIT ? 5 : n > 5 * LIMIT ? 3 : n > 2 * LIMIT ? 2 : 1))
    const [less, small, coarse] = STEPS[step]
    traced = follow(ready, own, speck * less, coarse, small)
  }
  const { colors, ground } = own
  if (traced.size > LIMIT)
    throw Error('This picture has too many details for a sketch. Try fewer colors, or only a part of it.')
  if (step) rough.push('small details simplified')
  if (own.white) notes.set('White background', 1)
  if (own.border) notes.set('Border color', 1)
  if (all > traced.list.length) notes.set('Small detail', all - traced.list.length)
  const bits = traced.drawn.flat()
  if (!bits.length) throw Error('Nothing to trace in this picture. It seems to have only one color.')
  if (ready.noise > 3) rough.push('photo')
  if (ready.edge === 1 && bits.some((b) => b.kind !== 'line' || (b.a[0] !== b.b[0] && b.a[1] !== b.b[1])))
    rough.push('no soft edges')
  if (ready.blurred) rough.push('blurred')
  if (!ready.square && Math.max(w, h) / ready.grain < 160) rough.push('few pixels')
  if (own.joined) rough.push('similar colors joined')

  const box = boxAround(bits),
    [wide, high] = [box[2] - box[0], box[3] - box[1]],
    { width, height } = options,
    k =
      width !== undefined && wide
        ? width / wide
        : height !== undefined && high
          ? height / high
          : 100 / Math.max(wide, high),
    middle: Pt = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2],
    up = options.intoPage ? 1 : -1,
    at = ([x, y]: Pt): Pt => [(x - middle[0]) * k, (y - middle[1]) * k * up]
  const pieceOf = (b: Bit): Piece[] => {
    if (b.kind === 'circle') return [{ kind: 'circle', c: at(b.c), r: b.r * k }]
    if (b.kind === 'ellipse') return [{ kind: 'ellipse', c: at(b.c), tip: at(b.tip), other: b.other * k }]
    const [p, q] = [at(b.a), at(b.b)]
    if (distance(p, q) < 1e-6) return []
    // An arc that is hardly one would have a center far outside of everything.
    if (b.kind === 'line' || Math.abs(b.bulge) * distance(b.a, b.b) < 0.04 * ready.grain)
      return [{ kind: 'line', a: p, b: q }]
    return [arcBulge(p, q, b.bulge * up)]
  }
  // The picture begins one pixel further in, because of the frame around it.
  const [p, q] = [at([1, 1]), at([picture.width * ready.scale + 1, picture.height * ready.scale + 1])]
  return {
    pieces: bits.flatMap(pieceOf),
    width: wide * k,
    height: high * k,
    sure: false,
    notes,
    within: spreadOf(traced) * k,
    rough,
    frame: [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])],
    colorAt([x, y]) {
      const u = Math.floor(x / k + middle[0]) - 1,
        v = Math.floor((y * up) / k + middle[1]) - 1,
        on = u >= 0 && v >= 0 && u < w && v < h ? traced.label[v * w + u] : ground
      return on < 0 || on === ground ? undefined : hex(colors[on])
    },
  }
}

const WHY: Record<Rough, string> = {
  photo: 'it is a photo or a scan',
  'no soft edges': 'its edges are steps of whole pixels',
  blurred: 'its edges are blurred',
  'few pixels': 'it has few pixels',
  'similar colors joined': 'it has more colors than were used',
  'small details simplified': 'its smallest details had to be simplified or left out',
}
/** How close the curves are, for the person who opened the picture. */
export function traceHint({ within, rough }: Pick<TracedPicture, 'within' | 'rough'>): string {
  const mm = within < 0.01 ? '<0.01' : within < 0.1 ? within.toFixed(2) : within.toFixed(1),
    why = rough.map((k) => WHY[k]),
    list = why.length > 1 ? why.slice(0, -1).join(', ') + ' and ' + why.at(-1) : why[0]
  const caution = list ? `Approximate, because ${list}. ` : ''
  return caution + `Estimated trace deviation is ${mm} mm. Verify critical dimensions.`
}
