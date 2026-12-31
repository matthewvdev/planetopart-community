import { Check, Layers2, Maximize, Undo2, X } from 'lucide-react'
import { Choice, NumberBox } from './Fields.tsx'
import { ed } from './store.ts'
import { planeName, type Plane } from './planes.ts'
import { assessPlane, primaryPlane, type PlaneDraft, type PlaneMode, type PlaneRef } from './construction.ts'

export function PlanePanel({ draft: d }: { draft: PlaneDraft }) {
  const set = (patch: Partial<PlaneDraft>) => {
    if (ed.construction !== d) return
    Object.assign(d, patch)
    ed.notify()
  }
  const result = assessPlane(d)
  const ready = 'guide' in result && !!d.name.trim()
  const modes: Record<PlaneMode, string> = {
    offset: 'Offset',
    tilt: 'Angle',
    midway: 'Midplane',
    points: '3 points',
  }
  const reference = (slot: 'first' | 'second') => {
    const base = d[slot]
    const choices = {
      ...(!base ? { '': 'Pick a face' } : {}),
      ...(base?.from === 'face' ? { face: 'Picked face' } : {}),
      xy: 'XY · Top',
      xz: 'XZ · Front',
      yz: 'YZ · Right',
      ...Object.fromEntries((ed.doc.planes || []).map((p) => ['guide.' + p.id, p.name])),
    }
    return (
      <div className="plane-ref">
        <button
          className={'soft ' + (slot === d.slot && d.axis !== 'edge' ? 'active' : '')}
          aria-pressed={d.slot === slot && d.axis !== 'edge'}
          onClick={() => set({ slot, axis: d.axis === 'edge' ? 'x' : d.axis })}
        >
          {d.mode === 'midway' ? (slot === 'first' ? 'First' : 'Second') : 'Start'} face
        </button>
        <Choice
          label={slot === 'first' ? 'Starting plane' : 'Second plane'}
          value={base?.from || ''}
          opts={choices}
          onChange={(v) => {
            if (!v || v === 'face') return
            const guide = ed.doc.planes?.find((p) => 'guide.' + p.id === v)
            const ref: PlaneRef = guide ? { ...guide, from: v } : primaryPlane(v as Plane)
            set({
              [slot]: ref,
              slot: slot === 'first' && d.mode === 'midway' ? 'second' : slot,
              edge: undefined,
            })
          }}
        />
      </div>
    )
  }
  const message =
    'message' in result
      ? result.message
      : d.mode === 'points'
        ? 'Tap a new point to start over.'
        : d.mode === 'tilt' && d.axis === 'edge'
          ? 'Pick another straight edge to change the hinge.'
          : d.mode === 'midway'
            ? 'Tap a parallel face to change the active reference.'
            : d.mode === 'tilt'
              ? 'Drag the blue dot up or down to tilt. Tap a face to change the starting plane.'
              : 'Drag the blue dot to move the plane. Tap a face to start from it.'
  return (
    <section className="loft-panel cut-panel plane-panel" aria-label="Construction plane">
      <div className="section-h">
        <Layers2 />
        Construction plane
        <div className="spacer" />
        <button className="icon" title="Fit preview" onClick={() => ed.stage?.fit()}>
          <Maximize />
        </button>
        <button className="icon" title="Cancel plane" onClick={() => ed.use('select')}>
          <X />
        </button>
      </div>
      <div className="loft-scroll">
        <div className="tabs">
          {(Object.keys(modes) as PlaneMode[]).map((mode) => (
            <button
              key={mode}
              aria-pressed={mode === d.mode}
              className={mode === d.mode ? 'on' : ''}
              onClick={() =>
                set({
                  mode,
                  axis: 'x',
                  slot: mode === 'midway' && d.first.from === 'face' ? 'second' : 'first',
                })
              }
            >
              {modes[mode]}
            </button>
          ))}
        </div>
        {d.mode !== 'points' && reference('first')}
        {d.mode === 'midway' && reference('second')}
        {d.mode === 'offset' && (
          <div className="row">
            <span>Distance</span>
            <NumberBox label="Plane offset" value={d.dz} onChange={(dz) => set({ dz })} />
          </div>
        )}
        {d.mode === 'tilt' && (
          <>
            <div className="plane-ref">
              <Choice
                label="Rotation axis"
                value={d.axis}
                opts={{ x: 'Across · X', y: 'Up · Y', edge: 'Pick edge' }}
                onChange={(axis) => set({ axis })}
              />
              <NumberBox
                label="Plane angle"
                unit="°"
                value={d.angle}
                min={-360}
                max={360}
                onChange={(angle) => set({ angle })}
              />
            </div>
            <input
              type="range"
              className="section-slider"
              aria-label="Tilt preview"
              min="-180"
              max="180"
              step="1"
              value={d.angle}
              onChange={(e) => set({ angle: Number(e.target.value) })}
            />
          </>
        )}
        {d.mode === 'points' && (
          <div className="row">
            <strong>{d.points.length} / 3 points</strong>
            <button
              className="soft"
              disabled={!d.points.length}
              onClick={() => set({ points: d.points.slice(0, -1) })}
            >
              <Undo2 size={16} />
              Last point
            </button>
          </div>
        )}
        <p className="plane-instruction" role="status">
          {message}
        </p>
        <div className="plane-ref">
          <input
            type="text"
            aria-label="Plane name"
            maxLength={48}
            value={d.name}
            onChange={(e) => set({ name: e.target.value })}
          />
          <button className="soft" aria-pressed={d.reverse} onClick={() => set({ reverse: !d.reverse })}>
            Flip normal
          </button>
        </div>
        {'guide' in result && (
          <p className="plane-summary">
            {planeName(result.guide.plane)} · {Number(result.guide.level.toFixed(3))} mm from origin
          </p>
        )}
        <p className="plane-help">
          The saved plane stays in place when bodies move. Choose it in Items to start another sketch.
        </p>
      </div>
      <div className="plane-actions">
        <button className="soft" disabled={!ready} onClick={() => ed.savePlane(false)}>
          Save plane
        </button>
        <button className="primary" disabled={!ready} onClick={() => ed.savePlane(true)}>
          <Check size={17} />
          Save &amp; sketch
        </button>
      </div>
    </section>
  )
}
