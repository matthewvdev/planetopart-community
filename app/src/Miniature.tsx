import { useLayoutEffect, useRef } from 'react'
import type { SolidMesh } from './model'
import { renderMiniature, type ViewSettings } from './illustrate'
export function Miniature({ meshes, label, ...view }: ViewSettings & { meshes: SolidMesh[]; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { width, height, angle, tilt, frame, focus, mark, colors } = view
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const data = ctx.createImageData(width, height)
    data.data.set(renderMiniature(meshes, { width, height, angle, tilt, frame, focus, mark, colors }))
    ctx.putImageData(data, 0, 0)
  }, [meshes, width, height, angle, tilt, frame, focus, mark, colors])
  return (
    <canvas
      className="cad-miniature"
      ref={canvas}
      role="img"
      aria-label={label}
      width={width}
      height={height}
    />
  )
}
