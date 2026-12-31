import { workshops } from './workshops'
import { isMain, planeName } from './planes.ts'
import { useEffect, useRef, useState } from 'react'
import { Check, Cone, Maximize, Plus, Trash2, X } from 'lucide-react'
import { ed } from './store'
import {
  startLoft,
  setSection,
  useSection,
  insertSection,
  loftFeature,
  loftScene,
  canLoft,
  type LoftDraft,
} from './loft'
import { Choice, NumberBox } from './Fields'
import { heading } from './sketchTools'
import { base, round, type Feature, type LoftSection } from './model'
import { visibleSketches } from './regionTool'

export function LoftPanel({ f }: { f: Feature }) {
  const [draft, set] = useState(() => startLoft(f))
  const [index, pick] = useState(1)
  const [ready, done] = useState<LoftDraft>()
  const [error, warn] = useState('')
  const [progress, note] = useState('')
  const first = useRef(true)
  const sections = draft.spec.sections
  const section = sections[index]
  const profiles = visibleSketches(ed.doc).filter(
    (a) => a !== f && canLoft(a) && (a.plane || 'xy') === draft.plane,
  )
  const fix = (patch: Partial<LoftSection>, source?: string) => set(setSection(draft, index, patch, source))
  function insert() {
    try {
      const where = Math.max(1, index)
      set(insertSection(draft, where))
      pick(where)
    } catch (e) {
      ed.toast((e as Error).message)
    }
  }
  function remove() {
    const sections = draft.spec.sections.slice(),
      sources = draft.sources.slice()
    sections.splice(index, 1)
    sources.splice(index, 1)
    pick(index - 1)
    set({ ...draft, sources, spec: { ...draft.spec, sections } })
  }
  const fit = () => ed.stage?.fit()
  function apply() {
    if (draft !== ready || !ed.staged || ed.visibleError || error) return
    const features = ed.staged
    ed.staged = undefined
    ed.tool = 'select'
    ed.status = ''
    if (!ed.compact) ed.sideOpen = true
    ed.update({ features, selected: draft.id })
  }
  useEffect(() => {
    const task = new AbortController()
    const { signal } = task
    warn('')
    note('')
    const timer = setTimeout(async () => {
      try {
        // Opening a saved loft needs only its original surface. Profile edits
        // create a new spec, and rebuild on the shared solid-modeling worker.
        const feature =
          draft.existing?.loft === draft.spec && draft.existing.mesh
            ? draft.existing
            : await loftFeature(draft, async (spec) => {
                const { previewLoft } = await import('./edgeClient')
                return previewLoft(spec, signal, (message) => {
                  if (!signal.aborted) note(message)
                })
              })
        if (signal.aborted || ed.tool !== 'loft') return
        ed.staged = loftScene(ed.fs, draft, feature)
        if (first.current) {
          first.current = false
          fit()
          ed.stage?.orient('home')
        }
        done(draft)
        ed.notify()
      } catch (e) {
        if (!signal.aborted)
          warn(
            e instanceof Error ? e.message : 'Could not build a loft. Try simpler profiles or a smaller twist.',
          )
      }
    }, 110)
    return () => {
      task.abort()
      clearTimeout(timer)
    }
  }, [draft])
  useEffect(() => {
    const [c, s] = heading(draft.angle),
      [ox, oy, oz] = draft.origin
    ed.loftGuide = {
      ...base,
      ...section,
      plane: draft.plane,
      rotation: section.rotation + draft.angle,
      x: ox + c * section.x - s * section.y,
      y: oy + s * section.x + c * section.y,
      z: oz + section.z,
      h: 0,
      size: 0,
    }
    ed.stage?.refresh()
    return () => {
      ed.loftGuide = undefined
      ed.stage?.refresh()
    }
  }, [draft, index])
  const param = (
    key: 'x' | 'y' | 'w' | 'd' | 'z' | 'rotation' | 'radius',
    label: string,
    min = 0.1,
    max = 10000,
  ) => (
    <div className="loft-field" key={key}>
      <span>{label}</span>
      <NumberBox
        label={'Section ' + label.toLowerCase()}
        value={section[key]}
        min={min}
        max={max}
        unit={key === 'rotation' ? '°' : 'mm'}
        onChange={(n) => fix({ [key]: n })}
      />
    </div>
  )
  const options: Record<string, string> = { rect: 'Rectangle', circle: 'Circle' }
  if (section.shape === 'polygon') options.polygon = 'Polygon'
  if (index) for (const a of profiles) options['use-' + a.id] = 'Use ' + a.name
  return (
    <section className="loft-panel" aria-label="Loft settings">
      <div className="section-h">
        <Cone /> {f.loft ? 'Edit loft' : 'Loft'}{' '}
        <span className="count">
          {isMain(draft.plane) ? draft.plane.toUpperCase() : planeName(draft.plane)}
        </span>
        <div className="spacer" />
        <button className="icon" title="Fit preview" onClick={fit}>
          <Maximize />
        </button>
        <button className="icon" title="Cancel loft" onClick={() => ed.use('select')}>
          <X />
        </button>
      </div>
      <div className="loft-scroll">
        {f.id === 'shade' && ed.handoff?.workshop?.id === 'lamp' && (
          <p className="workshop-tip">{workshops.find((w) => w.id === 'lamp')?.edit}</p>
        )}
        <div className="loft-pick">
          <Choice
            label="Loft section"
            value={String(index)}
            onChange={(s) => pick(+s)}
            opts={Object.fromEntries(
              sections.map((p, i) => [
                i,
                (i === 0 ? 'Base' : i === sections.length - 1 ? 'Top' : 'Section ' + (i + 1)) +
                  ' · ' +
                  round(p.z) +
                  ' mm',
              ]),
            )}
          />
          <button title="Insert section" disabled={sections.length >= 8} className="soft" onClick={insert}>
            <Plus size={17} />
          </button>
          <button title="Remove section" disabled={!index || sections.length <= 2} onClick={remove}>
            <Trash2 size={16} />
          </button>
        </div>
        <div className="loft-fields" key={index}>
          <div className="loft-field">
            <span>Profile</span>
            <Choice
              label="Section profile"
              opts={options}
              value={section.shape}
              onChange={(shape) => {
                if (shape.startsWith('use-')) {
                  const from = profiles.find((a) => a.id === shape.slice(4))
                  if (from) set(useSection(draft, index, from))
                } else fix({ shape, radius: 0 }, '')
              }}
            />
          </div>
          {index > 0 ? (
            param(
              'z',
              'Height',
              round(sections[index - 1].z + 0.1),
              sections[index + 1] ? round(sections[index + 1].z - 0.1) : 10000,
            )
          ) : (
            <div className="loft-field">
              <span>Plane</span>
              <strong>Base · 0 mm</strong>
            </div>
          )}
          {param('w', section.shape === 'circle' ? 'Diameter' : 'Width')}
          {section.shape !== 'circle' && param('d', 'Depth')}
          {section.shape === 'rect' && param('radius', 'Radius', 0, Math.min(section.w, section.d) / 2)}
          {section.shape !== 'circle' && param('rotation', 'Rotation', -360, 360)}
          {index > 0 && (
            <>
              {param('x', 'Offset X', -10000)}
              {param('y', 'Offset Y', -10000)}
            </>
          )}
        </div>
        {sections.length > 2 && (
          <div className="tabs loft-mode">
            <button
              className={draft.spec.ruled ? 'on' : ''}
              onClick={() => set({ ...draft, spec: { ...draft.spec, ruled: true } })}
            >
              Straight
            </button>
            <button
              className={!draft.spec.ruled ? 'on' : ''}
              onClick={() => set({ ...draft, spec: { ...draft.spec, ruled: false } })}
            >
              Smooth
            </button>
          </div>
        )}
        <p>
          {profiles.length ? 'Choose a parallel sketch under Profile or enter section dimensions. ' : ''}
          Heights are measured from the base. Use + to insert a section below the selected one. Drag the model
          to orbit.
        </p>
      </div>
      <div className="loft-apply">
        <span className={error ? 'error' : ''} role="status">
          {error ||
            (draft !== ready
              ? progress || 'Building preview…'
              : sections.length + ' sections · ' + round(sections.at(-1)!.z) + ' mm')}
        </span>
        <button className="primary" disabled={draft !== ready || !!error || !!ed.visibleError} onClick={apply}>
          <Check size={16} />
          {f.loft ? 'Update loft' : 'Create loft'}
        </button>
      </div>
    </section>
  )
}
