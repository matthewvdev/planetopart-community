import { prepareAdvanced, type AdvancedDraft } from './edgeClient.ts'
import { projectBlob } from './projectIO.ts'
import { buildSolids } from './kernel.ts'
import { useEffect, useState } from 'react'
import { Check, Maximize, MousePointer2, SquareDashed, X } from 'lucide-react'
import { ed } from './store'
import { Choice, NumberBox } from './Fields'
import { commitEdges, type EdgeRequest } from './edgeFinish'
import { round, type Feature, type EdgeFinish } from './model'

export function EdgePanel({ f, request }: { f: Feature; request: EdgeRequest }) {
  const [draft, load] = useState<AdvancedDraft>()
  const [spec, set] = useState<EdgeFinish>({ keys: [], kind: request.mode, size: 1 })
  const [failure, error] = useState('')
  const [problem, warn] = useState('')
  const [result, ready] = useState<{ f: Feature; spec: EdgeFinish }>()
  const [preview, show] = useState(!!request.seed)
  const valid = result?.spec === spec
  const displaying = !!result && preview && !problem && !!spec.keys.length
  const count = spec.keys.length
  useEffect(() => {
    const controller = new AbortController()
    let session: AdvancedDraft | undefined,
      closed = false
    prepareAdvanced(ed.doc, f, request, controller.signal)
      .then((d) => {
        if (closed) return d.model.dispose()
        session = d
        load(d)
        set(d.spec)
        ed.staged = [d.preview]
        ed.stage?.fit()
        ed.notify()
      })
      .catch((e) => {
        if (!closed) error(e instanceof Error ? e.message : 'Cannot read edges on this part.')
      })
    return () => {
      closed = true
      if (session) session.model.dispose()
      else controller.abort()
    }
  }, [f, request])
  useEffect(() => {
    if (!draft) return
    warn('')
    if (!spec.keys.length) return
    let current = true
    const timer = setTimeout(async () => {
      try {
        if (spec.detail?.mode === 'variable' && spec.keys.some((k) => !k.startsWith('LINE:')))
          throw Error('For a variable radius choose straight edges.')
        const feature = await draft.compute(spec)
        if (!current || !feature) return
        if (!buildSolids([feature]).length) throw Error('These edges leave an empty solid.')
        ready({ f: feature, spec })
      } catch (e) {
        if (current) warn(e instanceof Error ? e.message : 'Try a smaller size.')
      }
    }, 90)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [draft, spec])
  useEffect(() => {
    if (!draft || ed.tool !== 'edges') return
    ed.edgeOverlay = displaying
      ? undefined
      : {
          edges: draft.model.edges,
          keys: spec.keys,
          toggle: (key) => {
            set((prev) => {
              const keys = prev.keys.includes(key) ? prev.keys.filter((k) => k !== key) : [...prev.keys, key]
              return keys.length > 128 ? prev : { ...prev, keys }
            })
          },
        }
    const active = displaying ? result!.f : draft.preview
    if (active !== ed.staged?.[0]) ed.staged = [active]
    ed.notify()
  }, [draft, spec, displaying, result])
  function apply() {
    if (!draft || !valid || !result) return
    const changes = commitEdges(ed.doc, draft, spec, result.f)
    try {
      projectBlob({ ...ed.doc, ...changes })
    } catch (e) {
      warn((e as Error).message)
      return
    }
    ed.use('select')
    if (!ed.compact) ed.sideOpen = true
    ed.update(changes)
    ed.stage?.fit()
  }
  const length = spec.keys.reduce((n, k) => n + Number(k.split(':')[1]) / 1e5, 0)
  return (
    <section className="loft-panel edges-panel" aria-label="Edge selection">
      <div className="section-h">
        <SquareDashed /> {draft?.existing ? 'Edit edges' : 'Pick edges'}
        <div className="spacer" />
        <button className="icon" title="Fit preview" onClick={() => ed.stage?.fit()}>
          <Maximize />
        </button>
        <button className="icon" title="Cancel edge selection" onClick={() => ed.use('select')}>
          <X />
        </button>
      </div>
      <div className="loft-scroll">
        {failure ? (
          <p className="edge-error">{failure}</p>
        ) : !draft ? (
          <p>Reading solid edges…</p>
        ) : (
          <>
            <div className="tabs">
              <button
                className={spec.kind === 'chamfer' ? 'on' : ''}
                onClick={() => spec.kind !== 'chamfer' && set({ ...spec, kind: 'chamfer', detail: undefined })}
              >
                Chamfer
              </button>
              <button
                className={spec.kind === 'fillet' ? 'on' : ''}
                onClick={() => spec.kind !== 'fillet' && set({ ...spec, kind: 'fillet', detail: undefined })}
              >
                Fillet
              </button>
            </div>
            <div className="row edge-profile">
              <span>Profile</span>
              <Choice
                label="Finish profile"
                value={spec.detail?.mode ?? 'uniform'}
                opts={
                  spec.kind === 'fillet'
                    ? { uniform: 'Constant radius', variable: 'Variable radius' }
                    : { uniform: 'Equal distances', distances: 'Two distances', angle: 'Distance & angle' }
                }
                onChange={(mode) => {
                  if (count) show(true)
                  set({
                    ...spec,
                    detail:
                      mode === 'uniform'
                        ? undefined
                        : { mode, value: mode === 'angle' ? 45 : round(Math.max(0.01, spec.size / 2)) },
                  })
                }}
              />
            </div>
            <div className="row cut-offset">
              <span>
                {spec.kind === 'chamfer'
                  ? spec.detail?.mode === 'distances'
                    ? 'First distance'
                    : 'Distance'
                  : spec.detail
                    ? 'Start radius'
                    : 'Radius'}
              </span>
              <NumberBox
                label="Edge size"
                value={spec.size}
                min={0.01}
                onChange={(n) => set({ ...spec, size: n })}
              />
            </div>
            {spec.detail && (
              <>
                <div className="row cut-offset">
                  <span>
                    {spec.detail.mode === 'variable'
                      ? 'End radius'
                      : spec.detail.mode === 'angle'
                        ? 'Angle'
                        : 'Second distance'}
                  </span>
                  <NumberBox
                    label={
                      spec.detail.mode === 'variable'
                        ? 'End radius'
                        : spec.detail.mode === 'angle'
                          ? 'Chamfer angle'
                          : 'Second distance'
                    }
                    value={spec.detail.value}
                    unit={spec.detail.mode === 'angle' ? '°' : 'mm'}
                    min={spec.detail.mode === 'angle' ? 1 : 0.01}
                    max={spec.detail.mode === 'angle' ? 89 : 10000}
                    onChange={(value) => set({ ...spec, detail: { ...spec.detail!, value } })}
                  />
                </div>
                <button
                  className="soft wide flip-edge"
                  aria-pressed={!!spec.detail.flip}
                  onClick={() => {
                    set({ ...spec, detail: { ...spec.detail!, flip: !spec.detail!.flip } })
                    if (count) show(true)
                  }}
                >
                  {spec.kind === 'fillet' ? 'Reverse ends' : 'Swap faces'}
                </button>
                <p className="profile-note">
                  {spec.detail.mode === 'variable'
                    ? 'The radius changes along each straight edge. Reverse ends to switch the larger end.'
                    : spec.detail.mode === 'angle'
                      ? 'The angle is measured from the starting face. Swap faces to change which face sets the distance.'
                      : 'The first distance follows the starting face. Swap faces to change sides.'}
                </p>
              </>
            )}
            <div className="row edge-count">
              <span>
                {count || 'No'} {count === 1 ? 'edge' : 'edges'} selected
              </span>
              <span className="spacer" />
              {count > 0 && <span>{round(length)} mm</span>}
            </div>
            <div className="cut-actions">
              <button
                disabled={draft.model.edges.length > 128}
                className="soft"
                onClick={() => {
                  show(false)
                  set({ ...spec, keys: draft.model.edges.map((e) => e.key) })
                }}
              >
                Select all
              </button>
              <button
                disabled={!count}
                className="soft"
                onClick={() => {
                  show(false)
                  set({ ...spec, keys: [] })
                }}
              >
                Clear selection
              </button>
            </div>
            <p role="status" className={problem ? 'edge-error' : ''}>
              {problem ||
                (count && !valid ? 'Checking the solid…' : '') ||
                (displaying
                  ? 'Previewing the finished part. Choose Pick edges to change the selection.'
                  : 'Tap an edge to select it. Tap it again to remove it. Drag to orbit the model.')}
            </p>
            <p>
              {draft.existing
                ? 'Editing the original shape. Placement changes are kept when you apply.'
                : (request.replaceRim ? 'This replaces the rim finish on this item. ' : '') +
                  'Creates an editable STEP copy. Source bodies stay hidden in Items. Later edits to them will not change this copy.'}
            </p>
          </>
        )}
      </div>
      <div className="loft-apply cut-actions">
        <button className="soft" disabled={!valid} onClick={() => show(!displaying)}>
          {displaying ? (
            <>
              <MousePointer2 size={15} />
              Pick edges
            </>
          ) : (
            'Preview'
          )}
        </button>
        <button className="primary" disabled={!valid} onClick={apply}>
          <Check size={15} />
          {draft?.existing ? 'Update edges' : 'Apply finish'}
        </button>
      </div>
    </section>
  )
}
