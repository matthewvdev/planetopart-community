import { gripStep, gripProgress, rememberGrip } from '../workshops'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Brush,
  Check,
  Maximize,
  Hand,
  Minus,
  Plus,
  Undo2,
  Redo2,
  Waves,
  Grid3X3,
  Minimize2,
  AlignVerticalSpaceAround,
  X,
  ChevronDown,
  Orbit,
  GraduationCap,
  Boxes,
} from 'lucide-react'
import type { SoftShape } from '../agent/recipe'
import { boundingBox, type Vec3 } from '../measurements'
import { expand, round, uid, type Feature } from '../model'
import { projectBlob } from '../projectIO'
import { buildSolids } from '../kernel'
import { ed } from '../store'
import { StrokeHistory, type Brush as BrushState, type Mode, type MaskAction, type Symmetry } from './brush'
import { presets, referenceParts, sculptResult, startBody, startForm, type SculptDraft } from './draft'
import { openingMask, openingTools } from './openings'
import { scaleLayers, layerStrength } from './layers'
import { SculptCheck } from './SculptCheck'
import { SculptLayers } from './SculptLayers'
import { sculptView } from './view'
import { maxTriangles, subdivide } from './surface'
import './sculpt.css'

const brushes = [
  ['raise', 'Raise', Plus, 'Brush outwards to build up material.'],
  ['carve', 'Carve', Minus, 'Push the surface inwards to hollow a shallow groove.'],
  ['smooth', 'Smooth', Waves, 'Soften a ridge with short strokes. Hold Shift for quick smoothing.'],
  ['grab', 'Grab', Hand, 'Drag a patch sideways. Use a large brush to pull a broad silhouette.'],
  ['flatten', 'Flatten', AlignVerticalSpaceAround, 'Level a patch against the surface under the brush.'],
  ['pinch', 'Pinch', Minimize2, 'Draw nearby vertices together to sharpen a crease.'],
] as const
const swatches = ['#cc764f', '#d9c6aa', '#e6b341', '#809b7c', '#347f91', '#4771d4', '#8c79c3', '#424b62']
const axes: Symmetry[] = ['off', 'x', 'y', 'z']
const initialRadius = (d: SculptDraft) => round(Math.max(...boundingBox(d.surface.positions).size) * 0.2)
const explain = (e: unknown) => (e instanceof Error ? e.message : 'Choose a different form and try again.')
const practice = [
  { mode: 'raise', line: 'Turn on X mirror, choose Raise and brush one side. Look for two matching ridges.' },
  { mode: 'smooth', line: 'Choose Smooth. Brush across a ridge to soften it.' },
  { mode: 'grab', line: 'Choose Grab and drag a ridge sideways. Rotate to inspect the new profile.' },
]
const measurements = (d: SculptDraft) => boundingBox(d.surface.positions).size.map((n) => String(round(n)))

function prepare() {
  try {
    return { draft: ed.sculptTarget ? startBody(ed.doc, ed.sculptTarget) : startForm(), error: '' }
  } catch (e) {
    return { draft: startForm(), error: explain(e) + ' A new pebble is ready instead.' }
  }
}

