// Run from app/ after npm ci in app/ and native/.
// Optional first argument is an alternate output root for review.
import { mkdir, readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const app = resolve(process.env.PTP_STUDIO_APP || '.')
const out = resolve(process.argv[2] || app)
const sharp = createRequire(
  join(resolve(process.env.PTP_STUDIO_NATIVE || join(app, '../native')), 'package.json'),
)('sharp')
const source = (name) => import(pathToFileURL(join(app, 'src', name + '.ts')))
const { base, sample, expand, readDrawing } = await source('model')
const { buildSolids, initKernel } = await source('kernel')
const { builds, buildChanges, buildCheckpoint } = await source('guidedBuilds')
await initKernel()
await mkdir(join(out, 'src/studio'), { recursive: true })
await mkdir(join(out, 'examples/cards'), { recursive: true })

const blue = '#3c75d5',
  orange = '#e98c42',
  green = '#10988f'
const { sin, cos, PI, min, max, sqrt, abs, hypot } = Math
const clamp = (x) => min(1, max(0, x))
const rgb = (hex) =>
  hex
    .slice(1)
    .match(/../g)
    .map((x) => parseInt(x, 16))
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const rotate = (a, b, theta) => a.map((x, k) => cos(theta) * x + sin(theta) * b[k])
const cross = ([a, b, c], [x, y, z]) => [b * z - c * y, c * x - a * z, a * y - b * x]

// A 24 mm eye, back wall, twin gussets and a two-hole base.
function practice() {
  const root = { ...base, w: 86, d: 52, h: 8, radius: 6, size: 0.5 }
  const features = [root]
  function add(id, plane, x, y, z, w, d, h, shape = 'rect', op = 'join', points) {
    features.push({ ...base, id, plane, x, y, z, w, d, h, shape, op, points, radius: 0, size: 0 })
  }
  add('wall', 'xz', 0, 20, -23, 78, 26, 10)
  add('eye', 'xz', 0, 33, -23, 46, 46, 10, 'circle')
  add('bore', 'xz', 0, 33, -24, 24, 24, 12, 'circle', 'cut')
  for (const sign of [-1, 1]) {
    add('gusset' + sign, 'yz', 0, 19, sign * 33 - 3, 28, 23, 6, 'polygon', 'join', [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0.5],
    ])
    add('bolt' + sign, 'xy', sign * 22, -10, -1, 11, 11, 10, 'circle', 'cut')
  }
  return { features }
}

// Average only coincident normals meeting at a shallow angle. Keep hard bevels.
function rounded(p, n) {
  const groups = new Map(),
    corners = []
  for (let i = 0; i < p.length; i += 3) {
    const key = [p[i], p[i + 1], p[i + 2]].join()
    if (!groups.has(key)) groups.set(key, [])
    const f = groups.get(key),
      dir = [n[i], n[i + 1], n[i + 2]]
    if (!f.some((other) => dot(other, dir) > 0.999999)) f.push(dir)
    corners.push(f)
  }
  return corners.map((neighbors, i) => {
    const current = [n[3 * i], n[3 * i + 1], n[3 * i + 2]]
    const sum = [0, 0, 0]
    for (const v of neighbors) if (dot(v, current) > 0.96) for (let k = 0; k < 3; k++) sum[k] += v[k]
    return sum.map((x) => x / (hypot(...sum) || 1))
  })
}

// Positions are in model units. Keep the Home drafting marks in the same
// 480 × 240 viewBox by fitting the CAD extents to known image landmarks.
function camera(angle, tilt, roll = 0) {
  const az = (angle * PI) / 180,
    el = (tilt * PI) / 180,
    turn = (roll * PI) / 180
  const eye = [sin(az) * cos(el), -cos(az) * cos(el), sin(el)]
  const side = roll ? [eye[2], 0, -eye[0]] : [cos(az), sin(az), 0]
  const right = side.map((v) => v / hypot(...side)),
    up = cross(eye, right)
  return [rotate(right, up, turn), rotate(up, right, -turn), eye]
}

