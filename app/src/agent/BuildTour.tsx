import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Lightbulb, LoaderCircle } from 'lucide-react'
import { explainStep, type StagePreview } from './buildSteps'
import { previewFeature } from './reviewClient'
import { ReviewView } from './ReviewView'
import type { Review } from './review'
import type { Recipe } from './recipe'
import './buildTour.css'

function difference(delta: number) {
  if (Math.abs(delta) < 0.0005) return 'No measurable volume change. Check placement.'
  const size = Math.abs(delta).toLocaleString('en-US', { maximumFractionDigits: Math.abs(delta) < 10 ? 3 : 1 })
  return (delta > 0 ? 'Added ' : 'Removed ') + size + ' mm³'
}

export function BuildTour({
  data,
  model,
  start,
  back,
  open,
  workshop,
  problem,
}: {
  data: Review
  model: Recipe
  start: number
  back: () => void
  open: (id: string) => void
  workshop: boolean
  problem: string
}) {
  const { doc } = data
  const list = doc.features
  const [index, setIndex] = useState(start)
  const [stage, show] = useState<StagePreview>()
  const [before, compare] = useState(false)
  const [focus, choose] = useState(list[start].body)
  const [error, warn] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const control = useRef<HTMLSelectElement>(null)
  useLayoutEffect(() => {
    control.current?.focus({ preventScroll: true })
  }, [])
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = 0
  }, [index])
  useEffect(() => {
    const controller = new AbortController()
    previewFeature(doc, index, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) show(result)
      })
      .catch((e) => {
        if (!controller.signal.aborted) warn(e instanceof Error ? e.message : 'Could not display this step.')
      })
    return () => controller.abort()
  }, [index, doc])
  const navigate = (step: number) => {
    if (step === index || step < 0 || step >= list.length) return
    warn('')
    compare(false)
    choose(list[step].body)
    setIndex(step)
  }
  const f = list[index]
  const detail = explainStep(doc, index, model.features[index])
  const ready = stage?.index === index
  const view = before ? stage?.before : stage?.after
  const marked = ready && stage.marked && f.op !== 'new' && !before
  const peers = new Set(detail.links.flatMap((l) => l.related))
  const others = list.flatMap((item, i) => (peers.has(item.id) ? [i] : []))
  return (
    <>
      <div ref={box} className="agent-inset build-tour">
        <div className="review-heading">
          <button className="agent-link" onClick={back}>
            <ArrowLeft size={15} />
            Draft
          </button>
          <h2>{doc.name}</h2>
        </div>
        <div className="tour-nav">
          <button
            className="agent-secondary"
            aria-label="Previous feature"
            disabled={!index}
            onClick={() => navigate(index - 1)}
          >
            <ChevronLeft size={19} />
          </button>
          <select
            ref={control}
            aria-label="Build step"
            value={index}
            onChange={(e) => navigate(Number(e.target.value))}
          >
            {list.map((item, i) => (
              <option key={item.id} value={i}>
                {i + 1} / {list.length} · {item.name}
              </option>
            ))}
          </select>
          <button
            className="agent-secondary"
            aria-label="Next feature"
            disabled={index === list.length - 1}
            onClick={() => navigate(index + 1)}
          >
            <ChevronRight size={19} />
          </button>
        </div>
        <div className="tour-track">
          <div style={{ width: ((index + 1) * 100) / list.length + '%' }} />
        </div>
        <div className="review-columns">
          <section className="review-left" aria-label="Step geometry">
            <div className="tour-scene" aria-busy={!ready && !error} data-pose={before ? 'before' : 'after'}>
              {view && (
                <ReviewView
                  review={view}
                  reference={data}
                  highlight={marked ? f.id : undefined}
                  selected={view.meshes.some((m) => m.id === focus) ? focus : ''}
                  choose={(id) => choose(id === focus ? '' : id)}
                />
              )}
              {!ready && (
                <div className="tour-loading" role="status">
                  {error ? (
                    <p className="agent-alert">{error}</p>
                  ) : (
                    <>
                      <LoaderCircle size={20} /> Building step {index + 1}…
                    </>
                  )}
                </div>
              )}
            </div>
            <div className="tour-compare" role="group" aria-label="Compare geometry">
              <button aria-pressed={before} disabled={!ready || !stage.before} onClick={() => compare(true)}>
                Before
              </button>
              <button aria-pressed={!before} disabled={!ready} onClick={() => compare(false)}>
                After
              </button>
            </div>
            <div className="tour-effect" role="status">
              {ready && (
                <>
                  <b>{difference(stage.delta)}</b> {marked && <span>New faces in blue</span>}
                  <button
                    className="agent-link tour-more"
                    onClick={() => box.current?.querySelector('.tour-info')?.scrollIntoView({ block: 'start' })}
                  >
                    Step details ↓
                  </button>
                </>
              )}
            </div>
          </section>
          <section className="tour-info" aria-label="Feature details" aria-live="polite">
            <div className="tour-operation">
              <i style={{ backgroundColor: f.color }} />
              {detail.op} · {(model.features[index].plane || f.plane || 'xy').toString().toUpperCase()}
            </div>
            <h3>{f.name}</h3>
            <p>{detail.instruction}</p>
            <p>
              {detail.purpose} {detail.anchor}
            </p>
            {!!detail.links.length && (
              <div className="tour-links">
                <h4>Linked dimensions</h4>
                {detail.links.map((l) => (
                  <div key={l.key}>
                    <b>
                      {l.label} <strong>{l.value}</strong>
                    </b>
                    <code>
                      {l.formula}
                      {l.variable ? ' = ' + l.variable.formula : ''}
                    </code>
                  </div>
                ))}
                {others.length > 0 && (
                  <section>
                    <h4>Uses the same formula</h4>
                    {others.map((i) => (
                      <button key={i} className="agent-link" onClick={() => navigate(i)}>
                        {i + 1} · {list[i].name} <ArrowRight size={14} />
                      </button>
                    ))}
                  </section>
                )}
              </div>
            )}
            <p className="tour-tip">
              <Lightbulb size={17} />
              {detail.tip}
            </p>
          </section>
        </div>
        {problem && (
          <p role="alert" className="agent-alert">
            {problem}
          </p>
        )}
      </div>
      <div className="agent-commit tour-commit">
        <span>
          {list.length === 1
            ? 'The feature stays editable.'
            : 'All ' + list.length + ' features stay in your copy.'}
        </span>
        <button className="agent-action" onClick={() => open(f.id)}>
          {workshop ? 'Start workshop' : 'Edit in full copy'}
          <ArrowRight size={16} />
        </button>
      </div>
    </>
  )
}
