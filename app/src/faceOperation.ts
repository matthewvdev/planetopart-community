import type { Vec3 } from './measurements.ts'
export type FaceOperation = {
  kind: 'press' | 'shell'
  /** mm along the outward normal for push/pull. Positive wall thickness for a shell. */
  size: number
  point: Vec3
  normal: Vec3
}
export function validFaceOperation(op: FaceOperation) {
  const point = (p: Vec3) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
  return (
    !!op &&
    ['press', 'shell'].includes(op.kind) &&
    point(op.point) &&
    point(op.normal) &&
    Math.abs(Math.hypot(...op.normal) - 1) < 0.00001 &&
    Number.isFinite(op.size) &&
    Math.abs(op.size) <= 10000 &&
    (op.kind === 'shell' ? op.size >= 0.01 : Math.abs(op.size) >= 0.001)
  )
}
export const operationName = (operation: FaceOperation) =>
  operation.kind === 'shell' ? 'Shell' : operation.size < 0 ? 'Push face' : 'Pull face'
