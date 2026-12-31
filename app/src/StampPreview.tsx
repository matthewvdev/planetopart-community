import { useMemo, useRef, useState, type ReactNode, type PointerEvent } from 'react'
import { Crosshair, Maximize } from 'lucide-react'
import { dimension } from './dimension'
import { round } from './model'
import { stampFace, type StampFace, type StampPosition } from './faceArtwork'
import { ed } from './store'

export const showUnit = (input: string) => (/[a-z"'′″]/i.test(input) ? '' : 'mm')
type Values = { x: string; y: string; angle: string }
const origin: Values = { x: '0', y: '0', angle: '0' }
const length = (s: string, angle = false) => dimension(s, angle ? '°' : 'mm')
export function useStamp(insert: boolean, clear: () => void) {
  const [face] = useState(() => {
    if (!insert || ed.selection?.kind !== 'face') return
    try {
      return stampFace(ed.selectedFace, ed.selection)
    } catch {
      return
    }
  })
  const [enabled, enable] = useState(!!face)
  const [values, set] = useState(origin)
  const x = length(values.x),
    y = length(values.y),
    angle = length(values.angle, true)
  const valid = Math.abs(x) <= 10000 && Math.abs(y) <= 10000 && Math.abs(angle) <= 360
  const change = (p: Partial<Values>) => {
    clear()
    set((old) => ({ ...old, ...p }))
  }
  const active = enabled ? face : undefined
  const at: StampPosition = {
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
    angle: Number.isFinite(angle) ? angle : 0,
  }
  return { active, face, enable, values, at, change, valid: !active || valid }
}
type Placement = ReturnType<typeof useStamp>

function outline(f: StampFace) {
  return f.contours
    .map(
      (loop) =>
        loop
          .map(
            ([x, y], i) =>
              (i ? 'L' : 'M') + +(x - f.center[0]).toFixed(5) + ' ' + +(y - f.center[1]).toFixed(5),
          )
          .join('') + 'Z',
    )
    .join('')
}

interface ViewProps {
  placement: Placement
  width: number
  height: number
  scale: number
  disabled: boolean
  fit: (scale: number) => void
  children: ReactNode
}

export function StampPreview({ placement, width, height, scale, disabled, fit, children }: ViewProps) {
  const { active: face, at, change } = placement
  const drag = useRef<{ pointer: number; start: DOMPoint; x: number; y: number } | undefined>(undefined)
  const d = useMemo(() => (face ? outline(face) : ''), [face])
  const box = face || { width, height }
  const margin = Math.max(0.1, box.width, box.height) * 0.075
  const rad = (at.angle * Math.PI) / 180,
    c = Math.abs(Math.cos(rad)),
    s = Math.abs(Math.sin(rad))
  const view = [
    -box.width / 2 - margin,
    -box.height / 2 - margin,
    box.width + margin * 2,
    box.height + margin * 2,
  ]
  const point = (e: PointerEvent<SVGSVGElement>) =>
    new DOMPoint(e.clientX, e.clientY).matrixTransform(e.currentTarget.getScreenCTM()!.inverse())
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const held = drag.current
    if (!held || held.pointer !== e.pointerId) return
    const here = point(e)
    change({
      x: String(round(held.x + here.x - held.start.x)),
      y: String(round(held.y + held.start.y - here.y)),
    })
  }
  return (
    <>
      <div className={'art-preview' + (face ? ' art-surface' : '')}>
        <svg
          role="img"
          aria-label="Drawing preview"
          viewBox={view.join(' ')}
          onPointerDown={(e) => {
            if (!face || disabled || drag.current || e.button !== 0) return
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { pointer: e.pointerId, start: point(e), x: at.x, y: at.y }
          }}
          onPointerMove={move}
          onPointerUp={(e) => {
            if (e.pointerId === drag.current?.pointer) {
              move(e)
              drag.current = undefined
            }
          }}
          onLostPointerCapture={(e) => {
            if (drag.current?.pointer === e.pointerId) drag.current = undefined
          }}
          onPointerCancel={(e) => {
            if (drag.current?.pointer === e.pointerId) {
              change({ x: String(drag.current.x), y: String(drag.current.y) })
              drag.current = undefined
            }
          }}
        >
          <g transform="scale(1,-1)">
            {face && (
              <path
                d={d}
                fill="#d4e0f1"
                fillRule="evenodd"
                stroke="#6a80a6"
                strokeWidth={1.35}
                vectorEffect="non-scaling-stroke"
              />
            )}
            <g
              transform={
                face
                  ? 'translate(' + at.x + ' ' + at.y + ') rotate(' + at.angle + ') scale(' + scale + ')'
                  : undefined
              }
            >
              {children}
            </g>
          </g>
        </svg>
      </div>
      {face && (
        <div className="art-locate">
          <small>Drag to position</small>
          <button
            type="button"
            disabled={disabled}
            onClick={() => change({ x: '0', y: '0' })}
            title="Center on face"
          >
            <Crosshair size={14} />
            Center
          </button>
          <button
            type="button"
            disabled={disabled}
            title="Fit artwork to face"
            onClick={() => {
              const factor =
                0.74 * Math.min(face.width / (width * c + height * s), face.height / (height * c + width * s))
              fit(factor)
              change({ x: '0', y: '0' })
            }}
          >
            <Maximize size={14} />
            Fit
          </button>
        </div>
      )}
    </>
  )
}

export function StampFields({ placement, disabled }: { placement: Placement; disabled: boolean }) {
  const { active, values, change } = placement
  if (!active) return null
  const input = (axis: keyof Values, label: string) => {
    const n = length(values[axis], axis === 'angle')
    return (
      <label>
        {label}
        <span>
          <input
            aria-label={'Artwork ' + label.toLowerCase()}
            value={values[axis]}
            disabled={disabled}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => change({ [axis]: e.target.value })}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={() => {
              if (Number.isFinite(n)) change({ [axis]: String(round(n)) })
            }}
          />
          {axis === 'angle' ? (values.angle.includes('°') ? '' : '°') : showUnit(values[axis])}
        </span>
      </label>
    )
  }
  return (
    <div className="art-size art-offsets">
      {input('x', 'X offset')}
      {input('y', 'Y offset')}
      {input('angle', 'Angle')}
    </div>
  )
}
