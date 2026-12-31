import { closedAreas } from './sketchAreas.ts'
import { isMain, planeName } from './planes.ts'
import { SketchPatternPanel } from './SketchPatternPanel'
import { ProjectionPanel } from './ProjectionPanel'
import { faceName, faceOf, reference } from './faces.ts'
import { PathSelection } from './PathSelection'
import { useState, useMemo } from 'react'
import {
  Undo2,
  Redo2,
  Maximize,
  Minus,
  Circle,
  VectorSquare,
  Scissors,
  Check,
  MousePointer2,
  Spline,
  MoveRight,
  Radius,
  Blend,
  Route,
  CornerDownLeft,
  Magnet,
  Type,
} from 'lucide-react'
import { ed } from './store'
import { NumberBox, Choice } from './Fields'
import { lengthOf, line, polar, type Pt } from './sketchTools'
import { round, type Plane } from './model'
import type { PathUI } from './pathUI'
import { solidCurves } from './paths'
import { names } from './pathTypes'
import { looseEnds } from './regions'

const Glyph = (d: string) =>
  function Glyph({ size = 19 }: { size?: number }) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={d} />
      </svg>
    )
  }
const tools = [
  ['select', 'Select', MousePointer2],
  ['line', 'Line', Minus],
  ['arc', '3-point arc', Spline],
  ['tangent', 'Tangent', Radius],
  [
    'spline',
    'Spline',
    Glyph('M4 16C7 4 10 4 12 12s5 8 8-4 M2.5 17.5h3v3h-3z M10.5 10.5h3v3h-3z M18.5 3.5h3v3h-3z'),
  ],
  ['circle', 'Circle', Circle],
  ['ellipse', 'Ellipse', Glyph('M2 12a10 6 0 1 0 20 0 10 6 0 1 0-20 0 M12 12h.01')],
  ['rect', 'Rectangle', VectorSquare],
  ['text', 'Text', Type],
  ['trim', 'Trim', Scissors],
  ['extend', 'Extend', MoveRight],
] as const

function Precise({ ui }: { ui: PathUI }) {
  const [x, X] = useState(0),
    [y, Y] = useState(0),
    [angle, A] = useState(0),
    [length, L] = useState(25)
  const [polarMode, setPolar] = useState(false)
  const start = ui.from
  const isPolar = start && polarMode
  const add = () => {
    const p: Pt = isPolar ? polar(start, length, angle) : [x, y]
    ui.hit(p, 0.0001)
    X(round(p[0]))
    Y(round(p[1]))
  }
  return (
    <details className="precision">
      <summary>Enter a point</summary>
      {start && (
        <div className="tabs">
          <button className={!polarMode ? 'on' : ''} onClick={() => setPolar(false)}>
            Coordinates
          </button>
          <button className={polarMode ? 'on' : ''} onClick={() => setPolar(true)}>
            Length &amp; angle
          </button>
        </div>
      )}
      <div className="loft-fields">
        {isPolar ? (
          <>
            <div className="loft-field">
              <span>Length</span>
              <NumberBox label="New segment length" min={0.001} value={length} onChange={L} />
            </div>
            <div className="loft-field">
              <span>Angle</span>
              <NumberBox label="New segment angle" min={-360} max={360} unit="°" value={angle} onChange={A} />
            </div>
          </>
        ) : (
          <>
            <div className="loft-field">
              <span>X</span>
              <NumberBox label="Point X" value={x} onChange={X} />
            </div>
            <div className="loft-field">
              <span>Y</span>
              <NumberBox label="Point Y" value={y} onChange={Y} />
            </div>
          </>
        )}
      </div>
      <button className="soft" onClick={add}>
        {start ? 'Add point' : 'Start here'}
      </button>
    </details>
  )
}

