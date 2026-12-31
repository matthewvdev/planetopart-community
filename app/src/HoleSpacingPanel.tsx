import { useMemo, useState } from 'react'
import { CopyPlus, MoveHorizontal } from 'lucide-react'
import { isSTLPlateCandidate } from './plateRecovery'
import { type Feature, round } from './model'
import { dimension } from './dimension'
import { boundsOf, distance } from './sketchTools'
import { Choice } from './Fields'
import { pathData } from './artwork'
import { holeLayout, clearance, pairLocations, spaceHoles, type HoleLayout, type Anchor } from './holeSpacing'
import { showUnit } from './StampPreview'
import { ed } from './store'
import './holeSpacing.css'

export function SpacingAction({ feature }: { feature: Feature }) {
  const layout = useMemo(() => holeLayout(ed.doc, feature), [feature, ed.doc])
  if (ed.tool !== 'select') return null
  if (isSTLPlateCandidate(ed.doc, feature))
    return (
      <button className="soft" onClick={() => ed.show('plate')}>
        <CopyPlus size={16} />
        {feature.mesh?.format === 'glb' ? 'Edit GLB plate' : 'Edit STL plate'}
      </button>
    )
  if (!layout) return null
  return (
    <button className="soft" onClick={() => ed.show('spacing')}>
      <MoveHorizontal size={16} />
      Hole spacing
    </button>
  )
}
export function HoleSpacingPanel() {
  const layout = useMemo(() => holeLayout(ed.doc), [ed.doc])
  const [first, pickA] = useState(() =>
    Math.max(0, layout?.holes.findIndex((h) => h.feature.id === ed.doc.selected) ?? 0),
  )
  const [second, pickB] = useState(first === 0 ? 1 : 0)
  if (!layout) return <p>Choose a plate with two round through holes.</p>
  const pick = (n: number) => {
    if (first !== n && second !== n) {
      pickA(second)
      pickB(n)
    }
  }
  const choices = (skip: number) =>
    Object.fromEntries(
      layout.holes.flatMap((h, i) => (i === skip ? [] : [[String(i), i + 1 + ' · ' + h.feature.name]])),
    )
  return (
    <>
      <div className="art-intro">
        <strong>{layout.root.name}</strong>
        <small>{layout.holes.length} holes</small>
      </div>
      {layout.holes.length > 2 && (
        <div className="spacing-choices">
          <div>
            Hole A
            <Choice label="Hole A" value={String(first)} onChange={(n) => pickA(+n)} opts={choices(second)} />
          </div>
          <div>
            Hole B
            <Choice label="Hole B" value={String(second)} onChange={(n) => pickB(+n)} opts={choices(first)} />
          </div>
        </div>
      )}
      <Pair key={first + '-' + second} layout={layout} first={first} second={second} pick={pick} />
    </>
  )
}

