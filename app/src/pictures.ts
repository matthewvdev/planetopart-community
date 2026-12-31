/**
 * What a picture needs before anybody can follow its lines: a photo gets even light and less grain, one that is out of focus
 * fewer pixels, and a small one more of them.
 *
 *   prepare(picture)   the picture to trace, and what kind of picture it was
 *
 * Nothing moves by it. Pure functions on plain pixels, without a browser.
 */

/** Red, green, blue and alpha of each pixel from 0 to 255, row by row from the top. */
export interface Pixels {
  width: number
  height: number
  data: ArrayLike<number>
}
/** The largest picture that is read at all. A photo from a phone has 12 to 50 million pixels. */
export const MOST_PIXELS = 50_000_000
/** px. More on the longer side would only take longer. A tenth of a millimeter in a drawing as wide as a page is one of them. */
const LONGEST = 1600,
  LONGEST_PHOTO = 1200
export interface Prepared {
  pixels: Pixels
  /** The same before it got four pixels for each. */
  plain?: Pixels
  /** How much neighbours of the same color differ. */
  noise: number
  /** 1 if there are no soft edges, 2 for usual ones. */
  edge: number
  /** How far off the edges are at least, in pixels as they came. */
  off: number
  /** The picture as it came was out of focus, or had been made larger. */
  blurred: boolean
  /** Pixels for each of the picture as it was meant to be seen. */
  grain: number
  /** Pixels for each of the picture as it came. */
  scale: number
  /** Pixels that a color takes to become another one. */
  soft: number
  /** Everything in it is made of squares and rectangles, as in a QR code. */
  square?: boolean
}
export function prepare(picture: Pixels): Prepared {
  const { width, height } = picture
  if (!(Number.isInteger(width) && Number.isInteger(height) && picture.data.length === 4 * width * height))
    throw Error('This picture cannot be read.')
  if (width < 2 || height < 2) throw Error('This picture is too small to trace.')
  if (width * height > MOST_PIXELS) throw Error('Use a picture of up to 50 megapixels.')
  const long = Math.max(width, height),
    square = shortest(picture),
    // The largest QR code has 177 squares and an empty rim.
    tiny = square < 3 && long <= 200 * square && woven(picture, square)
  if ((square > 2 && square < Infinity) || tiny)
    return {
      pixels: picture,
      noise: 0,
      edge: 1,
      off: 0,
      blurred: false,
      grain: 1,
      scale: 1,
      soft: 0,
      square: true,
    }
  const grainy = noiseOf(picture),
    // A photo from a phone has far more pixels than the lines on it are worth.
    first = Math.max(1, long / (grainy > 3 ? 2 * LONGEST_PHOTO : 2 * LONGEST)),
    seen = first > 1 ? smaller(picture, first) : picture,
    rough = first > 1 ? noiseOf(seen) : grainy,
    swept = withoutDust(seen, rough),
    lit = rough ? evenLight(swept, rough) : swept,
    width2 = Math.max(lit.width, lit.height),
    { steps, rough: shaded } = edgeOf(lit, rough),
    by = Math.max(steps / 2, width2 / (rough > 3 ? LONGEST_PHOTO : LONGEST)),
    fit = by > 1.05 ? smaller(lit, by) : lit,
    noise = fit === lit ? rough : noiseOf(fit),
    // Fewer pixels have softer edges, also where there were none.
    edge = fit === lit ? steps : 2,
    photo = noise > 3,
    calm = photo ? calmer(fit, noise) : fit,
    small = edge > 1 && fit.width * fit.height < 1_000_000,
    grain = small ? 2 : 1
  return {
    pixels: small ? finer(calm) : calm,
    ...(small && !photo ? { plain: calm } : {}),
    noise,
    edge,
    off: edge === 1 ? 0.22 : shaded && fit === lit ? 0.125 : 0.07,
    blurred: steps > 2,
    grain,
    scale: grain / first / (fit === lit ? 1 : by),
    soft: grain * (photo ? 3 : 2),
  }
}

/**
 * The shortest side of all shapes in a picture of rectangles, such as a QR code or something small that was made larger without
 * soft edges. Where that is more than two pixels, nobody meant a slanted line or a curve. 1 for any other picture.
 */