async function render(name, doc, colors, angle, tilt, width, cy) {
  const watch = name === 'watch',
    S = 3,
    W = watch ? 780 : 960,
    H = watch ? 605 : 480,
    w = W * S,
    h = H * S
  const frame = camera(angle, tilt, watch ? 22 : 0)
  const meshes = buildSolids(expand(doc.features), doc.combines || [])
  if (!meshes.length || meshes.some((m) => m.volume <= 0)) throw Error('Invalid geometry for ' + name)
  const palette = meshes.map((m, i) => {
    const hex = colors?.[i] || doc.features.find((f) => f.id === m.id).color
    return { rgb: rgb(hex), dial: hex === '#103e57', strap: hex === '#131e32' }
  })
  let lx = Infinity,
    hx = -Infinity,
    ly = Infinity,
    hy = -Infinity
  const project = ([x, y, z]) => {
    const p = watch ? [x - 1.7, y + 1.2, z - 6.5] : [x, y, z]
    const [a, b, c] = frame.map((v) => dot(v, p))
    const k = watch ? 178 / (178 - c) : 1
    return [a * k, -b * k, c]
  }
  const parts = meshes.map(({ positions: p, normals: n }) => {
    const vertices = [],
      smooth = watch ? null : rounded(p, n)
    for (let k = 0; k < p.length; k += 3) {
      const [x, y, z] = project([p[k], p[k + 1], p[k + 2]])
      lx = min(lx, x)
      hx = max(hx, x)
      ly = min(ly, y)
      hy = max(hy, y)
      const normal = smooth ? smooth[k / 3] : [n[k], n[k + 1], n[k + 2]]
      vertices.push([x, y, z, ...frame.map((v) => dot(v, normal))])
    }
    return vertices
  })
  const scale = watch ? w / 72 : (S * width) / (hx - lx)
  const dx = watch ? w / 2 : w / 2 - ((lx + hx) * scale) / 2 + (name === 'builds' ? 6 * S : 0)
  const dy = watch ? h / 2 : S * cy - ((ly + hy) * scale) / 2
  const origin = project([0, 0, 8])
  const ox = origin[0] * scale + dx,
    oy = origin[1] * scale + dy
  const depth = new Float32Array(w * h).fill(-Infinity),
    mat = new Int16Array(w * h).fill(-1)
  const normal = new Float32Array(w * h * 3)
  for (const [index, v] of parts.entries()) {
    for (const a of v) {
      a[0] = a[0] * scale + dx
      a[1] = a[1] * scale + dy
      a[2] *= scale
    }
    for (let k = 0; k < v.length; k += 3) {
      const a = v[k],
        b = v[k + 1],
        c = v[k + 2]
      const ux = b[0] - a[0],
        uy = b[1] - a[1],
        vx = c[0] - a[0],
        vy = c[1] - a[1]
      const area = ux * vy - uy * vx
      if (area >= -1e-6) continue
      const x0 = max(0, Math.floor(min(a[0], b[0], c[0]))),
        x1 = min(w - 1, Math.ceil(max(a[0], b[0], c[0])))
      const y0 = max(0, Math.floor(min(a[1], b[1], c[1]))),
        y1 = min(h - 1, Math.ceil(max(a[1], b[1], c[1])))
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const rx = x + 0.5 - a[0],
            ry = y + 0.5 - a[1]
          const u = (rx * vy - ry * vx) / area,
            t = (ry * ux - rx * uy) / area,
            s = 1 - u - t
          if (min(s, u, t) < -1e-6) continue
          const i = y * w + x,
            z = a[2] * s + b[2] * u + c[2] * t
          if (z <= depth[i]) continue
          depth[i] = z
          mat[i] = index
          for (let j = 0; j < 3; j++) normal[3 * i + j] = a[3 + j] * s + b[3 + j] * u + c[3 + j] * t
        }
    }
  }
  // Analytic soft boxes and a depth-based contact pass, with no environment maps.
  const pixels = new Uint8ClampedArray(w * h * 4)
  const kernels = Array.from({ length: 19 }, (_, seed) => {
    const taps = []
    for (const radius of [0.62, 3.8, 14, 33])
      for (let j = 0; j < 6; j++) {
        const r = radius * (1 + 0.38 * cos(seed * 9 + j * 8 + radius))
        const x = Math.round(S * r * cos((j * PI) / 3 + seed + r)),
          y = Math.round(S * r * sin((j * PI) / 3 + seed + r))
        taps.push([x, y, x * x + y * y])
      }
    return taps
  })
  for (let i = 0; i < mat.length; i++) {
    if (mat[i] === -1) continue
    const X = i % w,
      Y = Math.floor(i / w)
    const { rgb, dial, strap } = palette[mat[i]]
    let nx = normal[3 * i],
      ny = normal[3 * i + 1],
      nz = normal[3 * i + 2]
    const inv = 1 / sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    nx *= inv
    ny *= inv
    nz *= inv
    const vx = (0.5 - X / w) * 0.45,
      vy = (Y / h - 0.5) * 0.38,
      lam = 2 * (nx * vx + ny * vy + nz)
    const rx = nx * lam - vx,
      ry = ny * lam - vy,
      rz = nz * lam - 1
    const key = clamp(-0.48 * nx + 0.72 * ny + 0.49 * nz)
    const fill = clamp(0.86 * nx + 0.2 * ny + 0.36 * nz)
    const panel = clamp(0.9 + rz * 0.62) / (1 + ((rx + 0.46) / 0.58) ** 4 + ((ry - 0.62) / 0.32) ** 4)
    const strip = 1 / (1 + ((rx - 0.86) / 0.28) ** 4 + ((ry - 0.18) / 0.97) ** 4 + (rz / 0.6) ** 4)
    const rim = (1 - clamp(nz)) ** 4
    const window = 1 / (1 + ((rx + 0.9) / 0.22) ** 4 + ((ry - 0.1) / 0.82) ** 4 + (rz / 0.68) ** 4)
    let shade = 0.79 + 0.21 * key + 0.12 * fill + 0.02 * ny + 0.23 * vy + 0.086 * vx
    let sheen = panel * 32 + strip * 29 + rim * 33 + window * 26 + 3
    const taps = kernels[(Math.imul(i ^ (Y * 131), 0x6b43a9b5) >>> 12) % kernels.length]
    let occlusion = 0,
      edge = 0
    for (let j = 0; j < taps.length; j++) {
      const tap = taps[j],
        x = X + tap[0],
        y = Y + tap[1]
      if (x < 0 || x >= w || y < 0 || y >= h) continue
      const p = y * w + x,
        z = depth[p] - depth[i]
      const length2 = z * z + tap[2]
      if (length2 < 48 * tap[2]) occlusion += max(0, (tap[0] * nx - tap[1] * ny + z * nz) / sqrt(length2) - 0.035)
      if (
        j < 6 &&
        (mat[p] < 0 || (z < -0.3 && tap[0] * nx - tap[1] * ny + z * nz < -0.6) || nz - normal[3 * p + 2] > 0.15)
      )
        edge++
    }
    if (watch) {
      const a = Math.atan2(Y - oy, X - ox)
      const grain = sin((X + Y * 193) * 2.407) * sin((X - Y * 71) * 1.196)
      if (dial) {
        shade = 1.02 + 0.34 * sin(2 * a + 0.48) + 0.1 * grain + 0.045 * sin(a * 782)
        sheen = 8 + 12 * max(0, sin(2 * a + 0.75)) ** 6
      } else if (strap) {
        shade = 0.94 + 0.16 * grain
        sheen = 2 + 12 * rim
      } else {
        const gloss = 0.5 + 0.5 * cos(4.7 * rx + 3.6 * ry + 1.3 + 1.7 * cos(3 * a))
        shade = 0.38 + 0.39 * key + 0.14 * fill + 0.31 * gloss
        sheen = 45 * panel + 46 * strip + rim * 39 + 10 * gloss
      }
    }
    const ao = max(0.4, 1 - occlusion * (watch ? 0.061 : 0.047))
    for (let ch = 0; ch < 3; ch++) pixels[i * 4 + ch] = (rgb[ch] * shade + sheen + edge * (watch ? 4 : 13)) * ao
    pixels[i * 4 + 3] = 255
  }
  const raw = { width: w, height: h, channels: 4 }
  const image = sharp(pixels, { raw }).resize(W, H, { kernel: 'lanczos3' })
  if (!watch) {
    await image.webp({ quality: 94, alphaQuality: 100 }).toFile(join(out, 'src/studio', name + '.webp'))
  } else {
    const object = await image.png().toBuffer()
    const shadow = await sharp(object).blur(17).linear([0, 0, 0, 0.36], [30, 42, 55, 0]).png().toBuffer()
    await sharp({ create: { width: W, height: H, channels: 3, background: '#f1f5fa' } })
      .composite([{ input: shadow, left: 11, top: 0 }, { input: object }])
      .jpeg({ quality: 95, chromaSubsampling: '4:4:4' })
      .toFile(join(out, 'examples/cards/11-Watch.jpg'))
  }
  console.log(
    name,
    meshes.length,
    'bodies',
    W,
    H,
    'bounds',
    [lx * scale + dx, ly * scale + dy, hx * scale + dx, hy * scale + dy].map((v) => Math.round(v / S)),
  )
}

await render('model', sample(), [blue], 31.5, 32.5, 672, 250)
await render('practice', practice(), [green], -33, 22, 526, 240)
const shots = {
  tag: [[orange], 23, 44.5, 726, 239],
  tray: [[blue], 27, 35, 624, 240],
  spacer: [[green], 30, 35, 498, 250],
  gears: [[blue, orange], -26, 34, 708, 220],
}
for (const { id, steps } of builds) {
  if (!shots[id]) continue
  const task = steps.at(-1),
    d = buildCheckpoint(task)
  await render(id === 'gears' ? 'builds' : id, { ...d, ...buildChanges(task, d) }, ...shots[id])
}
const watch = readDrawing(JSON.parse(await readFile(join(app, 'examples/files/11-Watch.planetopart'), 'utf8')))
await render('watch', watch, null, 53, 62, 0, 0)