export default function SculptPanel({ save }: { save: (blob: Blob, name: string) => Promise<void> }) {
  const [initial] = useState(prepare)
  const [draft, replace] = useState(initial.draft)
  const history = useMemo(() => new StrokeHistory(draft.surface), [draft])
  const [name, rename] = useState(draft.name)
  const [color, tint] = useState(draft.color)
  const [mode, choose] = useState<Mode>('raise')
  const [mask, protect] = useState<MaskAction>()
  const [mirror, reflect] = useState<Symmetry>('off')
  const [radius, resize] = useState(initialRadius(draft))
  const [strength, adjust] = useState(55)
  const [wire, grid] = useState(false)
  const [orbit, turn] = useState(false)
  const [others, showOthers] = useState(true)
  const nearby = useMemo(() => {
    if (!draft.source) return
    try {
      return referenceParts(ed.doc, draft.source, ed.excluded)
    } catch {
      return
    }
  }, [draft.source])
  const session = ed.handoff?.workshop
  const workshop = session?.id === 'pebble' && draft.source?.id === 'shell' ? session : undefined
  const grip = useRef(workshop ? gripProgress(workshop, draft.source?.mesh) : 0)
  const gripHistory = useMemo(() => ({ past: [] as number[], future: [] as number[] }), [history])
  const [error, fail] = useState(initial.error)
  const [unavailable, block] = useState(false)
  const [discard, confirm] = useState<{ label: string; action: () => void }>()
  const [sequence, refresh] = useState(0)
  const [sizes, write] = useState(() => measurements(draft))
  const [exercise, train] = useState(-1)
  const [detailChanged, mark] = useState(false)
  const [busy, wait] = useState(false)
  const [review, inspect] = useState<Feature>()
  const button = useRef<HTMLButtonElement>(null)
  const back = () => {
    inspect(undefined)
    requestAnimationFrame(() => button.current?.focus({ preventScroll: true }))
  }
  const check = () => {
    if (history.active) return
    try {
      fail('')
      inspect(sculptResult(draft, name, color))
    } catch (e) {
      fail(explain(e))
    }
  }
  const canvas = useRef<HTMLCanvasElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const view = useRef<ReturnType<typeof sculptView> | undefined>(undefined)
  const doc = useRef(ed.doc)
  const fromHome = ed.homeOpen
  const openings = useMemo(() => openingTools(doc.current, draft), [draft])
  const [opening, atOpening] = useState('')
  const [padding, margin] = useState(() =>
    Math.max(0.1, round(Math.max(...boundingBox(draft.surface.positions).size) * 0.02)),
  )
  const size = useMemo(() => boundingBox(draft.surface.positions).size, [draft, sequence])
  const span = Math.max(...size)
  const minMargin = Math.max(0.01, round(span * 0.001))
  const maxMargin = Math.max(0.1, round(span * 0.12))
  const marginSize = Math.max(minMargin, Math.min(maxMargin, padding))
  const pending = size.some((n, i) => String(round(n)) !== sizes[i])
  const dirty = history.canUndo || detailChanged || pending || color !== draft.color || name !== draft.name
  const brush: BrushState = { mode, mirror, radius, strength: strength / 100, mask }
  const masked = useMemo(() => history.brush.mask.some((n) => n > 0), [history, sequence])
  const blockedLayer = !mask && !layerStrength(draft.surface)
  const settings = { brush, wire, orbit: orbit || blockedLayer, color, others }
  const milestones = useRef<{ past: number[]; future: number[] }>({ past: [], future: [] })
  const exerciseStep = useRef(exercise)
  exerciseStep.current = exercise
  const moveOn = (value: number) => {
    exerciseStep.current = value
    train(value)
  }
  const practiceAt = (value: number) => {
    milestones.current = { past: [], future: [] }
    moveOn(value)
  }
  const record = (stroke?: BrushState) => {
    if (workshop) {
      gripHistory.past.push(grip.current)
      if (gripHistory.past.length > history.limit) gripHistory.past.shift()
      gripHistory.future = []
      grip.current = gripStep(grip.current, stroke)
    }
    const n = exerciseStep.current
    if (n < 0) return
    milestones.current.past.push(n)
    if (milestones.current.past.length > history.limit) milestones.current.past.shift()
    milestones.current.future = []
    if (stroke && !stroke.mask && practice[n]?.mode === stroke.mode && (n !== 0 || stroke.mirror === 'x'))
      moveOn(n + 1)
  }
  const title = fromHome
    ? 'Create design'
    : draft.kind === 'edit'
      ? 'Apply sculpt'
      : draft.kind === 'copy'
        ? 'Add sculpted copy'
        : 'Add body'
  const notify = (keepSize = false) => {
    fail('')
    if (!keepSize || !pending) write(measurements(draft))
    refresh((v) => v + 1)
  }
  const undo = (redo = false) => {
    if (history.undo(redo)) {
      view.current?.refresh()
      notify()
      if (workshop) {
        const { past, future } = gripHistory
        const next = (redo ? future : past).pop() ?? 0
        ;(redo ? past : future).push(grip.current)
        grip.current = next
      }
      if (exercise >= 0) {
        const { past, future } = milestones.current
        const next = (redo ? future : past).pop() ?? 0
        ;(redo ? past : future).push(exercise)
        moveOn(next)
      }
    }
  }
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  useLayoutEffect(() => {
    try {
      const scene = sculptView(
        canvas.current!,
        history,
        settings,
        (stroke) => {
          record(stroke)
          notify()
        },
        nearby,
      )
      view.current = scene
      return () => {
        view.current = undefined
        scene.dispose()
      }
    } catch {
      block(true)
      fail('Sculpt needs WebGL 2. Close other 3D views or restart the browser and try again.')
    }
  }, [history])
  useLayoutEffect(() => {
    view.current?.set(settings)
  }, [mode, mirror, wire, orbit, radius, strength, color, history, mask, others, blockedLayer])
  const leave = () => ed.closePanel()
  function guard(label: string, action: () => void) {
    if (!dirty) {
      action()
      return
    }
    confirm({ label, action })
  }
  const close = () => {
    if (discard) confirm(undefined)
    else guard('Discard changes', leave)
  }
  useEffect(() => {
    if (!discard) return
    dialog.current?.querySelector<HTMLButtonElement>('.sculpt-guard button')?.focus()
  }, [discard])
  const preset = (shape: SoftShape) => {
    guard('Start over', () => {
      const next = startForm(shape)
      replace(next)
      rename(next.name)
      tint(next.color)
      write(measurements(next))
      resize(initialRadius(next))
      fail('')
      mark(false)
      turn(false)
      protect(undefined)
      practiceAt(-1)
    })
  }
  function detail() {
    try {
      const next = { ...draft, surface: subdivide(draft.surface) }
      const split = () => {
        replace(next)
        practiceAt(exercise)
        mark(true)
        write(measurements(next))
        fail('')
      }
      if (history.canUndo || history.canRedo) confirm({ label: 'Refine surface', action: split })
      else split()
    } catch (e) {
      fail(explain(e))
    }
  }
  const scale = () => {
    const desired = sizes.map(Number)
    if (desired.some((n) => !Number.isFinite(n) || n < 0.1 || n > 10000))
      return fail('Use dimensions from 0.1 to 10,000 mm.')
    const bounds = boundingBox(history.surface.positions)
    history.begin()
    const p = history.surface.positions
    for (let i = 0; i < p.length; i++) {
      const j = i % 3
      p[i] = ((p[i] - bounds.center[j]) * desired[j]) / size[j] + bounds.center[j]
    }
    scaleLayers(draft.surface, desired.map((n, i) => n / size[i]) as Vec3)
    history.brush.refresh()
    if (history.commit()) record()
    resize(round((radius * Math.max(...desired)) / span))
    view.current?.refresh()
    view.current?.fit()
    notify()
  }
  const currentSurface = () => {
    const origin: Vec3 = [...draft.origin]
    if (draft.kind === 'add') origin[2] = -boundingBox(draft.surface.positions).min[2]
    return sculptResult(draft, name, color, origin)
  }
  const sendLayers = async () => {
    if (history.active || busy) return
    wait(true)
    fail('')
    try {
      const { exportLayeredSculpt } = await import('../exchange/glbExport')
      if (ed.panel !== 'sculpt') return
      const feature = currentSurface()
      const blob = exportLayeredSculpt(feature)
      const filename = feature.name.replace(/[^\p{L}\p{N}_ .-]/gu, '_') + ' - sculpt.glb'
      await save(blob, filename)
    } catch (e) {
      fail(explain(e))
    } finally {
      wait(false)
    }
  }
  const commit = async () => {
    wait(true)
    await new Promise((resolve) => requestAnimationFrame(resolve))
    try {
      if (ed.doc !== doc.current) throw Error('The active project changed. Reopen Sculpt before applying.')
      const f = currentSurface()
      if (fromHome) {
        const project = { id: uid(), modified: Date.now(), name: f.name, features: [f], selected: f.id }
        projectBlob(project)
        ed.open(project)
      } else {
        if (draft.kind !== 'edit' && ed.fs.length >= 500)
          throw Error('This design already has 500 items. Start a new project to add a form.')
        const features = draft.kind === 'edit' ? ed.fs.map((old) => (old.id === f.id ? f : old)) : [...ed.fs, f]
        const meshes = buildSolids(expand(features), ed.doc.combines)
        if (!meshes.some((m) => m.id === f.id))
          throw Error('The form has no visible result. Check the existing cuts or combine operations.')
        projectBlob({ ...ed.doc, features })
        ed.show(null)
        ed.use('select')
        ed.demo = undefined
        if (!ed.handoff?.workshop) ed.handoff = undefined
        if (workshop) rememberGrip(workshop, f.mesh, grip.current)
        ed.update({ features, selected: f.id })
      }
      ed.stage?.fit()
      ed.toast(
        draft.kind === 'copy'
          ? 'Sculpted copy added to the right. The original is unchanged.'
          : 'Choose Edit sculpt in Properties to keep shaping this body.',
      )
    } catch (e) {
      fail(explain(e))
      wait(false)
    }
  }
  const protectOpenings = () => {
    try {
      const weights = openingMask(doc.current, draft, opening, marginSize)
      if (history.addMask(weights)) {
        record()
        view.current?.refresh()
        notify(true)
      }
      protect(undefined)
      turn(false)
    } catch (e) {
      fail(explain(e))
    }
  }
  function setMask(action: 'clear' | 'invert' | 'base') {
    if (history.protect(action)) {
      record()
      view.current?.refresh()
      notify(true)
    }
    protect(undefined)
    turn(false)
  }
  const pick = (b: Mode) => {
    choose(b)
    turn(false)
    protect(undefined)
  }
  const maskMode = (action: MaskAction) => {
    turn(false)
    protect(mask === action ? undefined : action)
  }
  const changeRadius = (n: number) => resize(round(Math.min(span * 0.75, Math.max(0.01, span * 0.03, n))))
  return (
    <dialog
      className="sculpt-dialog"
      ref={dialog}
      aria-label="Sculpt"
      onCancel={(e) => {
        e.preventDefault()
        if (review) back()
        else if (!busy) close()
      }}
      onKeyDown={(e) => {
        if (
          review ||
          discard ||
          busy ||
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLSelectElement
        )
          return
        const k = e.key.toLowerCase()
        if (k === 'z' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault()
          undo(e.shiftKey)
        } else if (k === 'y' && e.ctrlKey) {
          e.preventDefault()
          undo(true)
        } else if (k === 'm' && !e.ctrlKey && !e.metaKey) {
          e.preventDefault()
          maskMode('paint')
        } else if (k === '[' || k === ']') {
          e.preventDefault()
          changeRadius(radius * (k === '[' ? 0.85 : 1.18))
        } else if (/^[1-6]$/.test(k) && !e.ctrlKey && !e.metaKey) {
          e.preventDefault()
          pick(brushes[Number(k) - 1][0])
        }
      }}
    >
      <div className="sculpt-body" inert={!!discard || busy || !!review}>
        <div className="sculpt-head">
          <Brush size={20} />
          <h2>Sculpt</h2>
          <span>
            {draft.kind === 'copy'
              ? 'Working on a copy'
              : draft.kind === 'edit'
                ? 'Editing the base mesh'
                : 'New mesh body'}
          </span>
          <div className="spacer" />
          <button
            aria-label="Undo stroke"
            title="Undo stroke"
            disabled={!history.canUndo}
            onClick={() => undo()}
          >
            <Undo2 size={18} />
          </button>
          <button
            aria-label="Redo stroke"
            title="Redo stroke"
            disabled={!history.canRedo}
            onClick={() => undo(true)}
          >
            <Redo2 size={18} />
          </button>
          <button aria-label="Close Sculpt" title="Close Sculpt" onClick={close}>
            <X size={19} />
          </button>
        </div>
        {exercise < 0 && workshop && (
          <div className="sculpt-practice" role="status" data-grip={grip.current}>
            <b>{grip.current === 2 ? 'Grip ready' : 'Stroke ' + (grip.current + 1) + ' of 2'}</b>
            <span>
              {grip.current === 0
                ? 'Turn on X mirror. Use Raise to brush a ridge along one side.'
                : grip.current === 1
                  ? 'Keep X mirror on. Use Smooth along the ridge.'
                  : 'Check the grille and knob, then choose Apply sculpt.'}
            </span>
          </div>
        )}
        {exercise >= 0 && (
          <div className="sculpt-practice" role="status">
            <b>{exercise === practice.length ? 'Practice complete' : 'Stroke ' + (exercise + 1) + ' of 3'}</b>
            <span>
              {practice[exercise]?.line ||
                'You shaped, smoothed and pulled the surface. Keep the body or undo the practice strokes.'}
            </span>
            <button aria-label="Close sculpt practice" onClick={() => practiceAt(-1)}>
              <X size={16} />
            </button>
          </div>
        )}
        <div className="sculpt-work">
          <div className="sculpt-scene">
            <canvas
              tabIndex={0}
              ref={canvas}
              aria-label="Sculpting surface. Drag the form to shape it. Drag empty space to orbit. Pinch to zoom."
            />
            <div className="sculpt-camera">
              <button
                aria-label="Orbit mode"
                aria-pressed={orbit}
                title="Orbit without sculpting"
                onClick={() => turn(!orbit)}
              >
                <Orbit size={17} />
                <span>Orbit</span>
              </button>
              <button
                title="Show wireframe"
                aria-label="Show wireframe"
                aria-pressed={wire}
                onClick={() => grid(!wire)}
              >
                <Grid3X3 size={16} />
              </button>
              {!!nearby?.parts.length && (
                <button
                  title="Show other bodies as references"
                  aria-label="Show other bodies"
                  aria-pressed={others}
                  onClick={() => showOthers(!others)}
                >
                  <Boxes size={17} />
                </button>
              )}
              <button aria-label="Fit sculpt" title="Fit view" onClick={() => view.current?.fit()}>
                <Maximize size={16} />
              </button>
              <select
                value=""
                aria-label="Sculpt view"
                onChange={(e) => {
                  if (e.target.value) view.current?.fit(e.target.value as 'top' | 'right' | 'front')
                }}
              >
                <option value="" disabled>
                  View
                </option>
                <option value="front">Front</option>
                <option value="right">Right</option>
                <option value="top">Top</option>
              </select>
            </div>
            <div className="sculpt-zoom">
              <button aria-label="Zoom into sculpt" onClick={() => view.current?.adjustZoom(1.25)}>
                <Plus size={17} />
              </button>
              <button aria-label="Zoom out of sculpt" onClick={() => view.current?.adjustZoom(0.8)}>
                <Minus size={17} />
              </button>
            </div>
            <div className="sculpt-bottom">
              {blockedLayer ? (
                <em>Layer off · Orbit only</em>
              ) : mask ? (
                <em>{mask === 'paint' ? 'Painting mask' : 'Erasing mask'} · M</em>
              ) : masked ? (
                <em>Protected areas</em>
              ) : null}
              <b>{size.map((n) => Number(n.toFixed(2))).join(' × ')} mm</b>
              <span>{(draft.surface.triangles.length / 3).toLocaleString()} triangles</span>
            </div>
          </div>
          <div className="sculpt-tools">
            <div className="sculpt-name">
              <label>
                Body
                <input
                  aria-label="Sculpt body name"
                  maxLength={64}
                  value={name}
                  onChange={(e) => rename(e.target.value)}
                />
              </label>
              {draft.kind === 'add' ? (
                <select
                  aria-label="Starting form"
                  value={draft.shape}
                  onChange={(e) => preset(e.target.value as SoftShape)}
                >
                  {Object.entries(presets).map(([id, s]) => (
                    <option key={id} value={id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              ) : (
                <button className="sculpt-link" onClick={() => preset('pebble')}>
                  New form
                </button>
              )}
            </div>
            <div className="sculpt-brushes" aria-label="Brushes" role="group">
              {brushes.map(([id, label, Icon, help], i) => (
                <button
                  key={id}
                  title={help + ' (' + (i + 1) + ')'}
                  aria-pressed={!orbit && !mask && mode === id}
                  onClick={() => pick(id)}
                >
                  <Icon size={19} />
                  {label}
                </button>
              ))}
            </div>
            <p className="brush-tip" role="status">
              {blockedLayer
                ? 'The active layer is hidden or at 0%. Show it or add a layer to sculpt.'
                : orbit
                  ? 'Drag anywhere to turn the model. Pick a brush to sculpt.'
                  : mask
                    ? mask === 'paint'
                      ? 'Paint a violet mask. Choose any brush to work around it.'
                      : 'Brush off the mask to let the surface move again.'
                    : brushes.find((b) => b[0] === mode)![3]}
            </p>
            <label className="sculpt-slider">
              Radius
              <input
                type="range"
                aria-label="Brush radius"
                min={Math.max(0.01, span * 0.03)}
                max={span * 0.75}
                step="any"
                value={radius}
                onChange={(e) => changeRadius(+e.target.value)}
              />
              <output>{+radius.toFixed(1)} mm</output>
            </label>
            <label className="sculpt-slider">
              Strength
              <input
                type="range"
                aria-label="Brush strength"
                min="5"
                max="100"
                value={strength}
                onChange={(e) => adjust(+e.target.value)}
              />
              <output>{strength}%</output>
            </label>
            <div className="sculpt-axis" role="group" aria-label="Mirror strokes">
              Mirror
              {axes.map((a) => (
                <button
                  key={a}
                  aria-label={'Mirror ' + a.toUpperCase()}
                  aria-pressed={mirror === a}
                  onClick={() => reflect(a)}
                >
                  {a === 'off' ? 'Off' : a.toUpperCase()}
                </button>
              ))}
            </div>
            <div className="sculpt-paint" role="group" aria-label="Surface color">
              {swatches.map((c, i) => (
                <button
                  style={{ background: c }}
                  key={c}
                  aria-label={['Clay', 'Limestone', 'Saffron', 'Sage', 'Teal', 'Blue', 'Lilac', 'Graphite'][i]}
                  aria-pressed={color === c}
                  onClick={() => tint(c)}
                />
              ))}
              <input
                aria-label="Custom sculpt color"
                type="color"
                value={color}
                onChange={(e) => tint(e.target.value)}
              />
            </div>
            <SculptLayers
              exportSurface={sendLayers}
              disabled={unavailable || pending || busy || !name.trim()}
              history={history}
              change={(committed) => {
                if (committed) record()
                view.current?.refresh()
                notify(true)
              }}
              fail={fail}
            />
            <details className="sculpt-geometry sculpt-mask">
              <summary>
                Protect areas{masked ? ' · Mask active' : ''}
                <ChevronDown size={15} />
              </summary>
              <div>
                <button aria-pressed={mask === 'paint'} onClick={() => maskMode('paint')}>
                  Paint mask
                </button>
                <button aria-pressed={mask === 'erase'} onClick={() => maskMode('erase')}>
                  Erase mask
                </button>
              </div>
              <div>
                <button onClick={() => setMask('base')}>Protect base</button>
                <button disabled={!masked} onClick={() => setMask('invert')}>
                  Invert
                </button>
                <button disabled={!masked} onClick={() => setMask('clear')}>
                  Clear mask
                </button>
              </div>
              {!!openings.length && (
                <fieldset className="sculpt-openings">
                  <legend>Keep openings in shape</legend>
                  <select
                    aria-label="Opening to protect"
                    value={opening}
                    onChange={(e) => atOpening(e.target.value)}
                  >
                    <option value="">All supported cuts ({openings.length})</option>
                    {openings.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <label>
                    Margin
                    <input
                      type="range"
                      aria-label="Opening margin"
                      min={minMargin}
                      max={maxMargin}
                      step="0.001"
                      value={marginSize}
                      onChange={(e) => margin(Number(e.currentTarget.value))}
                    />
                    <output>{round(marginSize)} mm</output>
                  </label>
                  <button onClick={protectOpenings}>Protect openings</button>
                  <p>
                    Use the original round or rectangular cuts as guides. Check the violet mask, then erase or
                    undo to adjust it.
                  </p>
                </fieldset>
              )}
              <p>
                Violet areas resist brushes. Protect base locks the lowest 8% of the form. Choose a brush to
                sculpt, or press M to toggle painting. Masks last until you leave Sculpt. Resizing changes the
                whole body.
              </p>
            </details>
            <details className="sculpt-geometry">
              <summary>
                Size and detail <ChevronDown size={15} />
              </summary>
              <div>
                {['Width', 'Depth', 'Height'].map((key, i) => (
                  <label key={key}>
                    {key} (mm)
                    <input
                      type="number"
                      inputMode="decimal"
                      min=".1"
                      max="10000"
                      step="any"
                      aria-label={'Sculpt ' + key}
                      value={sizes[i]}
                      onChange={(e) => write(sizes.map((v, j) => (j === i ? e.target.value : v)))}
                    />
                  </label>
                ))}
              </div>
              {pending && (
                <div>
                  <button onClick={() => write(measurements(draft))}>Reset</button>
                  <button className="sculpt-link" onClick={scale}>
                    Resize body
                  </button>
                </div>
              )}
              {!pending && (
                <button
                  className="sculpt-link"
                  disabled={(draft.surface.triangles.length / 3) * 4 > maxTriangles}
                  onClick={detail}
                >
                  Refine surface ×4
                </button>
              )}
              <p>Refining adds vertices to every layer. It starts a new stroke history.</p>
            </details>
            {exercise < 0 && (
              <button
                className="sculpt-link practice-link"
                onClick={() => {
                  protect(undefined)
                  practiceAt(0)
                }}
              >
                <GraduationCap size={16} /> Try three strokes
              </button>
            )}
            {!!nearby?.parts.length && (
              <p>
                Show other bodies places translucent parts around the surface. The brush only changes the
                selected body.
              </p>
            )}
            <p>
              {draft.kind === 'copy'
                ? 'The sculpted copy will sit to the right. Your original CAD features stay editable.'
                : draft.kind === 'edit'
                  ? 'You’re editing the base surface. Existing cuts are applied again when you finish.'
                  : 'Drag empty space to rotate. Pinch or scroll to zoom. Use [ and ] for brush size.'}
            </p>
          </div>
        </div>
        {error && (
          <div className="sculpt-error" role="alert">
            {error}
          </div>
        )}
        <div className="sculpt-footer">
          <span>Save a project to keep sculpting. Use Layers to share shape keys.</span>
          {draft.kind === 'edit' && (
            <button
              ref={button}
              className="check-launch"
              disabled={unavailable || pending || busy || !name.trim()}
              onClick={check}
            >
              Check fit
            </button>
          )}
          <button onClick={close}>Cancel</button>
          <button
            className="sculpt-submit"
            disabled={unavailable || pending || !name.trim() || busy}
            onClick={commit}
          >
            <Check size={17} />
            {busy ? 'Checking surface…' : title}
          </button>
        </div>
      </div>
      {review && <SculptCheck doc={doc.current} edited={review} excluded={ed.excluded} back={back} />}
      {discard && (
        <div className="sculpt-guard" role="alertdialog" aria-label={discard.label}>
          <div>
            <b>{discard.label}?</b>
            <p>
              {discard.label === 'Refine surface'
                ? 'The shape, layers and mask are kept. Earlier strokes can no longer be undone individually.'
                : 'Changes in Sculpt will be lost. The saved design will stay as it was.'}
            </p>
            <button onClick={() => confirm(undefined)}>Keep editing</button>
            <button
              onClick={() => {
                confirm(undefined)
                discard.action()
              }}
            >
              {discard.label}
            </button>
          </div>
        </div>
      )}
    </dialog>
  )
}
