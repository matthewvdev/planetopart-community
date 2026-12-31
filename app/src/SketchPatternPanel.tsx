import { Check, Maximize, X } from 'lucide-react'
import { Choice, NumberBox } from './Fields'
import { ed } from './store'
import type { PathUI } from './pathUI'
import type { Repeat } from './sketchPattern'

export function SketchPatternPanel({ ui }: { ui: PathUI }) {
  const r = ui.repeat!
  const change = (patch: Partial<Repeat>) => {
    ui.repeat = { ...r, ...patch }
    ui.events.refresh()
  }
  const preview = ui.previewRepeat!
  const field = (k: 'x' | 'y' | 'cols' | 'rows' | 'degrees' | 'count' | 'dx' | 'dy', name: string) => {
    const count = k === 'cols' || k === 'rows' || k === 'count'
    const angle = k === 'degrees'
    return (
      <div className="loft-field">
        <span>{name}</span>
        <NumberBox
          label={name}
          value={r[k]}
          min={count ? 1 : angle ? -360 : -10000}
          max={count ? 128 : angle ? 360 : 10000}
          unit={count ? '' : angle ? '°' : 'mm'}
          onChange={(n) => change({ [k]: count ? Math.round(n) : n })}
        />
      </div>
    )
  }
  const lines = ui.item.curves.filter((c) => c.kind === 'line')
  return (
    <section className="loft-panel path-panel sketch-repeat" aria-label="Sketch copies">
      <div className="section-h">
        Sketch copies
        <span className="spacer" />
        <button className="icon" title="Fit sketch" onClick={() => ed.stage?.fit()}>
          <Maximize />
        </button>
        <button className="icon" title="Close sketch copies" onClick={() => ui.cancelRepeat()}>
          <X />
        </button>
      </div>
      <div className="loft-scroll">
        <div className="tabs">
          {(['grid', 'polar', 'mirror'] as const).map((mode, i) => (
            <button key={mode} className={mode === r.mode ? 'on' : ''} onClick={() => change({ mode })}>
              {['Grid', 'Circular', 'Mirror'][i]}
            </button>
          ))}
        </div>
        <Choice
          label="Curves to copy"
          value={r.each ? 'all' : 'selected'}
          opts={{ all: 'All drawing curves', selected: 'Selection · ' + ui.picked.length }}
          onChange={(v) => change({ each: v === 'all' })}
        />
        {r.mode === 'grid' && (
          <>
            <div className="loft-fields">
              {field('cols', 'Columns')}
              {field('dx', 'X spacing')}
            </div>
            <div className="loft-fields">
              {field('rows', 'Rows')}
              {field('dy', 'Y spacing')}
            </div>
          </>
        )}
        {r.mode === 'polar' && (
          <>
            <div className="loft-fields">
              {field('count', 'Instances')}
              {field('degrees', 'Total angle')}
            </div>
            <div className="loft-fields">
              {field('x', 'Center X')}
              {field('y', 'Center Y')}
            </div>
            <p>Tap the grid to set the center. Partial turns include both endpoints.</p>
          </>
        )}
        {r.mode === 'mirror' && (
          <>
            <Choice
              label="Mirror axis"
              value={r.axis}
              opts={{
                vertical: 'Vertical at X',
                horizontal: 'Horizontal at Y',
                ...Object.fromEntries(
                  lines.map((c, i) => [c.id!, (ui.item.guides.includes(c.id!) ? 'Guide ' : 'Line ') + (i + 1)]),
                ),
              }}
              onChange={(axis) => change({ axis })}
            />
            {r.axis === 'vertical'
              ? field('x', 'Axis X')
              : r.axis === 'horizontal'
                ? field('y', 'Axis Y')
                : null}
            <p>Tap a line to use it as the mirror axis.</p>
          </>
        )}
        <p>Counts include the original. Copies are independent and skip guides. Touching endpoints join.</p>
        {preview.error && (
          <p role="alert" className="hole-error">
            {preview.error}
          </p>
        )}
      </div>
      <div className="loft-apply">
        <button className="soft" onClick={() => ui.cancelRepeat()}>
          Cancel
        </button>
        <button className="primary" disabled={!!preview.error} onClick={() => ui.commitRepeat()}>
          <Check size={16} /> Add copies
        </button>
      </div>
    </section>
  )
}