function shortest({ width: w, height: h, data }: Pixels): number {
  let least = Infinity
  const scan = (n: number, step: number, rows: number, down: number) => {
    // Where a color ends in any of the rows.
    const seen = new Uint8Array(n)
    for (let r = 0; r < rows; r++)
      for (let k = 1; k < n; k++) {
        const i = 4 * (r * down + k * step),
          j = i - 4 * step
        if (seen[k] || [0, 1, 2, 3].every((c) => data[i + c] === data[j + c])) continue
        seen[k] = 1
        if (seen[k - 1] || seen[k + 1]) return (least = 1)
      }
    let last = 0
    for (let k = 1; k < n; k++) {
      if (!seen[k]) continue
      if (last) least = Math.min(least, k - last)
      last = k
    }
  }
  if (scan(w, 1, h, w) !== 1) scan(h, w, w, 1)
  return least
}
/** Whether a small picture is woven of single pixels, dark and light ones and nothing between: a tiny QR code, pixel letters. */
function woven({ width: w, height: h, data }: Pixels, size: number): boolean {
  const light = (i: number) => (data[4 * i] + data[4 * i + 1] + data[4 * i + 2]) * (data[4 * i + 3] / 255),
    all = Array.from({ length: w * h }, (_, i) => light(i)),
    [low, high] = all.reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [Infinity, -Infinity]),
    middle = (low + high) / 2,
    count = [0, 0],
    short = [0, 0]
  if (all.some((v) => Math.min(v - low, high - v) > 0.1 * (high - low))) return false
  const scan = (n: number, step: number, rows: number, down: number) => {
    for (let r = 0; r < rows; r++)
      for (let k = 1, from = 0; k < n; k++) {
        const own = +(all[r * down + (k - 1) * step] > middle)
        if (own === +(all[r * down + k * step] > middle)) continue
        if (from) count[own]++
        if (from && k - from <= size) short[own]++
        from = k
      }
  }
  scan(w, 1, h, w)
  scan(h, w, w, 1)
  return count[0] + count[1] > 60 && short[0] > 0.25 * count[0] && short[1] > 0.25 * count[1]
}
/** How much neighbours differ where nothing is drawn: 0 for a drawing, 1 to 3 for a JPG, more for a photo. */
function noiseOf({ width: w, height: h, data }: Pixels): number {
  const count = new Uint32Array(256)
  let n = 0
  for (let y = 0; y < h; y += 2)
    for (let x = y % 3; x + 1 < w; x += 3, n++) {
      const i = 4 * (y * w + x)
      count[Math.max(...[0, 1, 2].map((c) => Math.abs(data[i + c] - data[i + 4 + c])))]++
    }
  let at = 0
  for (let seen = count[0]; seen < 0.6 * n; seen += count[++at]);
  return at
}
/** A single pixel of a color that nothing around it has, not even mixed, is dust. It becomes like what is around it. */
function withoutDust({ width: w, height: h, data }: Pixels, noise: number): Pixels {
  const least = 40 + 4 * noise,
    ways = [1, -1, w, -w, w + 1, w - 1, 1 - w, -1 - w].map((k) => 4 * k),
    apart = (i: number, j: number) =>
      Math.max(
        Math.abs(data[i] - data[j]),
        Math.abs(data[i + 1] - data[j + 1]),
        Math.abs(data[i + 2] - data[j + 2]),
        Math.abs(data[i + 3] - data[j + 3]),
      )
  /** Between two of its neighbours it is a soft edge, or the tip of a corner. */
  const mixed = (i: number) =>
    ways.some((a) =>
      ways.some((b) => {
        let [ab, ac] = [0, 0]
        for (let c = 0; c < 4; c++) {
          const d = data[i + b + c] - data[i + a + c]
          ab += d * d
          ac += d * (data[i + c] - data[i + a + c])
        }
        const share = ab ? Math.max(0, Math.min(1, ac / ab)) : 0
        return [0, 1, 2, 3].every(
          (c) =>
            Math.abs(data[i + c] - data[i + a + c] - share * (data[i + b + c] - data[i + a + c])) < least,
        )
      }),
    )
  let out: Uint8ClampedArray | undefined
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = 4 * (y * w + x)
      if (ways.some((k) => apart(i, i + k) < least) || mixed(i)) continue
      out ??= Uint8ClampedArray.from(data)
      for (let c = 0; c < 4; c++) {
        const list = ways.map((k) => data[i + k + c]).sort((a, b) => a - b)
        out[i + c] = (list[3] + list[4]) / 2
      }
    }
  return out ? { width: w, height: h, data: out } : { width: w, height: h, data }
}
/**
 * A photo of a drawing on paper has a bright and a dark side. Here the paper gets the same white everywhere. Nothing happens
 * to a picture without paper around it, or with an even one.
 */
