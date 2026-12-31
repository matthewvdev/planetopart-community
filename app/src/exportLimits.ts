// Shared limits for imported model files. Print jobs can be larger than
// the interactive tessellation budget, so keep their full requested detail.
export const maxFile = 16 * 1024 ** 2
export const maxTriangles = 150_000
export function exportLimit(ext: string, bytes: number, faces = 0) {
  const format = ext.toUpperCase()
  if (ext !== 'stl' && ext !== 'step' && ext !== 'glb') return
  const count = ext === 'stl' ? (bytes - 84) / 50 : ext === 'glb' ? faces : 0
  if (bytes <= maxFile && count <= maxTriangles) return
  const amount =
    (bytes / 1024 ** 2).toFixed(1) + ' MB' + (count ? ' · ' + count.toLocaleString('en-US') + ' triangles' : '')
  const limits = [
    ...(bytes > maxFile ? ['16 MB'] : []),
    ...(count > maxTriangles ? [maxTriangles.toLocaleString('en-US') + ' triangles'] : []),
  ].join(' and ')
  return { format, amount, limits }
}
