import { useState } from 'react'
import { Trash2, Check, X, Link2, Unlink2, Plus } from 'lucide-react'
import { NumberBox } from './Fields'
import { TextPanel } from './TextPanel'
import { describe, isDimension, type Constraint, type NewConstraint } from './constraints'
import * as K from './sketch'
import type { PathUI } from './pathUI'
import { round } from './model'

const name = (s: string) =>
  (
    ({
      fixed: 'Pin point',
      coincident: 'Coincident',
      horizontal: 'Horizontal',
      vertical: 'Vertical',
      level: 'Level',
      upright: 'Vertical',
      parallel: 'Parallel',
      perpendicular: 'Perpendicular',
      collinear: 'Collinear',
      equal: 'Equal',
      tangent: 'Tangent',
      concentric: 'Concentric',
      midpoint: 'Midpoint',
      on: 'Point on curve',
      symmetric: 'Symmetric',
      length: 'Length',
      distance: 'Distance',
      distanceX: 'X distance',
      distanceY: 'Y distance',
      gap: 'Gap',
      radius: 'Radius',
      diameter: 'Diameter',
      angle: 'Angle',
    }) as Record<string, string>
  )[s] || s
export function PathSelection({ ui, extrude }: { ui: PathUI; extrude: (text: string) => void }) {
  const s = ui.data
  const c = ui.selected
  const p = ui.point
  const [radius, setRadius] = useState(2)
  const one = ui.picked.length === 1
  const guide = c && ui.item.guides.includes(ui.picked[0])
  const entity = one ? ui.entity : undefined
  const oval = entity?.kind === 'ellipse' ? K.axesOf(s, ui.picked[0]) : undefined
  const size = c && one && !oval ? K.sizeOf(s, ui.picked[0]) : undefined
  // A point that a spline runs through can go without taking the curve along.
  const loose = p && one && !!K.dropPoint(s, ui.picked[0])
  const limit = p && one ? K.cornerLimit(s, ui.picked[0]) : 0
  const offers =
    ui.picked.length > 3 ? [] : K.offers(s, ui.picked).filter((rule) => !size || rule.type !== size.type)
  const rules = s.constraints.filter(
    (r) =>
      !ui.picked.length || Object.entries(r).some(([k, v]) => k !== 'id' && ui.picked.includes(v as string)),
  )
  const apply = (r: NewConstraint) => ui.constrain(r)
  // The two sizes of an ellipse are kept as a radius and as half its length. People see its length and its width.
  const caption = (r: Constraint) =>
    K.lengthwise(s, r)
      ? 'Ellipse length'
      : 'curve' in r && r.type !== 'on' && s.curves[r.curve]?.kind === 'ellipse'
        ? 'Ellipse width'
        : name(r.type)
  const double = (r: Constraint) =>
    K.lengthwise(s, r) || (r.type === 'radius' && s.curves[r.curve]?.kind === 'ellipse') ? 2 : 1
  return (
    <div className="selection-fields">
      <div className="row">
        <button
          className={ui.multi ? 'soft chosen' : 'soft'}
          aria-pressed={ui.multi}
          onClick={() => {
            ui.multi = !ui.multi
            if (!ui.multi) ui.picked = ui.picked.slice(0, 1)
            ui.events.refresh()
          }}
        >
          <Link2 size={15} /> Select multiple
        </button>
        <div className="spacer" />
        {c && (
          <button className="icon" title="Delete curve" onClick={() => ui.remove()}>
            <Trash2 size={16} />
          </button>
        )}
        {ui.active && (
          <button className="icon" title="Clear selection" onClick={() => ui.stop()}>
            <X size={16} />
          </button>
        )}
      </div>
      {entity?.kind === 'text' && <TextPanel ui={ui} extrude={extrude} />}
      {size && (
        <div className="row cut-offset">
          <strong>
            {name(size.type)}
            {size.id ? ' · locked' : ''}
          </strong>
          {size.reference ? (
            <span>{round(size.value)} mm</span>
          ) : (
            <NumberBox label="Curve size" min={0.001} value={size.value} onChange={(n) => ui.size(n)} />
          )}
        </div>
      )}
      {oval && (
        <div className="loft-fields">
          {(['long', 'other'] as const).map((k) => (
            <div className="loft-field" key={k}>
              <span>{(k === 'long') === oval.long >= oval.other ? 'Length' : 'Width'}</span>
              <NumberBox
                label={(k === 'long') === oval.long >= oval.other ? 'Ellipse length' : 'Ellipse width'}
                min={0.002}
                value={oval[k]}
                onChange={(n) => ui.axis(k, n)}
              />
            </div>
          ))}
        </div>
      )}
      {entity?.kind === 'spline' && (
        <div className="row cut-offset">
          <strong>
            Spline · {entity.via.length} points
            {entity.closed ? ', closed' : ''}
          </strong>
          <button className="soft" onClick={() => ui.addPoint()}>
            <Plus size={15} /> Add point
          </button>
        </div>
      )}
      {loose && (
        <button className="soft" onClick={() => ui.remove()}>
          <Trash2 size={15} /> Delete point
        </button>
      )}
      {p && one && (
        <div className="loft-fields">
          {(['X', 'Y'] as const).map((a, i) => (
            <div className="loft-field" key={a}>
              <span>Point {a}</span>
              <NumberBox
                label={'Vertex ' + a}
                value={p[i]}
                onChange={(n) => ui.setPoint(i === 0 ? [n, p[1]] : [p[0], n])}
              />
            </div>
          ))}
          {limit > 0 && (
            <>
              <NumberBox
                label="Corner radius"
                min={0.01}
                max={round(limit)}
                value={Math.min(radius, limit)}
                onChange={setRadius}
              />
              <button className="soft" onClick={() => ui.round(Math.min(radius, limit))}>
                Round corner
              </button>
            </>
          )}
        </div>
      )}
      <div className="path-rules">
        {c && one && (
          <button className="soft" aria-pressed={guide} onClick={() => ui.construction()}>
            {guide && <Check size={14} />} Construction
          </button>
        )}
        {offers.map((r) => (
          <button key={r.type} onClick={() => apply(r)} className="soft">
            {name(r.type)}
          </button>
        ))}
      </div>
      {!!ui.item.curves.length && (
        <button className="soft repeat-open" onClick={() => ui.startRepeat()}>
          Mirror or pattern
        </button>
      )}
      {rules.length > 0 && (
        <details className="precision" open={ui.active || undefined}>
          <summary>Constraints · {rules.length}</summary>
          {rules.map((r) => (
            <div key={r.id} className="path-rule">
              <span title={describe(r)}>
                {caption(r)}
                {r.reference ? ' (ref)' : ''}
              </span>
              {isDimension(r) && !r.reference && r.id !== size?.id && (
                <NumberBox
                  label={caption(r) + ' dimension'}
                  value={r.value * double(r)}
                  unit={r.type === 'angle' ? '°' : 'mm'}
                  onChange={(n) => ui.dimension(r.id, n / double(r))}
                />
              )}
              <button className="icon" title={'Release ' + caption(r)} onClick={() => ui.release(r.id)}>
                <Unlink2 size={15} />
              </button>
            </div>
          ))}
        </details>
      )}
    </div>
  )
}