function evenLight(p: Pixels, noise: number): Pixels {
  const { width: w, height: h, data } = p,
    size = Math.max(8, Math.round(Math.max(w, h) / 36)),
    W = Math.ceil(w / size),
    H = Math.ceil(h / size),
    paper: (number[] | undefined)[] = []
  const light = (i: number) => data[i] + data[i + 1] + data[i + 2]
  // The brighter part of each patch.
  for (let v = 0; v < H; v++)
    for (let u = 0; u < W; u++) {
      const list: number[] = []
      for (let y = v * size; y < Math.min(h, (v + 1) * size); y += 2)
        for (let x = u * size; x < Math.min(w, (u + 1) * size); x += 2) {
          const i = 4 * (y * w + x)
          if (data[i + 3] > 250) list.push(i)
        }
      list.sort((a, b) => light(a) - light(b))
      const best = list.slice(Math.floor(list.length * 0.5), Math.ceil(list.length * 0.9)),
        c = [0, 1, 2].map((k) => best.reduce((sum, i) => sum + data[i + k], 0) / (best.length || 1)),
        // Paper is one color. Yellow and blue together only look gray on average.
        apart = best.reduce(
          (sum, i) => sum + c.reduce((m, v, k) => Math.max(m, Math.abs(v - data[i + k])), 0),
          0,
        )
      const plain = best.length > 0 && apart < (12 + 2 * noise) * best.length
      paper.push(plain && Math.max(...c) - Math.min(...c) < 60 ? c : undefined)
    }
  const level = (c?: number[]) => (c ? c[0] + c[1] + c[2] : 0),
    top = Math.max(...paper.map(level)),
    is = (c?: number[]) => level(c) > 0.45 * top && level(c) > 270,
    rim = paper.filter((_, k) => k < W || k >= W * (H - 1) || k % W === 0 || k % W === W - 1)
  if (rim.filter(is).length < 0.6 * rim.length) return p
  const own = paper.filter(is).map(level)
  if (top - Math.min(...own) < 36 && top > 700) return p
  // A patch that is all ink takes over what is around it.
  let now = paper.map((c) => (is(c) ? c! : undefined))
  const beside = (k: number, list: (number[] | undefined)[]) =>
    [-1, 0, 1].flatMap((a) =>
      [-1, 0, 1].flatMap((b) => {
        const [u, v] = [(k % W) + a, Math.floor(k / W) + b],
          c = u >= 0 && v >= 0 && u < W && v < H ? list[v * W + u] : undefined
        return c ? [c] : []
      }),
    )
  const mid = (list: number[][]) => [0, 1, 2].map((c) => list.reduce((s, k) => s + k[c], 0) / list.length)
  // A patch much darker than those around it has some ink in its bright part too.
  now = now.map((c, k) => (c && level(c) < 0.9 * level(mid(beside(k, now))) ? undefined : c))
  while (now.some((c) => !c)) {
    if (now.every((c) => !c)) return p
    now = now.map((c, k) => {
      const list = c ? [] : beside(k, now)
      return c ?? (list.length ? mid(list) : undefined)
    })
  }
  const full = now as number[][],
    even = [0, 1].reduce((list) => list.map((_, i) => mid(beside(i, list))), full),
    out = Uint8ClampedArray.from(data),
    patch = (u: number, v: number) =>
      even[Math.max(0, Math.min(H - 1, v)) * W + Math.max(0, Math.min(W - 1, u))]
  for (let y = 0; y < h; y++) {
    const b = (y + 0.5) / size - 0.5,
      v = Math.floor(b)
    for (let x = 0; x < w; x++) {
      const a = (x + 0.5) / size - 0.5,
        u = Math.floor(a),
        [f, g] = [a - u, b - v],
        [q, r, s, t] = [patch(u, v), patch(u + 1, v), patch(u, v + 1), patch(u + 1, v + 1)],
        i = 4 * (y * w + x)
      for (let c = 0; c < 3; c++) {
        const white = (q[c] * (1 - f) + r[c] * f) * (1 - g) + (s[c] * (1 - f) + t[c] * f) * g
        out[i + c] = (data[i + c] * 250) / white
      }
    }
  }
  return { width: w, height: h, data: out }
}
/**
 * How many steps it takes from one color to the next: 1 where every pixel has one of a few colors, 2 with the usual soft edges,
 * and more when a picture was made larger or is out of focus. rough: a soft edge only has a few shades, as graphics cards draw it,
 * so it is off by up to an eighth of a pixel.
 */
