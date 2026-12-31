import { RotateCcw } from 'lucide-react'
import { ed } from './store'
import { Choice } from './Fields'
import { angleAt, comparePicks, type Inspection } from './inspect'
import { pointToPointDistance, type Vec3 } from './measurements'
import { round } from './model'

const mm = (x: number) => round(x) + ' mm'
function describe(p: Inspection, index: number) {
  const initial = index ? 'B' : 'A'
  if (p.kind === 'face')
    return (
      <div key={index}>
        <b>{initial}</b> Area <strong>{round(p.area)} mm²</strong> · Rim {mm(p.perimeter)}
      </div>
    )
  if (p.diameter)
    return (
      <div key={index}>
        <b>{initial}</b> Fit Ø <strong>{mm(p.diameter)}</strong> · R {mm(p.diameter / 2)}
      </div>
    )
  return (
    <div key={index}>
      <b>{initial}</b> Length <strong>{mm(p.length)}</strong>
    </div>
  )
}
function Readout() {
  const list = ed.inspections,
    pts = ed.points as Vec3[]
  if (ed.measureMode === 'angle') {
    const deg = angleAt(pts)
    return deg === undefined ? (
      ['Pick first point', 'Pick the vertex', 'Pick last point'][pts.length] || 'Use three distinct points'
    ) : (
      <div>
        Angle <strong>{round(deg)}°</strong> · Supplement {round(180 - deg)}°
      </div>
    )
  }
  if (ed.measureMode === 'points') {
    if (pts.length < 2) return pts.length ? 'Pick end point' : 'Pick start point'
    const { delta, distance } = pointToPointDistance(pts[0], pts[1])
    return (
      <>
        <div>
          Distance <strong>{mm(distance)}</strong>
        </div>
        <div>
          {delta.map((d, i) => (
            <span key={i}>
              {'XYZ'[i]} {round(d)}{' '}
            </span>
          ))}{' '}
          mm
        </div>
      </>
    )
  }
  const faces = ed.measureMode === 'faces'
  if (!list.length) return faces ? 'Tap a flat face' : 'Tap a straight edge or circular rim'
  const both = list.length === 2 ? comparePicks(list[0], list[1]) : undefined
  return (
    <>
      {list.map(describe)}
      {both ? (
        <div>
          {both.distance !== undefined && (
            <>
              {both.label} <strong>{mm(both.distance)}</strong>
            </>
          )}
          {both.angle !== undefined && (
            <>
              {both.distance !== undefined ? ' · ' : ''}
              {both.angle < 0.001 ? (
                'Parallel'
              ) : (
                <>
                  Angle <strong>{round(both.angle)}°</strong>
                </>
              )}
            </>
          )}
        </div>
      ) : (
        <small>Tap another {faces ? 'face' : 'edge'} to compare</small>
      )}
      {faces && <small>Mesh estimate · Curves show a single facet</small>}
    </>
  )
}
export function InspectPanel() {
  const reset = () => {
    ed.points = []
    ed.inspections = []
    ed.notify()
  }
  return (
    <>
      <Choice
        label="Measure mode"
        value={ed.measureMode}
        opts={{ points: 'Distance', angle: 'Angle', faces: 'Faces', edges: 'Edges' }}
        onChange={(v) => {
          ed.measureMode = v
          reset()
        }}
      />
      <div className="inspection-results floating" role="status">
        <div>
          <Readout />
        </div>
        {!!(ed.points.length || ed.inspections.length) && (
          <button title="Measure again" aria-label="Measure again" className="icon" onClick={reset}>
            <RotateCcw size={16} />
          </button>
        )}
      </div>
    </>
  )
}
