// Expand DXF INSERT references using the block base point and each instance transform.
export type Tag = [number, string]
export type Entity = { kind: string; tags: Tag[] }
type Frame = [number, number, number, number, number, number]
type Instance = Entity & { frame: Frame; layer: string }
export type DxfReport = { skipped: Map<string, number>; approximated: number; references: number }
export const dxfReport = (): DxfReport => ({ skipped: new Map(), approximated: 0, references: 0 })
export const skip = (out: DxfReport, kind: string, n = 1) =>
  out.skipped.set(kind, (out.skipped.get(kind) || 0) + n)
type Block = { x: number; y: number; children: Entity[]; external: boolean }
const attr = (e: Entity, c: number) => e.tags.find(([k]) => k === c)?.[1]
const get = (e: Entity, c: number, f = 0) => Number(attr(e, c) ?? f)
const identity: Frame = [1, 0, 0, 1, 0, 0]
export const mapPoint = ([a, b, c, d, e, f]: Frame, x: number, y: number): [number, number] => [
  a * x + c * y + e,
  b * x + d * y + f,
]
export function frameScale([a, b, c, d]: Frame) {
  const x = Math.hypot(a, b),
    y = Math.hypot(c, d)
  return {
    circle: Math.abs(x - y) <= 1e-10 * Math.max(x, y) && Math.abs(a * c + b * d) <= 1e-10 * x * y,
    radius: x,
    stretch: Math.hypot(x, y),
    sign: Math.sign(a * d - b * c),
  }
}
function combine(m: Frame, [a, b, c, d, e, f]: Frame): Frame {
  return [
    m[0] * a + m[2] * b,
    m[1] * a + m[3] * b,
    m[0] * c + m[2] * d,
    m[1] * c + m[3] * d,
    ...mapPoint(m, e, f),
  ]
}
// A reference places a block's base point at its insertion point. Array
// offsets rotate with the instance but are independent of the scale factors.
// Decode units once. A nested reference inherits its parent's transformation.
export function resolveBlocks(entities: Entity[], definitions: Entity[], units: number, report: DxfReport) {
  const blocks = new Map<string, Block>()
  let current: Block | undefined
  for (const e of definitions) {
    if (e.kind === 'BLOCK') {
      current = {
        x: get(e, 10) * units,
        y: get(e, 20) * units,
        children: [],
        external: !!(get(e, 70) & (4 | 8)),
      }
      const name = attr(e, 2)?.toUpperCase()
      if (name) blocks.set(name, current)
    } else if (e.kind === 'ENDBLK') current = undefined
    else current?.children.push(e)
  }
  const active = new Set<Block>()
  const output: Instance[] = []
  let instances = 0,
    records = 0
  const large = () => new Error('Too many nested DXF entities. Export fewer blocks or a smaller area.')
  function visit(items: Entity[], parent: Frame, inherited: string) {
    for (const item of items) {
      records += 1 + item.tags.length
      if (records > 2_000_000 || output.length >= 100000) throw large()
      if (get(item, 67)) continue
      const own = attr(item, 8)
      const layer = own && own !== '0' ? own : inherited
      if (item.kind !== 'INSERT' && item.kind !== 'MINSERT') {
        output.push({ ...item, frame: parent, layer })
        continue
      }
      const block = blocks.get(attr(item, 2)?.toUpperCase() || '')
      if (!block || block.external || !block.children.length) {
        skip(report, block?.external ? 'External reference' : 'Missing block')
        continue
      }
      if (active.has(block)) {
        skip(report, 'Circular block')
        continue
      }
      if (active.size >= 24) throw large()
      if (get(item, 210) || get(item, 220)) {
        skip(report, 'Tilted block')
        continue
      }
      const x = get(item, 10) * units,
        y = get(item, 20) * units
      const sx = get(item, 41, 1),
        sy = get(item, 42, 1)
      const az = (get(item, 50) * Math.PI) / 180
      const columns = get(item, 70, 1),
        rows = get(item, 71, 1)
      const px = get(item, 44) * units,
        py = get(item, 45) * units
      if (
        ![x, y, sx, sy, az, px, py].every(Number.isFinite) ||
        !sx ||
        !sy ||
        !Number.isInteger(columns) ||
        !Number.isInteger(rows) ||
        columns < 1 ||
        rows < 1
      ) {
        skip(report, 'Invalid block')
        continue
      }
      if (columns * rows > 100000 - instances) throw large()
      const c = Math.cos(az),
        s = Math.sin(az),
        sign = get(item, 230, 1) < 0 ? -1 : 1
      const a = sign * c * sx,
        b = s * sx,
        g = -sign * s * sy,
        d = c * sy
      active.add(block)
      for (let row = 0; row < (py ? rows : 1); row++)
        for (let col = 0; col < (px ? columns : 1); col++) {
          if (++instances > 100000) throw large()
          const e = sign * (x + c * col * px - s * row * py) - a * block.x - g * block.y
          const f = y + s * col * px + c * row * py - b * block.x - d * block.y
          const frame = combine(parent, [a, b, g, d, e, f])
          if (!frame.every(Number.isFinite)) {
            skip(report, 'Invalid transform')
            continue
          }
          report.references++
          visit(block.children, frame, layer)
        }
      active.delete(block)
    }
  }
  visit(entities, identity, '0')
  return output
}