function edgeOf({ width: w, height: h, data }: Pixels, noise: number): { steps: number; rough: boolean } {
  const least = Math.max(8, 2 * noise + 6),
    count = new Uint32Array(64),
    // The shades between two colors, in 256ths of the way.
    shades = new Uint32Array(257)
  const scan = (from: number, step: number, n: number) => {
    let begin = -1
    for (let k = 1; k <= n; k++) {
      const i = 4 * (from + step * k)
      let d = 0
      if (k < n) for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(data[i + c] - data[i - 4 * step + c]))
      if (d > least) {
        if (begin < 0) begin = k - 1
        continue
      }
      if (begin < 0) continue
      // By the channel that changes most, without the weak rims that a JPG has on both sides.
      const [a, b] = [4 * (from + step * begin), 4 * (from + step * (k - 1))]
      let [whole, most] = [0, 0]
      for (let c = 0; c < 4; c++)
        if (Math.abs(data[b + c] - data[a + c]) > Math.abs(whole))
          [whole, most] = [data[b + c] - data[a + c], c]
      if (Math.abs(whole) > 60 + 3 * noise) {
        let [between, share] = [0, 0]
        for (let i = begin + 1; i < k - 1; i++) {
          share = (data[4 * (from + step * i) + most] - data[a + most]) / whole
          if (share > 0.1 && share < 0.9) between++
        }
        if (between === 1 && k - begin === 3) shades[Math.round(256 * share)]++
        count[Math.min(63, between < 2 ? between + 1 : k - 1 - begin)]++
      }
      begin = -1
    }
  }
  for (let y = 0; y < h; y++) scan(y * w, 1, w)
  for (let x = 0; x < w; x++) scan(x, w, h)
  const total = (list: Uint32Array) => list.reduce((a, b) => a + b, 0),
    all = total(count),
    // How many are a quarter, a half or three quarters, or a number of sixteenths. A third of all are by chance.
    on = (n: number, off: number) =>
      total(shades.filter((_, i) => Math.abs(i - (Math.round((i * n) / 256) * 256) / n) <= off)),
    many = total(shades),
    rough = many > 40 && Math.max(on(4, 9), on(16, 2)) > 0.6 * many
  // One in a hundred with a color between two others is no soft edge yet.
  if (count[1] > 0.99 * all) return { steps: 1, rough: false }
  let at = 1
  for (let seen = count[1]; seen < 0.4 * all && at < 63; seen += count[++at]);
  return { steps: Math.max(2, at), rough }
}
/**
 * The same picture with fewer pixels, each the mean of those it takes the place of. As many in a row as in a column, so that a
 * circle stays one. Then the last ones can stick out beyond the picture.
 */
