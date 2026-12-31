import { memo, useEffect, useState } from 'react'
import { Pause, Play, RotateCcw } from 'lucide-react'
import type { gearPlan, GearProfile } from './gearPart'

type Plan = ReturnType<typeof gearPlan>
const wheelColors = [
  { fill: '#82b9f5', edge: '#205884', line: '#164675' },
  { fill: '#f5bd75', edge: '#95521c', line: '#7c4019' },
]
const Profile = memo(function Profile({ gear, index }: { gear: GearProfile; index: number }) {
  const { pitch, outer, root, bore, points } = gear
  const r = bore / 2
  const path =
    'M' +
    points.map(([x, y]) => x + ',' + y).join('L') +
    'Z' +
    (r ? 'M' + r + ' 0 A' + r + ' ' + r + ' 0 1 0 ' + -r + ' 0 A' + r + ' ' + r + ' 0 1 0 ' + r + ' 0 Z' : '')
  const color = wheelColors[index]
  return (
    <>
      <path
        d={path}
        fill={color.fill}
        fillRule="evenodd"
        stroke={color.edge}
        strokeWidth="1"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      <circle
        r={pitch / 2}
        stroke={color.line}
        fill="none"
        strokeDasharray="5 3"
        opacity=".8"
        vectorEffect="non-scaling-stroke"
      />
      <line
        x1={r + (root / 2 - r) * 0.15}
        x2={root / 2 - (root / 2 - r) * 0.14}
        stroke={color.line}
        strokeWidth={Math.min(outer * 0.02, (root / 2 - r) * 0.2)}
        strokeLinecap="round"
      />
    </>
  )
})

export function GearMotion({ plan }: { plan: Plan }) {
  const [angle, setAngle] = useState(0)
  const [playing, play] = useState(false)
  const [scrubbing, setScrubbing] = useState<number>()
  useEffect(() => {
    if (!playing) return
    let frame = 0,
      last = performance.now()
    const tick = (now: number) => {
      const dt = Math.max(0, Math.min(64, now - last))
      last = now
      setAngle((a) => a + dt * 0.036)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing])
  const { gears, distance, ratio } = plan
  const r1 = gears[0].outer / 2,
    r2 = gears.at(-1)!.outer / 2
  const height = 2 * Math.max(r1, r2),
    width = distance + r1 + r2,
    pad = width * 0.045
  // Keep the driven wheel's phase when scrubbing after a full turn.
  // Include the right endpoint so the slider can rest at exactly 360°.
  const turns = scrubbing ?? Math.floor(angle / 360)
  const a = angle - turns * 360
  return (
    <div className="gear-motion">
      <svg
        aria-label={gears.length === 2 ? 'Meshing gear profiles' : 'Gear profile'}
        role="img"
        viewBox={[-r1 - pad, -height / 2 - pad, width + 2 * pad, height + 2 * pad].join(' ')}
      >
        <g transform="scale(1 -1)">
          {gears.map((g, i) => (
            <g key={i} transform={'translate(' + g.x + ' ' + g.y + ')'}>
              <g
                data-wheel={i ? 'driven' : 'driver'}
                transform={'rotate(' + (i ? -angle / ratio : angle) + ')'}
              >
                <Profile gear={g} index={i} />
              </g>
              <path
                d={'M' + -width * 0.016 + ' 0h' + width * 0.032 + 'M0 ' + -width * 0.016 + 'v' + width * 0.032}
                stroke="#223858"
                vectorEffect="non-scaling-stroke"
              />
            </g>
          ))}
        </g>
      </svg>
      <div className="gear-player">
        <button
          type="button"
          className="primary"
          aria-label={playing ? 'Pause motion' : 'Play motion'}
          onClick={() => {
            setScrubbing(undefined)
            play(!playing)
          }}
        >
          {playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <input
          type="range"
          aria-label="Driver angle"
          aria-valuetext={Math.round(a) + ' degrees'}
          min="0"
          max="360"
          step=".5"
          value={a}
          onChange={(e) => {
            play(false)
            setScrubbing(turns)
            setAngle(turns * 360 + Number(e.target.value))
          }}
        />
        <output>{Math.round(a)}°</output>
        <button
          className="icon"
          aria-label="Reset motion"
          onClick={() => {
            play(false)
            setScrubbing(undefined)
            setAngle(0)
          }}
        >
          <RotateCcw size={16} />
        </button>
      </div>
    </div>
  )
}
