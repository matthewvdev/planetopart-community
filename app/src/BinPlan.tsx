import { useRef, type PointerEvent } from 'react'
import { moveDivider, type BinLayout, type BinSpec } from './binLayout'

// Coordinates in this drawing are in actual millimeters. Positive Y points
// toward the back in CAD and down on screen.
type Divider = {
  row: number
  col: number
  x: number
  y: number
  length: number
  across: boolean
  angle?: number
}
export function BinPlan({
  plan,
  active,
  onPick,
  onEdit,
}: {
  plan: BinLayout
  active: number
  onPick: (row: number, slot: number) => void
  onEdit: (spec: BinSpec) => void
}) {
  const { spec: b, cells, innerRadius, depth } = plan,
    w = b.width,
    disc = b.shape === 'round'
  const extent = Math.max(w, depth),
    pad = extent * 0.045
  const dividers: Divider[] = []
  const drag = useRef<
    { id: number; start: number; line: Divider; initial: BinLayout; shift: number } | undefined
  >(undefined)
  const polar = (angle: number, r: number) =>
    [r * Math.sin((angle * Math.PI) / 180), -r * Math.cos((angle * Math.PI) / 180)].join(' ')
  function point(event: PointerEvent<SVGElement>, line: Divider) {
    const svg = event.currentTarget.ownerSVGElement!,
      matrix = svg.getScreenCTM()
    if (!matrix) return 0
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    return line.angle === undefined
      ? line.across
        ? local.y
        : local.x
      : (Math.atan2(local.x, -local.y) * 180) / Math.PI
  }
  function down(e: PointerEvent<SVGElement>, line: Divider) {
    if (e.button !== 0 || drag.current) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id: e.pointerId, line, initial: plan, start: point(e, line), shift: 0 }
  }
  function slide(e: PointerEvent<SVGElement>) {
    const move = drag.current
    if (!move || move.id !== e.pointerId) return
    const { line, initial } = move
    const current = point(e, line)
    const delta = current - move.start
    move.start = current
    move.shift += line.angle === undefined ? delta : ((delta + 540) % 360) - 180
    onEdit(
      moveDivider(
        initial,
        line.angle !== undefined ? 'angle' : line.across ? 'depth' : 'width',
        line.row,
        line.across ? line.row : line.col,
        move.shift,
      ),
    )
  }
  const end = () => {
    drag.current = undefined
  }
  const planFont = Math.max(1.2, extent * 0.034)
  const hit = extent * 0.063
  if (!disc)
    for (const c of cells) {
      if (c.column < plan.widths[c.row].length - 1)
        dividers.push({
          row: c.row,
          col: c.column,
          x: c.x + (c.w + b.divider) / 2,
          y: -c.y,
          length: c.d,
          across: false,
        })
      if (c.column === 0 && c.row < plan.depths.length - 1)
        dividers.push({
          row: c.row,
          col: 0,
          x: 0,
          y: -c.y + (c.d + b.divider) / 2,
          length: plan.span,
          across: true,
        })
    }
  if (disc)
    for (const c of cells.slice(1)) {
      const radians = (c.start! * Math.PI) / 180,
        mid = innerRadius * 0.72
      dividers.push({
        row: 0,
        col: c.column - 1,
        x: mid * Math.sin(radians),
        y: -mid * Math.cos(radians),
        length: innerRadius * 0.52,
        across: false,
        angle: c.start,
      })
    }
  return (
    <svg
      className="bin-plan"
      viewBox={[-w / 2 - pad, -depth / 2 - pad, w + 2 * pad, depth + 2 * pad].join(' ')}
      aria-label="Compartment layout"
      role="group"
    >
      <rect
        x={-w / 2}
        y={-depth / 2}
        width={w}
        height={depth}
        rx={disc ? w / 2 : b.radius}
        fill="#5779a7"
        stroke="#335888"
        strokeWidth={extent * 0.002}
      />
      {cells.map((c) => {
        const selected = c.row === active,
          angle = c.start ?? 0
        const both = c.w + ' × ' + c.d
        const text = disc ? c.w + '°' : c.w / (both.length * 0.61 + 1) >= planFont * 0.84 ? both : String(c.w)
        const font = disc
          ? Math.min(planFont, innerRadius * Math.min(1, c.w / 45) * 0.22)
          : Math.min(c.d * 0.32, planFont, c.w / (text.length * 0.61 + 1))
        const label = disc
          ? 'Sector ' + (c.column + 1) + ', ' + c.w + ' degrees'
          : 'Row ' + (c.row + 1) + ', slot ' + (c.column + 1) + ', ' + c.w + ' by ' + c.d + ' mm'
        return (
          <g
            key={c.row + '-' + c.column}
            aria-label={label}
            role="button"
            tabIndex={0}
            className={selected ? 'bin-cell chosen' : 'bin-cell'}
            onClick={() => onPick(c.row, c.column)}
            onKeyDown={(event) => {
              if (['Enter', ' '].includes(event.key)) {
                event.preventDefault()
                onPick(c.row, c.column)
              }
            }}
          >
            {disc ? (
              cells.length === 1 ? (
                <circle r={innerRadius} />
              ) : (
                <path
                  d={
                    'M0 0L' +
                    polar(angle, innerRadius) +
                    ' A' +
                    innerRadius +
                    ' ' +
                    innerRadius +
                    ' 0 ' +
                    (c.w > 180 ? 1 : 0) +
                    ' 1 ' +
                    polar(angle + c.w, innerRadius) +
                    'Z'
                  }
                />
              )
            ) : (
              <rect x={c.x - c.w / 2} y={-c.y - c.d / 2} width={c.w} height={c.d} rx={innerRadius} />
            )}
            {font > extent * 0.016 && (
              <text x={c.x} y={-c.y} fontSize={font} textAnchor="middle" dominantBaseline="central">
                {text}
              </text>
            )}
          </g>
        )
      })}
      {disc &&
        cells.length > 1 &&
        cells.map((c) => (
          <path
            key={c.column}
            pointerEvents="none"
            d={'M0 0L' + polar(c.start!, innerRadius)}
            stroke="#5779a7"
            strokeLinecap="square"
            strokeWidth={b.divider}
          />
        ))}
      {dividers.map((line) => (
        <g
          key={line.row + '-' + line.col + '-' + line.across}
          className={'bin-grip ' + (disc ? 'angular' : line.across ? 'across' : '')}
          transform={'translate(' + line.x + ' ' + line.y + ') rotate(' + (line.angle || 0) + ')'}
          onPointerDown={(e) => down(e, line)}
          onPointerMove={slide}
          onPointerUp={end}
          onLostPointerCapture={end}
          onPointerCancel={end}
        >
          <rect
            fill="transparent"
            x={-(line.across ? line.length : hit) / 2}
            y={-(line.across ? hit : line.length) / 2}
            width={line.across ? line.length : hit}
            height={line.across ? hit : line.length}
          />
          <path
            d={line.across ? 'M-' + hit * 0.65 + ' 0h' + hit * 1.3 : 'M0 -' + hit * 0.65 + 'v' + hit * 1.3}
            stroke="#2056d6"
            strokeWidth={hit * 0.31}
            strokeLinecap="round"
          />
          <circle r={hit * 0.08} fill="white" />
        </g>
      ))}
    </svg>
  )
}
