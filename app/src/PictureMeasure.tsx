import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { Magnet, RotateCcw, ScanLine } from 'lucide-react'
import { dimension } from './dimension'
import { round } from './model'
import { showUnit } from './StampPreview'
import { pixelsOf } from './pictureFile'
import type { Pt } from './sketchTools'
import {
  fitsDrawing,
  measuredScale,
  nearAnchor,
  paperSize,
  referenceLength,
  type Reference,
  type PicturePreview,
  type PictureSize,
} from './pictureScale'

type Props = {
  file: File
  preview: PictureSize & { outlines: string }
  picture: PicturePreview
  saved?: Reference
  close: (result?: Reference) => void
}

const bound = (x: number) => Math.min(1, Math.max(0, x))

/** A separate step keeps measuring on the full sheet independent of face
 * placement. Canvas and SVG share the same aspect-fit rectangle. The
 * original bytes are never inserted as markup or persisted in a design. */
export function PictureMeasure({ file, preview, picture, saved, close }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState([1, 1])
  const [ready, setReady] = useState(false)
  const [error, fail] = useState('')
  const [points, setPoints] = useState<Pt[]>(saved ? [saved.a, saved.b] : [])
  const [input, edit] = useState(saved ? String(saved.mm) : '')
  const [snap, toggleSnap] = useState(true)
  const [overlay, toggleOverlay] = useState(true)
  const [cursor, setCursor] = useState<Pt>()
  const [hover, setHover] = useState('')
  const [active, setActive] = useState(0)
  const held = useRef<{ id: number; index: number; before: Pt[] } | null>(null)
  const { frame, anchors } = picture
  const [w, h] = paperSize(frame)
  const fit = Math.min(area[0] / w, area[1] / h)
  const width = w * fit,
    height = h * fit
  const [a, b] = points
  const known = dimension(input)
  const length = b ? referenceLength(frame, a, b) : 0
  const scale = b ? measuredScale(frame, { a, b, mm: known }) : NaN
  const short = b && length * fit < 3
  const valid = ready && !short && fitsDrawing(preview, scale)
  const warning =
    error ||
    (short
      ? 'Choose two points farther apart.'
      : b && input.trim() && !valid
        ? known > 0 && known <= 10000
          ? 'The scaled part must be 0.1 to 10,000 mm across.'
          : 'Enter a distance greater than 0 and up to 10,000 mm.'
        : '')
  const prompt = !a
    ? 'Tap the first point.'
    : !b
      ? 'Tap the second point.'
      : 'Enter the distance between the points.'
  useLayoutEffect(() => {
    const el = box.current!
    const measure = () => setArea([el.clientWidth, el.clientHeight])
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    el.closest('.dialog')?.scrollTo(0, 0)
    el.focus({ preventScroll: true })
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    let stop = false
    file
      .arrayBuffer()
      .then(pixelsOf)
      .then(({ width, height, data }) => {
        if (stop || !canvas.current) return
        const target = canvas.current
        target.width = width
        target.height = height
        const ctx = target.getContext('2d')
        if (!ctx) throw Error('Picture preview unavailable.')
        ctx.putImageData(new ImageData(data, width, height), 0, 0)
        setReady(true)
      })
      .catch(() => {
        if (!stop) fail('Cannot preview the picture. Go back and set a width or height instead.')
      })
    return () => {
      stop = true
    }
  }, [file])
  const mark = (at: Pt, index: number, radius: number) => {
    const hit = snap ? nearAnchor(anchors, at, width, height, radius) : undefined
    const point = hit?.at ?? at
    setHover(hit?.kind === 'center' ? 'Center' : hit ? 'Corner' : '')
    setPoints((prev) => {
      const next = prev.slice()
      next[index] = point
      return next
    })
    setActive(index)
  }
  const position = (e: PointerEvent<HTMLDivElement>, clamp = false): Pt | undefined => {
    const r = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - r.left - r.width / 2) / width + 0.5,
      y = (e.clientY - r.top - r.height / 2) / height + 0.5
    if (!clamp && (x < 0 || x > 1 || y < 0 || y > 1)) return
    return [bound(x), bound(y)]
  }
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!ready || held.current || e.button !== 0) return
    const at = position(e)
    if (!at) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const radius = e.pointerType === 'touch' ? 14 : 9
    const howFar = (p: Pt) => Math.hypot((p[0] - at[0]) * width, (p[1] - at[1]) * height)
    const index = !a ? 0 : b ? (howFar(a) < howFar(b) ? 0 : 1) : howFar(a) < radius ? 0 : 1
    held.current = { id: e.pointerId, index, before: points }
    setCursor(undefined)
    mark(at, index, radius)
  }
  const moving = (e: PointerEvent<HTMLDivElement>) => {
    if (held.current?.id !== e.pointerId) return
    mark(position(e, true)!, held.current.index, e.pointerType === 'touch' ? 14 : 9)
  }
  const cancel = (e: PointerEvent<HTMLDivElement>) => {
    if (held.current?.id !== e.pointerId) return
    setPoints(held.current.before)
    held.current = null
    setHover('')
  }
  const marker = (p: Pt, index: number) => (
    <g key={index} transform={'translate(' + p[0] * width + ' ' + p[1] * height + ')'} data-mark={index}>
      <circle r="8" fill={index === active ? '#165bec' : '#15386b'} stroke="white" strokeWidth="2" />
      <path d="M-13 0H13 M0 -13V13" stroke="#10294d" strokeWidth="1.5" />
      <path d="M-5 0H5 M0 -5V5" stroke="white" strokeWidth="1.5" />
    </g>
  )
  return (
    <form
      className="pic-measure"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid) close({ a, b, mm: known })
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          close()
        }
      }}
    >
      <div className="pic-heading">
        <strong>Set scale</strong>
        <button
          type="button"
          disabled={!a}
          onClick={() => {
            setPoints([])
            edit('')
            setCursor(undefined)
            setHover('')
          }}
        >
          <RotateCcw size={15} />
          Start over
        </button>
      </div>
      <p className="pic-instruction" role="status">
        {prompt}
      </p>
      <div
        ref={box}
        className="pic-stage"
        role="group"
        tabIndex={0}
        aria-label="Scale reference points"
        aria-describedby="pic-help"
        onPointerDown={onDown}
        onPointerMove={moving}
        onPointerUp={(e) => {
          if (held.current?.id === e.pointerId) {
            moving(e)
            held.current = null
          }
        }}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onKeyDown={(e) => {
          if (!ready) return
          const x = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
          const y = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
          if (x || y) {
            e.preventDefault()
            const [u, v] = cursor ?? (b ? points[active] : undefined) ?? [0.5, 0.5]
            const speed = e.shiftKey ? 10 : 1
            setCursor([bound(u + (x * speed) / width), bound(v + (y * speed) / height)])
          } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            mark(cursor ?? [0.5, 0.5], points.length < 2 ? points.length : active, 9)
            setCursor(undefined)
          } else if (e.key.toLowerCase() === 'x' && b) {
            setActive(1 - active)
            setCursor(undefined)
          }
        }}
      >
        <div className="pic-frame" style={{ width, height }}>
          <canvas ref={canvas} aria-hidden="true" />
          <svg width={width} height={height} aria-hidden="true">
            {overlay && (
              <g transform={'scale(' + fit + ' ' + -fit + ') translate(' + -frame[0] + ' ' + -frame[3] + ')'}>
                <path
                  d={preview.outlines}
                  fill="none"
                  stroke="white"
                  strokeWidth="3.2"
                  opacity=".84"
                  vectorEffect="non-scaling-stroke"
                />
                <path
                  d={preview.outlines}
                  fill="none"
                  stroke="#0074ff"
                  strokeWidth="1.6"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            )}
            {snap &&
              anchors.length <= 250 &&
              anchors.map(({ at, kind }, i) =>
                kind === 'center' ? (
                  <g
                    key={i}
                    transform={'translate(' + at[0] * width + ' ' + at[1] * height + ')'}
                    data-snap="center"
                  >
                    <circle r="5" fill="#fff" stroke="#0054c9" strokeWidth="1.25" />
                    <path d="M-3 0H3M0 -3V3" stroke="#075ada" strokeWidth="1.5" />
                  </g>
                ) : null,
              )}
            {b && (
              <g>
                <line
                  x1={a[0] * width}
                  y1={a[1] * height}
                  x2={b[0] * width}
                  y2={b[1] * height}
                  stroke="white"
                  strokeWidth="4"
                />
                <line
                  x1={a[0] * width}
                  y1={a[1] * height}
                  x2={b[0] * width}
                  y2={b[1] * height}
                  stroke="#0f54dd"
                  strokeWidth="2"
                  strokeDasharray="6 3"
                />
              </g>
            )}
            {points.map(marker)}
            {cursor && (
              <circle
                cx={cursor[0] * width}
                cy={cursor[1] * height}
                r="10"
                fill="none"
                stroke="#ed5615"
                strokeWidth="2"
              />
            )}
          </svg>
        </div>
        {!ready && !error && <small>Loading picture…</small>}
        {hover && <span className="pic-snap">{hover}</span>}
      </div>
      <div className="pic-toggles">
        <button type="button" aria-pressed={overlay} onClick={() => toggleOverlay(!overlay)}>
          <ScanLine size={16} />
          Overlay
        </button>
        <button
          type="button"
          aria-pressed={snap}
          onClick={() => {
            toggleSnap(!snap)
            setHover('')
          }}
        >
          <Magnet size={16} />
          Snap
        </button>
      </div>
      <div className="art-size pic-known">
        <label>
          Known distance
          <span>
            <input
              aria-label="Known distance"
              disabled={!b}
              placeholder="e.g. 32 or 1 in"
              spellCheck={false}
              autoComplete="off"
              onFocus={(e) => e.currentTarget.select()}
              value={input}
              onChange={(e) => edit(e.target.value)}
            />
            {showUnit(input)}
          </span>
        </label>
        <div>
          <small>Estimated size</small>
          <strong aria-live="polite">
            {valid ? round(preview.width * scale) + ' × ' + round(preview.height * scale) + ' mm' : '—'}
          </strong>
        </div>
      </div>
      <p className="art-hint" id="pic-help">
        Use two hole centers or corners. Drag either point to adjust it. For best results, use a straight-on
        photo.
        <span className="pic-keys">
          {' '}
          Arrow keys move the cursor. Press Enter to mark a point and X to switch ends.
        </span>
      </p>
      <div className="art-buttons">
        {warning && (
          <div role="alert" className="error">
            {warning}
          </div>
        )}
        <div className="pair">
          <button className="soft" type="button" onClick={() => close()}>
            Back
          </button>
          <button className="primary" disabled={!valid} type="submit">
            Apply scale
          </button>
        </div>
      </div>
    </form>
  )
}
