import type { SolidMesh } from './model.ts'

/** Orthographic miniatures. An independent, depth-tested CPU pass keeps the
 * main WebGL workspace and the device's context budget untouched. */
export interface ViewSettings {
  width: number
  height: number
  angle?: number
  tilt?: number
  frame?: SolidMesh[]
  colors?: ReadonlyMap<string, readonly number[]>
  focus?: string
  mark?: 'rim' | 'top' | 'sides' | 'all' | 'cut'
}
type Point = [number, number, number]
export function renderMiniature(meshes: SolidMesh[], options: ViewSettings) {
  const { width: w, height: h, mark, focus } = options
  const a = ((options.angle ?? 32) * Math.PI) / 180,
    b = ((options.tilt ?? 32) * Math.PI) / 180
  const s = Math.sin(a),
    c = Math.cos(a),
    t = Math.sin(b),
    u = Math.cos(b)
  const view = (p: Float32Array, i: number): Point => {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2],
      d = s * x - c * y
    return [c * x + s * y, d * t - z * u, d * u + z * t]
  }
  let l = Infinity,
    r = -Infinity,
    top = Infinity,
    bottom = -Infinity
  for (const { positions: p } of options.frame || meshes)
    for (let i = 0; i < p.length; i += 3) {
      const [x, y] = view(p, i)
      l = Math.min(l, x)
      r = Math.max(r, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
  const pixels = new Uint8ClampedArray(w * h * 4),
    depth = new Float32Array(w * h).fill(-Infinity)
  if (!Number.isFinite(l)) return pixels
  const scale = 0.9 * Math.min(w / Math.max(0.001, r - l), h / Math.max(0.001, bottom - top))
  const ox = (w - (l + r) * scale) / 2,
    oy = (h - (top + bottom) * scale) / 2
  const project = (p: Float32Array, i: number): Point => {
    const [x, y, z] = view(p, i)
    return [x * scale + ox, y * scale + oy, z * scale]
  }
  for (const m of meshes) {
    const material = options.colors?.get(m.id) ?? [199, 219, 242]
    const p = m.positions,
      n = m.normals
    let high = -Infinity,
      low = Infinity
    for (let i = 2; i < p.length; i += 3) {
      high = Math.max(high, p[i])
      low = Math.min(low, p[i])
    }
    const lighting = (i: number) => {
      const [x, y, z] = view(n, i)
      return 0.65 + 0.38 * (-0.45 * x - 0.7 * y + 0.45 * z)
    }
    for (let i = 0; i < p.length; i += 9) {
      const [x0, y0, z0] = project(p, i),
        [x1, y1, z1] = project(p, i + 3),
        [x2, y2, z2] = project(p, i + 6)
      const ax = x1 - x0,
        ay = y1 - y0,
        bx = x2 - x0,
        by = y2 - y0,
        det = ax * by - ay * bx
      if (Math.abs(det) < 1e-7) continue
      const left = Math.max(0, Math.floor(Math.min(x0, x1, x2))),
        right = Math.min(w - 1, Math.ceil(Math.max(x0, x1, x2)))
      const first = Math.max(0, Math.floor(Math.min(y0, y1, y2))),
        last = Math.min(h - 1, Math.ceil(Math.max(y0, y1, y2)))
      const zMin = Math.min(p[i + 2], p[i + 5], p[i + 8]),
        zMax = Math.max(p[i + 2], p[i + 5], p[i + 8])
      const owner = m.owners[i / 9]
      const chosen =
        (focus && (focus === m.id || focus === owner)) ||
        mark === 'all' ||
        (mark === 'top' && zMin >= high - 0.001) ||
        (mark === 'cut' && owner !== m.id) ||
        (mark === 'sides' && zMin < high - 0.001) ||
        (mark === 'rim' && zMin < high - 0.001 && zMax > low + (high - low) * 0.62 && zMin > low + 0.001)
      const color = chosen ? [74, 154, 255] : material
      const va = lighting(i),
        vb = lighting(i + 3),
        vc = lighting(i + 6)
      for (let y = first; y <= last; y++)
        for (let x = left; x <= right; x++) {
          const dx = x + 0.5 - x0,
            dy = y + 0.5 - y0
          const a = (dx * by - dy * bx) / det,
            b = (dy * ax - dx * ay) / det,
            d = 1 - a - b
          if (a < -0.00001 || b < -0.00001 || d < -0.00001) continue
          const j = y * w + x,
            z = d * z0 + a * z1 + b * z2
          if (z < depth[j]) continue
          depth[j] = z
          const k = j * 4,
            light = Math.min(1.06, Math.max(0.39, va * d + vb * a + vc * b))
          pixels[k] = color[0] * light
          pixels[k + 1] = color[1] * light
          pixels[k + 2] = color[2] * light
          pixels[k + 3] = 255
        }
    }
  }
  // Visible feature boundaries only. The depth test keeps the back of a
  // pocket from bleeding through its front wall.
  const radius = Math.max(0.8, Math.min(w, h) * 0.00255)
  for (const m of meshes) {
    for (let i = 0; i < m.edges.length; i += 6) {
      const [x0, y0, z0] = project(m.edges, i),
        [x1, y1, z1] = project(m.edges, i + 3)
      const dx = x1 - x0,
        dy = y1 - y0,
        dz = z1 - z0,
        count = Math.max(1, Math.ceil(Math.hypot(dx, dy) * 1.3))
      for (let q = 0; q <= count; q++) {
        const ratio = q / count,
          cx = x0 + dx * ratio,
          cy = y0 + dy * ratio,
          cz = z0 + dz * ratio
        for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(h - 1, Math.ceil(cy + radius)); y++)
          for (
            let x = Math.max(0, Math.floor(cx - radius));
            x <= Math.min(w - 1, Math.ceil(cx + radius));
            x++
          ) {
            if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 > radius * radius) continue
            const j = y * w + x,
              k = 4 * j
            if (depth[j] === -Infinity || depth[j] - cz > radius * 2.6) continue
            pixels[k] = 48
            pixels[k + 1] = 78
            pixels[k + 2] = 124
            pixels[k + 3] = 255
          }
      }
    }
  }
  return pixels
}
