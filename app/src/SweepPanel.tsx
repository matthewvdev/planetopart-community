import { isMain, planeName } from './planes.ts'
import { useEffect, useRef, useState } from 'react'
import { Check, Maximize, Route, X } from 'lucide-react'
import { ed } from './store'
import { sweepFeature, sweepScene, type SweepDraft } from './paths'
import { round } from './model'
import { lengthOf } from './sketchTools'
import { NumberBox } from './Fields'

export function SweepPanel({ initial }: { initial: SweepDraft }) {
  const [draft, set] = useState(initial)
  const [ready, done] = useState<SweepDraft>()
  const [error, warn] = useState('')
  const first = useRef(true)
  const { spec, source, existing } = draft
  const fix = (patch: Partial<typeof spec>) => {
    const next = { ...spec, ...patch }
    if (next.profile === 'round') next.depth = next.width
    set({ ...draft, spec: next })
  }
  const length = spec.path.reduce((a, c) => a + lengthOf(c), 0)
  useEffect(() => {
    let cancelled = false
    warn('')
    const timer = setTimeout(async () => {
      try {
        const f = await sweepFeature(draft)
        if (cancelled || ed.tool !== 'sweep') return
        ed.staged = sweepScene(ed.doc, draft, f)
        if (first.current) {
          first.current = false
          ed.stage?.fit()
          ed.stage?.orient('home')
        }
        done(draft)
        ed.notify()
      } catch (e) {
        if (!cancelled) warn(e instanceof Error ? e.message : 'Try a smaller profile or a simpler path.')
      }
    }, 150)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [draft])
  const apply = () => {
    if (!ed.staged || draft !== ready || error || ed.visibleError) return
    const features = ed.staged
    const paths = ed.doc.paths?.map((p) => (p.id === source?.id ? { ...p, hidden: true } : p))
    ed.use('select')
    if (!ed.compact) ed.sideOpen = true
    ed.update({ features, paths, selected: draft.id })
  }
  return (
    <section className="loft-panel sweep-panel" aria-label="Sweep settings">
      <div className="section-h">
        <Route /> {existing ? 'Edit sweep' : 'Sweep'}
        <div className="spacer" />
        <button className="icon" title="Fit preview" onClick={() => ed.stage?.fit()}>
          <Maximize />
        </button>
        <button
          className="icon"
          title="Cancel sweep"
          onClick={() => (source ? ed.openPath(source) : ed.use('select'))}
        >
          <X />
        </button>
      </div>
      <div className="loft-scroll">
        <div className="tabs">
          <button className={spec.profile === 'round' ? 'on' : ''} onClick={() => fix({ profile: 'round' })}>
            Round
          </button>
          <button
            className={spec.profile === 'rectangle' ? 'on' : ''}
            onClick={() => fix({ profile: 'rectangle' })}
          >
            Rectangle
          </button>
        </div>
        <div className="loft-fields path-planes">
          <div className="loft-field">
            <span>{spec.profile === 'round' ? 'Diameter' : 'Width'}</span>
            <NumberBox label="Sweep width" min={0.1} value={spec.width} onChange={(width) => fix({ width })} />
          </div>
          {spec.profile === 'rectangle' && (
            <div className="loft-field">
              <span>Depth</span>
              <NumberBox
                label="Sweep depth"
                min={0.1}
                value={spec.depth}
                onChange={(depth) => fix({ depth })}
              />
            </div>
          )}
          <div className="loft-field">
            <span>Wall thickness</span>
            <NumberBox label="Sweep wall" min={0} value={spec.wall} onChange={(wall) => fix({ wall })} />
          </div>
        </div>
        <p>
          Use zero wall thickness for a solid or a positive value for a hollow tube. The profile is centered on
          the path.
        </p>
        <dl className="section-values">
          <dt>Path length</dt>
          <dd>{round(length)} mm</dd>
          <dt>Segments</dt>
          <dd>{spec.path.length}</dd>
          <dt>Plane</dt>
          <dd>{isMain(draft.plane) ? draft.plane.toUpperCase() : planeName(draft.plane)}</dd>
        </dl>
        <p>
          The saved sweep has its own copy of the path. To change its route, edit the original path in Items and
          create another sweep.
        </p>
      </div>
      <div className="loft-apply">
        <span role="status" className={error ? 'error' : ''}>
          {error || (ready === draft ? (spec.wall ? 'Hollow' : 'Solid') : 'Building preview…')}
        </span>
        <button className="primary" disabled={!!error || ready !== draft || !!ed.visibleError} onClick={apply}>
          <Check size={16} />
          {existing ? 'Update sweep' : 'Create sweep'}
        </button>
      </div>
    </section>
  )
}