export function PathPanel({ ui }: { ui: PathUI }) {
  const s = ui.item
  const support = ed.fs.filter((f) => ed.canSupport(f))
  const projections = ed.fs.filter(
    (f) =>
      !f.hidden &&
      !f.mesh &&
      !f.pattern &&
      !f.revolve &&
      (f.plane || 'xy') === s.plane &&
      !ed.fs.find((a) => a.id === f.body)?.hidden,
  )
  // Intersection finding only needs to run when the sketch changes.
  const curves = useMemo(() => solidCurves(s), [s.curves, s.guides])
  const tips = useMemo(() => looseEnds(curves), [curves])
  const areaCount = closedAreas(s).length
  const ready = areaCount > 0 && !ui.chain.length && !ui.guide && !ui.active && !ui.multi
  const linked = ed.fs.some((f) => f.pathLink?.path === s.id)
  if (ui.repeat) return <SketchPatternPanel ui={ui} />
  const switchPlane = (k: string) => {
    if (k === 'face') return
    const f = support.find((f) => f.id === k)
    const face = f && faceOf(ed.fs, { of: f.id, key: 'top' })
    ui.reset()
    ui.save({
      on: face && reference(face),
      plane: f ? f.plane || 'xy' : (k as Plane),
      support: f?.id,
      level: f ? round(f.z + f.h) : 0,
    })
    ed.stage?.workView()
  }
  return (
    <section className="loft-panel path-panel" aria-label="Path sketch">
      <div className="section-h">
        <span className="path-title">{s.name}</span>
        <span className="spacer" />
        <button
          className="icon"
          title="Undo path edit"
          disabled={!ed.pathEdits && !ui.chain.length}
          onClick={() => ed.pathUndo()}
        >
          <Undo2 />
        </button>
        <button
          className="icon"
          title="Redo path edit"
          disabled={!ed.pathRedos}
          onClick={() => ed.pathUndo(true)}
        >
          <Redo2 />
        </button>
        <button className="icon" title="Fit sketch" onClick={() => ed.stage?.fit()}>
          <Maximize />
        </button>
      </div>
      <div className="loft-scroll">
        <div className="path-tools">
          {tools.map(([mode, label, I]) => (
            <button
              key={mode}
              data-help-tool={label}
              className={ui.mode === mode ? 'chosen' : ''}
              aria-pressed={ui.mode === mode}
              onClick={() => ui.choose(mode)}
            >
              <I size={19} />
              {label}
            </button>
          ))}
        </div>
        {!areaCount && tips.length === 2 && curves.length > 1 && !ui.from && !ui.guide && !ui.multi && (
          <div className="path-ready path-open">
            <span>2 open ends</span>
            <button
              title="Join the two open ends with a straight line"
              onClick={() => {
                if (ui.extendWith([line(tips[0].p, tips[1].p)], false)) ui.choose('select')
              }}
            >
              Close loop
            </button>
          </div>
        )}
        {ready && !linked && (
          <div className="path-ready">
            <span>{areaCount === 1 ? 'Closed profile' : areaCount + ' closed areas'}</span>
            <button onClick={() => (areaCount === 1 ? ed.pullSketch(s) : ed.usePathRegions(s))}>
              {areaCount === 1 ? 'Pull profile' : 'Select areas'}
            </button>
          </div>
        )}
        <p className="path-hint">
          {ready && ui.mode === 'select' && !linked
            ? 'Tap a shaded area to pull it, or an edge to edit it.'
            : ui.hint}
        </p>
        {ui.drawing && (
          <div className="path-options">
            <button
              className={ui.guide ? 'chosen' : ''}
              aria-pressed={ui.guide}
              title="Construction"
              onClick={() => ui.construction()}
            >
              {ui.guide && <Check size={13} />}Construction
            </button>
            {ui.chain.length >= 3 && (ui.mode === 'line' || ui.mode === 'spline') && (
              <button onClick={() => ui.hit(ui.chain[0], 0.001)}>Close</button>
            )}
            {ui.from && (
              <button className="soft" title="End chain" onClick={() => ui.stop()}>
                <CornerDownLeft size={14} /> End
              </button>
            )}
            {!ui.from && (
              <button
                className={ed.objects ? 'chosen' : ''}
                aria-pressed={ed.objects}
                onClick={() => {
                  ed.objects = !ed.objects
                  ed.notify()
                }}
              >
                <Magnet size={15} />
                Snap
              </button>
            )}
          </div>
        )}
        {ui.mode === 'select' && (
          <PathSelection
            ui={ui}
            extrude={(text) => {
              ui.finish()
              ed.usePathRegions(ui.item, text)
            }}
          />
        )}
        {ui.drawing && <Precise ui={ui} />}
        <div className="loft-fields path-planes">
          <div className="loft-field">
            <span>Sketch plane</span>
            <Choice
              label="Path plane"
              value={
                ed.face && ed.customFace
                  ? 'face'
                  : s.support && support.some((f) => f.id === s.support)
                    ? s.support
                    : s.plane
              }
              opts={{
                ...(ed.face && ed.customFace ? { face: faceName(ed.fs, ed.face) } : {}),
                ...(isMain(s.plane) ? {} : { [s.plane]: planeName(s.plane) }),
                xy: 'XY · Top',
                xz: 'XZ · Front',
                yz: 'YZ · Right',
                ...Object.fromEntries(support.map((f) => [f.id, 'On ' + f.name])),
              }}
              onChange={switchPlane}
            />
          </div>
          <div className="loft-field">
            <span>Plane offset</span>
            <NumberBox
              label="Path plane offset"
              value={s.level}
              onChange={(level) => {
                ui.save({ level, support: undefined, on: undefined })
                ed.stage?.workView()
              }}
            />
          </div>
        </div>
        <div className="path-grid">
          <Choice
            label="Path grid"
            opts={{
              off: 'Grid snap off',
              '0.1': '0.1 mm',
              '0.5': '0.5 mm',
              '1': '1 mm',
              '2': '2 mm',
              '5': '5 mm',
              '10': '10 mm',
            }}
            value={ed.snapping ? String(ed.step) : 'off'}
            onChange={(n) => {
              ed.snapping = n !== 'off'
              if (ed.snapping) ed.step = +n
              ed.notify()
            }}
          />
          {projections.length > 0 && (
            <Choice
              label="Project outline"
              value=""
              opts={{ '': 'Copy outline', ...Object.fromEntries(projections.map((f) => [f.id, f.name])) }}
              onChange={(id) => {
                const f = projections.find((f) => f.id === id)
                if (f) ui.project(f)
              }}
            />
          )}
        </div>
        <ProjectionPanel ui={ui} />
        <div className="path-flags">
          <label>
            <input
              type="checkbox"
              checked={ui.rules}
              onChange={() => {
                ui.rules = !ui.rules
                ui.events.refresh()
              }}
            />{' '}
            Auto constraints
          </label>
          <label>
            <input
              type="checkbox"
              checked={ui.showDimensions}
              onChange={() => {
                ui.showDimensions = !ui.showDimensions
                ui.events.refresh()
              }}
            />{' '}
            Dimensions
          </label>
        </div>
        <p>
          {names(s.curves).size} curves · {tips.length} open ends ·{' '}
          {round(curves.reduce((a, c) => a + lengthOf(c), 0))} mm
        </p>
        <p>
          {!areaCount && tips.length > 0
            ? 'An outline needs a closed loop to fill. Join the open ends or choose Close while drawing.'
            : 'Choose Areas for several regions. Sweep follows one route. Construction lines stay out of the solid.'}
        </p>
      </div>
      <div className="loft-apply path-apply">
        <button
          disabled={!curves.length && ui.chain.length < 3}
          className="soft"
          onClick={() => {
            ui.finish()
            ed.usePathRegions(ui.item)
          }}
        >
          <Blend size={15} /> Areas
        </button>
        <button
          disabled={!curves.length && ui.chain.length < 2}
          className="soft"
          onClick={() => {
            ui.finish()
            ed.useSweep(ui.item)
          }}
        >
          <Route size={15} /> Sweep
        </button>
        <button className="primary" onClick={() => ed.use('select')}>
          <Check size={15} />
          Done
        </button>
      </div>
    </section>
  )
}
