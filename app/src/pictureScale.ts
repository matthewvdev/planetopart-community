import { startOf, endOf, type Box, type Pt } from './sketchTools.ts'
import type { Piece } from './smooth.ts'
import type { TracedPicture } from './trace.ts'

/** Normalized coordinates on the original oriented picture, with Y down.
 * The trace is centered on its *material*, which can move when retracing.
 * A reference therefore belongs to the whole picture, never to its crop. */
export type Reference = { a: Pt; b: Pt; mm: number }
export type Anchor = { at: Pt; kind: 'center' | 'corner' }
export type PicturePreview = Pick<TracedPicture, 'frame' | 'within' | 'rough'> & { anchors: Anchor[] }
export type PictureSize = { width: number; height: number }

export const paperSize = ([x0, y0, x1, y1]: Box): Pt => [x1 - x0, y1 - y0]

export function onPaper([x0, y0, x1, y1]: Box, [x, y]: Pt): Pt {
  return [(x - x0) / (x1 - x0), (y1 - y) / (y1 - y0)]
}

export function referenceLength(frame: Box, [x, y]: Pt, [u, v]: Pt) {
  const [w, h] = paperSize(frame)
  return Math.hypot((u - x) * w, (v - y) * h)
}

export function measuredScale(frame: Box, { a, b, mm }: Reference) {
  if (!(mm > 0 && mm <= 10000 && [a, b].every((p) => p.every((n) => n >= 0 && n <= 1)))) return NaN
  const span = referenceLength(frame, a, b)
  return span > 0 ? mm / span : NaN
}

export function fitsDrawing({ width, height }: PictureSize, scale: number) {
  const extent = Math.max(width, height) * scale
  return Number.isFinite(extent) && extent >= 0.1 - 1e-8 && extent <= 10000 + 1e-8
}

/** Extract real features, not vertices of display polylines. Circular centers
 * and corners are useful references even if they are in a cutout. */
export function pictureAnchors(frame: Box, pieces: Piece[]): Anchor[] {
  const points = new Map<string, Anchor>()
  const add = (p: Pt, kind: Anchor['kind']) => {
    const at = onPaper(frame, p)
    if (!at.every((n) => n >= -1e-6 && n <= 1 + 1e-6)) return
    const key = at.map((n) => Math.round(n * 1e6)).join(',')
    if (kind === 'center' || !points.has(key))
      points.set(key, { at: [Math.min(1, Math.max(0, at[0])), Math.min(1, Math.max(0, at[1]))], kind })
  }
  for (const shape of pieces) {
    if (shape.kind === 'circle' || shape.kind === 'ellipse') add(shape.c, 'center')
    else if (shape.kind === 'bezier') {
      add(shape.p[0], 'corner')
      add(shape.p[3], 'corner')
    } else {
      add(startOf(shape), 'corner')
      add(endOf(shape), 'corner')
    }
  }
  return [...points.values()]
}

/** Use the rendered aspect ratio for picking, including on a narrow phone. */
export function nearAnchor(anchors: Anchor[], at: Pt, width: number, height: number, radius: number) {
  let candidate: Anchor | undefined
  for (const anchor of anchors) {
    const d = Math.hypot((anchor.at[0] - at[0]) * width, (anchor.at[1] - at[1]) * height)
    if (d < radius || (d === radius && anchor.kind === 'center')) {
      candidate = anchor
      radius = d
    }
  }
  return candidate
}