function smaller({ width: w, height: h, data }: Pixels, by: number): Pixels {
  const line = (from: Float32Array, n: number, m: number, rows: number, across: boolean) => {
    const out = new Float32Array(4 * m * rows)
    for (let k = 0; k < m; k++) {
      const [a, b] = [k * by, Math.min(n, (k + 1) * by)]
      for (let i = Math.floor(a); i < Math.ceil(b); i++) {
        const part = (Math.min(b, i + 1) - Math.max(a, i)) / (b - a)
        for (let r = 0; r < rows; r++) {
          const [p, q] = across ? [r * n + i, r * m + k] : [i * rows + r, k * rows + r]
          for (let c = 0; c < 4; c++) out[4 * q + c] += part * from[4 * p + c]
        }
      }
    }
    return out
  }
  const W = Math.max(1, Math.ceil(w / by - 0.01)),
    H = Math.max(1, Math.ceil(h / by - 0.01)),
    full = Float32Array.from({ length: 4 * w * h }, (_, i) =>
      i % 4 < 3 ? (data[i] * data[i | 3]) / 255 : data[i],
    ),
    out = line(line(full, w, W, h, true), h, H, W, false)
  for (let i = 0; i < out.length; i++) if (i % 4 < 3 && out[i | 3]) out[i] *= 255 / out[i | 3]
  return { width: W, height: H, data: Uint8ClampedArray.from(out) }
}
/** Less grain: each pixel becomes the mean of those around it that are of nearly the same color, so edges stay sharp. */
function calmer({ width: w, height: h, data }: Pixels, noise: number): Pixels {
  let now = Uint8ClampedArray.from(data)
  const ways: { d: number; x: number; y: number; k: number }[] = []
  for (let y = -2; y <= 2; y++)
    for (let x = -2; x <= 2; x++) ways.push({ d: 0, x, y, k: Math.exp(-(x * x + y * y) / 5) })
  // How much a pixel counts by how different it is, in steps of 8.
  const alike = Float32Array.from({ length: 25000 }, (_, i) => Math.exp((-8 * i) / (2 * (2.6 * noise) ** 2)))
  for (let round = 0; round < (noise > 12 ? 2 : 1); round++) {
    const next = Uint8ClampedArray.from(now)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = 4 * (y * w + x),
          [r, g, b] = [now[i], now[i + 1], now[i + 2]]
        let [n, p, q, s] = [0, 0, 0, 0]
        for (const way of ways) {
          const [u, v] = [x + way.x, y + way.y]
          if (u < 0 || v < 0 || u >= w || v >= h) continue
          const j = 4 * (v * w + u),
            [dr, dg, db] = [now[j] - r, now[j + 1] - g, now[j + 2] - b],
            k = way.k * alike[(dr * dr + dg * dg + db * db) >> 3]
          n += k
          p += k * now[j]
          q += k * now[j + 1]
          s += k * now[j + 2]
        }
        next[i] = p / n
        next[i + 1] = q / n
        next[i + 2] = s / n
      }
    now = next
  }
  return { width: w, height: h, data: now }
}
/** The same picture with four pixels for each. A thin line then hangs together where it runs between two pixels. */
function finer({ width: w, height: h, data }: Pixels): Pixels {
  const W = 2 * w,
    H = 2 * h,
    wide = new Float32Array(4 * W * h),
    out = new Uint8ClampedArray(4 * W * H)
  // A cubic through the pixels, a quarter of a pixel to either side of each. The sum over a line stays what it was.
  const k = [-0.0703125, 0.8671875, 0.2265625, -0.0234375]
  const near = (i: number, n: number) => Math.max(0, Math.min(n - 1, i))
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (const s of [-1, 1])
        for (let c = 0; c < 4; c++) {
          let v = 0
          for (let m = 0; m < 4; m++) {
            const i = 4 * (y * w + near(x + s * (m - 1), w))
            v += k[m] * (c < 3 ? (data[i + c] * data[i + 3]) / 255 : data[i + 3])
          }
          wide[4 * (y * W + 2 * x + (s > 0 ? 1 : 0)) + c] = v
        }
  for (let y = 0; y < h; y++)
    for (const s of [-1, 1])
      for (let x = 0; x < W; x++) {
        const to = 4 * ((2 * y + (s > 0 ? 1 : 0)) * W + x),
          v = [0, 0, 0, 0]
        for (let c = 0; c < 4; c++)
          for (let m = 0; m < 4; m++) v[c] += k[m] * wide[4 * (near(y + s * (m - 1), h) * W + x) + c]
        const a = Math.max(0, Math.min(255, v[3]))
        for (let c = 0; c < 3; c++) out[to + c] = a ? (v[c] * 255) / a : 0
        out[to + 3] = a
      }
  return { width: W, height: H, data: out }
}
