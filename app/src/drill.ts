import type { Feature } from './model.ts'

/** Diameters and depths in mm. Angle is the full included cone angle. */
export interface Drill {
  style: 'plain' | 'bore' | 'sink'
  head: number
  depth: number
  angle: number
  side: 1 | -1
  // Internal to expansion. Position of the entry plane before extending the
  // stem for Through all. Never accepted from a project on disk.
  entry?: number
}

export const headDepth = (d: Drill, diameter: number) =>
  d.style === 'plain'
    ? 0
    : d.style === 'bore'
      ? d.depth
      : (d.head - diameter) / (2 * Math.tan((d.angle * Math.PI) / 360))
const dimension = (n: number) => Number.isFinite(n) && n >= 0.1 && n <= 10000
export function checkDrill(f: Feature) {
  const d = f.drill
  if (
    !d ||
    !['bore', 'sink', 'plain'].includes(d.style) ||
    ![1, -1].includes(d.side) ||
    d.entry !== undefined ||
    !dimension(d.head) ||
    !dimension(d.depth) ||
    !Number.isFinite(d.angle) ||
    d.angle < 15 ||
    d.angle > 165 ||
    f.op !== 'cut' ||
    f.shape !== 'circle' ||
    !dimension(f.w) ||
    !dimension(f.h) ||
    f.revolve ||
    f.mesh ||
    f.shell ||
    f.size
  )
    return 'Use a circular cut with valid hole dimensions.'
  if (f.pattern?.count !== undefined) {
    const { count, diameter } = f.pattern
    if (!Number.isInteger(count) || count < 2 || count > 64)
      return 'Choose a whole number of holes from 2 to 64.'
    if (!dimension(diameter)) return 'Set a pitch diameter from 0.1 to 10,000 mm.'
    const spacing = diameter * Math.sin(Math.PI / count)
    if (spacing <= (d.style === 'plain' ? f.w : d.head) + 0.0001)
      return 'Holes overlap. Increase the pitch diameter or reduce the count or hole size.'
  }
  if (d.style !== 'plain' && d.head < f.w + 0.01 - 1e-7) return 'Make the recess wider than the hole.'
  if (headDepth(d, f.w) >= 10000 || (!f.through && headDepth(d, f.w) >= f.h - 0.0001))
    return 'Increase the blind depth beyond the bottom of the recess.'
  return ''
}

/** Shared radial profile from low Z to high Z, as [z, radius]. */
export function drillLevels(f: Feature): [number, number][] {
  const d = f.drill!,
    r = f.w / 2
  if (d.style === 'plain')
    return [
      [0, r],
      [f.h, r],
    ]
  const R = d.head / 2,
    depth = headDepth(d, f.w)
  const fromLow = d.side < 0
  const face = d.entry === undefined ? 0 : fromLow ? d.entry - f.z : f.z + f.h - d.entry
  const levels: [number, number][] = []
  if (face > 1e-7) levels.push([0, r], [face, r])
  levels.push([face, R])
  if (d.style === 'bore') levels.push([face + depth, R])
  levels.push([face + depth, r], [f.h, r])
  return fromLow ? levels : levels.reverse().map(([u, r]) => [f.h - u, r])
}
