import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Maximize, Minus, Plus } from 'lucide-react'
import { distance, type Pt } from './sketchTools'
import type { Projection } from './sheet'
import type { ViewName } from './orthographic'

type Touch = { start: Pt; at: Pt; drag: boolean }
export type Pending = { view: ViewName; a: Pt; b?: Pt }
const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
export function PaperPreview({
  width,
  height,
  svg,
  items,
  pending,
  hint,
  active,
  pick,
}: {
  width: number
  height: number
  svg: string
  items: Projection[]
  pending?: Pending
  active: boolean
  hint: string
  pick: (p: Pt, reach: number) => void
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  const [scale, setScale] = useState(1)
  const [pan, move] = useState<Pt>([0, 0])
  const pointers = useRef(new Map<number, Touch>())
  const reset = () => {
    move([0, 0])
    setZoom(1)
  }
  useLayoutEffect(() => {
    const el = viewport.current!
    const observer = new ResizeObserver(() => {
      const gap = el.clientWidth < 510 ? 16 : 44
      setScale(Math.max(0.05, Math.min((el.clientWidth - gap) / width, (el.clientHeight - gap) / height)))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [width, height])
  const clamp = (p: Pt, z: number): Pt =>
    p.map((x, i) => {
      const limit = Math.max(0, (i ? height : width) * scale * z * 0.5 - 35)
      return Math.max(-limit, Math.min(limit, x))
    }) as Pt
  const resize = (factor: number, where?: Pt, offset: Pt = [0, 0]) => {
    const z = Math.min(16, Math.max(1, zoom * factor)),
      r = z / zoom
    const rect = viewport.current!.getBoundingClientRect()
    const x = where ? where[0] - rect.x - rect.width / 2 : 0,
      y = where ? where[1] - rect.y - rect.height / 2 : 0
    move(z <= 1 ? [0, 0] : clamp([x + (pan[0] - x) * r + offset[0], y + (pan[1] - y) * r + offset[1]], z))
    setZoom(z)
  }
  const at = (e: PointerEvent): Pt => [e.clientX, e.clientY]
  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { start: at(e), at: at(e), drag: false })
    if (pointers.current.size > 1) for (const p of pointers.current.values()) p.drag = true
  }
  const drag = (e: PointerEvent) => {
    const pointer = pointers.current.get(e.pointerId)
    if (!pointer) return
    const p = at(e),
      q = pointer.at
    if (!pointer.drag && distance(p, pointer.start) < 5) return
    pointer.drag = true
    pointer.at = p
    const other = [...pointers.current.values()].find((o) => o !== pointer)
    if (other) {
      const prev = mid(q, other.at),
        now = mid(p, other.at)
      resize(distance(p, other.at) / Math.max(1, distance(q, other.at)), prev, [
        now[0] - prev[0],
        now[1] - prev[1],
      ])
    } else if (zoom > 1) move(clamp([pan[0] + p[0] - q[0], pan[1] + p[1] - q[1]], zoom))
  }
  const up = (e: PointerEvent) => {
    const pointer = pointers.current.get(e.pointerId)
    pointers.current.delete(e.pointerId)
    if (!pointer || pointer.drag || !active) return
    const rect = sheet.current!.getBoundingClientRect()
    const k = width / rect.width
    pick([(e.clientX - rect.x) * k, (e.clientY - rect.y) * k], (e.pointerType === 'touch' ? 17 : 10) * k)
  }
  const view = items.find((v) => v.name === pending?.view)
  const factor = scale * zoom
  // Preserve a legible minimum line thickness on small screens. Exported line weights stay in mm.
  const artwork = useMemo(
    () =>
      factor < 4
        ? svg.replace(
            /stroke-width="([.0-9]+)"/g,
            (_, n) => 'stroke-width="' + Math.max(+n, 0.6 / factor) + '"',
          )
        : svg,
    [svg, factor],
  )
  return (
    <div className="paper-space">
      <div
        className="paper-window"
        ref={viewport}
        onPointerDown={down}
        onPointerMove={drag}
        onPointerUp={up}
        onPointerCancel={(e) => pointers.current.delete(e.pointerId)}
        onWheel={(e) => resize(Math.exp(-e.deltaY * 0.0015), [e.clientX, e.clientY])}
        style={{ cursor: active ? 'crosshair' : zoom > 1 ? 'grab' : 'default' }}
      >
        <div
          className="paper-content"
          ref={sheet}
          style={{ width: width * factor, height: height * factor, marginLeft: pan[0], marginTop: pan[1] }}
        >
          <div dangerouslySetInnerHTML={{ __html: artwork }} />
          {pending &&
            view &&
            [pending.a, pending.b].map((point, i) => {
              if (!point) return null
              const [x, y] = view.toPaper(point)
              return <i className="paper-point" key={i} style={{ left: x * factor, top: y * factor }} />
            })}
        </div>
      </div>
      <div className="paper-nav">
        <span role="status">{hint}</span>
        <button title="Zoom sheet out" onClick={() => resize(0.75)}>
          <Minus />
        </button>
        <button title="Fit sheet" onClick={reset}>
          <Maximize />
        </button>
        <button title="Zoom sheet in" onClick={() => resize(1.5)}>
          <Plus />
        </button>
      </div>
    </div>
  )
}
