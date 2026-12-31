export function validLoop(pts: number[][]) {
  if (pts.length < 3) return false
  const cross = (a: number[], b: number[], c: number[]) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  let area = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i],
      b = pts[(i + 1) % pts.length]
    area += a[0] * b[1] - a[1] * b[0]
    if (a[0] === b[0] && a[1] === b[1]) return false
    for (let j = i + 2; j < pts.length; j++) {
      if (i === 0 && j === pts.length - 1) continue
      const c = pts[j],
        d = pts[(j + 1) % pts.length]
      if (
        [0, 1].some(
          (k) => Math.max(a[k], b[k]) < Math.min(c[k], d[k]) || Math.min(a[k], b[k]) > Math.max(c[k], d[k]),
        )
      )
        continue
      if (cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0) return false
    }
  }
  return Math.abs(area) > 0.0000001
}