function Pair({
  layout,
  first,
  second,
  pick,
}: {
  layout: HoleLayout
  first: number
  second: number
  pick: (n: number) => void
}) {
  const { holes, outline } = layout
  const a = holes[first],
    b = holes[second]
  const baseline = distance(a.at, b.at)
  const [input, setInput] = useState(String(round(baseline)))
  const [common, setCommon] = useState('')
  const [anchor, keep] = useState<Anchor>('middle')
  const [error, fail] = useState('')
  // Leaving the displayed value untouched must not round a diagonal layout.
  const span = input === String(round(baseline)) ? baseline : dimension(input)
  const diameter = common.trim() ? dimension(common) : undefined
  const edit = { first, second, span, anchor, diameter }
  let warning = '',
    positions = holes
  try {
    const next = pairLocations(layout, edit)
    if (!!a.curve !== !!b.curve) throw Error('Choose two sketch holes or two independent holes.')
    clearance(layout, next)
    positions = next
  } catch (reason) {
    warning = (reason as Error).message
  }
  const delta = round(span - baseline)
  const changed =
    !!delta ||
    (diameter !== undefined &&
      (Math.abs(a.diameter - diameter) > 1e-6 || Math.abs(b.diameter - diameter) > 1e-6))
  const valid = !warning && changed
  const practice = ed.tutorial?.id === ed.doc.id && ed.tutorial.task === 'spacing' && !ed.tutorial.paused
  const goal = !(Math.abs(span - 55) < 0.0005)
    ? 'Set Center spacing to 55 mm.'
    : !diameter || !(Math.abs(diameter - 6.35) < 0.0005)
      ? 'Enter 6.35 mm or 1/4 in for Both diameters.'
      : anchor !== 'middle'
        ? 'Choose Midpoint to keep the pair centered.'
        : 'Choose Apply spacing to update both holes.'
  const [left, bottom, right, top] = boundsOf(outline)
  const w = right - left,
    h = top - bottom,
    margin = 0.125 * Math.max(w, h)
  const unit = Math.max(w, h * 1.75) / 300
  const [u, v] = [positions[first], positions[second]]
  const apply = () => {
    if (!valid) return
    try {
      const patch = spaceHoles(ed.doc, layout, edit)
      ed.clearFace()
      // Geometry and the driving sketch were rebuilt as one validated edit.
      ed.update(patch, false, true)
      ed.show(null)
      ed.toast('Hole spacing · ' + round(span) + ' mm')
    } catch (reason) {
      fail((reason as Error).message)
    }
  }
  return (
    <form
      className={practice ? 'spacing-practice' : undefined}
      onSubmit={(e) => {
        e.preventDefault()
        apply()
      }}
    >
      <div className="art-preview spacing-preview">
        <svg
          role="img"
          aria-label="Hole spacing preview"
          viewBox={[left - margin, -top - margin, w + 2 * margin, h + 2 * margin].join(' ')}
        >
          <g transform="scale(1,-1)">
            <path
              d={pathData(outline, true)}
              fill="#d9e6f7"
              stroke="#637faa"
              vectorEffect="non-scaling-stroke"
              strokeWidth="1.4"
            />
            {layout.obstacles.map((loop, i) => (
              <path
                key={i}
                d={pathData(loop, true)}
                fill="#f9fcff"
                stroke="#96a9c2"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {positions.map((item, i) => {
              const on = i === first || i === second
              const [cx, cy] = item.at
              return (
                <g key={item.feature.id} className={!on ? 'spacing-other' : ''} onClick={() => pick(i)}>
                  {item.feature.drill && item.feature.drill.style !== 'plain' && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={item.feature.drill.head / 2}
                      fill="#c8d7ef"
                      stroke="#7891b5"
                      vectorEffect="non-scaling-stroke"
                    />
                  )}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={item.diameter / 2}
                    fill="#fff"
                    stroke={on ? '#125de6' : '#6780a2'}
                    strokeWidth={on ? 2 : 1.2}
                    vectorEffect="non-scaling-stroke"
                  />
                  <circle cx={cx} cy={cy} r={2 * unit} fill={on ? '#155be0' : '#466690'} />
                  {!on && <circle cx={cx} cy={cy} r={11 * unit} fill="transparent" />}
                </g>
              )
            })}
            <line
              x1={u.at[0]}
              y1={u.at[1]}
              x2={v.at[0]}
              y2={v.at[1]}
              stroke="#145cd9"
              strokeDasharray="6 3"
              strokeWidth="1.6"
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />
          </g>
          {[u, v].map((item, i) => {
            const vertical = Math.abs(u.at[1] - v.at[1]) > Math.abs(u.at[0] - v.at[0])
            const shift = item.diameter / 2 + 14 * unit
            const x = item.at[0] + (vertical ? (item.at[0] < (left + right) / 2 ? 1 : -1) * shift : 0)
            const y = -item.at[1] + (!vertical ? (item.at[1] > (top + bottom) / 2 ? 1 : -1) * shift : 0)
            return (
              <g key={i} transform={'translate(' + x + ' ' + y + ')'} pointerEvents="none">
                <circle r={10 * unit} fill="#174caa" />
                <text textAnchor="middle" fontWeight="650" fill="white" fontSize={11 * unit} y={4 * unit}>
                  {i ? 'B' : 'A'}
                </text>
              </g>
            )
          })}
        </svg>
      </div>
      <div className="spacing-readout">
        <span>Original {round(baseline)} mm</span>
        <strong>
          {valid && delta
            ? (delta > 0 ? '+' : '') + delta + ' mm'
            : 'Ø ' +
              round(a.diameter) +
              (round(a.diameter) !== round(b.diameter) ? ' / ' + round(b.diameter) : '') +
              ' mm'}
        </strong>
      </div>
      {practice && (
        <p className="spacing-goal" role="status">
          {goal}
        </p>
      )}
      <div className="art-size">
        <label>
          Center spacing
          <span>
            <input
              aria-label="Center spacing"
              onKeyDown={(event) => {
                if (practice && event.key === 'Enter') {
                  event.preventDefault()
                  event.currentTarget.form
                    ?.querySelector<HTMLInputElement>('[aria-label="Both diameters"]')
                    ?.focus()
                }
              }}
              autoComplete="off"
              value={input}
              spellCheck={false}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => {
                setInput(e.target.value)
                fail('')
              }}
            />
            {showUnit(input)}
          </span>
        </label>
        <label>
          Both diameters
          <span>
            <input
              aria-label="Both diameters"
              autoComplete="off"
              value={common}
              placeholder="Keep current"
              spellCheck={false}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => {
                setCommon(e.target.value)
                fail('')
              }}
            />
            {showUnit(common)}
          </span>
        </label>
      </div>
      <fieldset className="spacing-fixed">
        <legend>Keep fixed</legend>
        <div className="art-mode">
          {(['first', 'middle', 'second'] as const).map((option, i) => (
            <button
              type="button"
              key={option}
              aria-pressed={anchor === option}
              onClick={() => {
                keep(option)
                fail('')
              }}
            >
              {['Hole A', 'Midpoint', 'Hole B'][i]}
            </button>
          ))}
        </div>
      </fieldset>
      <p className="art-hint">
        {anchor === 'middle'
          ? 'Both centers move equally along the line.'
          : anchor === 'first'
            ? 'Hole A stays in place. Only hole B moves.'
            : 'Hole B stays in place. Only hole A moves.'}{' '}
        {!practice && 'Leave the diameter blank to keep each size.'}
      </p>
      <div className="art-buttons">
        {(warning || error) && (
          <div className="error" role="alert">
            {warning || error}
          </div>
        )}
        <div className="pair">
          <button type="button" className="soft" onClick={() => ed.show(null)}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!valid}>
            Apply spacing
          </button>
        </div>
      </div>
    </form>
  )
}
