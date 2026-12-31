import type { Feature } from './model.ts'

// z stays the lower plane for the kernel, including for a symmetric pull.
export const canCenter = (f: Feature) => f.op === 'new' && !f.mesh && !f.support && !f.revolve && !f.pattern
export const sketchLevel = (f: Feature) => f.z + (f.symmetric ? f.h / 2 : 0)

export const canTaper = (f: Feature) =>
  canCenter(f) && f.h > 0 && !f.pathLink && !f.shell && !f.size && !f.radius && f.shape !== 'polygon'

// Positive draft leans each wall inward by the same distance. Keep enough
// material for a finite cap and respect the common 10,000 mm envelope.
export function draftLimits({ w, d, h }: Pick<Feature, 'w' | 'd' | 'h'>) {
  const bound = (clearance: number) =>
    Math.floor(Math.min(60, (Math.atan2(clearance, 2 * h) * 180) / Math.PI) * 1000) / 1000
  return { min: -bound(10000 - Math.max(w, d)), max: bound(Math.min(w, d) - 0.1) }
}
export const insetAtTop = (f: Feature) => (f.draft ? f.h * Math.tan((f.draft * Math.PI) / 180) : 0)
export function draftCap(f: Feature) {
  const q = 2 * insetAtTop(f)
  return { ...f, w: f.w - q, d: f.d - q, draft: undefined }
}
