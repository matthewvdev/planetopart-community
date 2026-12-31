import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, LoaderCircle, TriangleAlert } from 'lucide-react'
import { ReviewView } from '../agent/ReviewView'
import { previewSculpt } from '../agent/reviewClient'
import type { Drawing, Feature } from '../model'
import type { AssemblyPreview } from './assembly'
import '../agent/agent.css'
import './sculptCheck.css'

const volume = (n: number) =>
  (n > 0 && n < 0.01 ? '<0.01' : n.toLocaleString('en-US', { maximumFractionDigits: 2 })) + ' mm³'

export function SculptCheck({
  doc,
  edited,
  excluded,
  back,
}: {
  doc: Drawing
  edited: Feature
  excluded: Set<string>
  back: () => void
}) {
  const [data, show] = useState<AssemblyPreview>()
  const [error, warn] = useState('')
  const [prior, compare] = useState(false)
  const [mark, highlight] = useState('')
  const [cut, tint] = useState('')
  const [focus, select] = useState('')
  const first = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    first.current?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    const ctl = new AbortController()
    previewSculpt(doc, edited, excluded, ctl.signal)
      .then((result) => {
        if (!ctl.signal.aborted) show(result)
      })
      .catch((e) => {
        if (!ctl.signal.aborted) warn(e instanceof Error ? e.message : 'Could not rebuild the assembly.')
      })
    return () => ctl.abort()
  }, [doc, edited, excluded])
  const reset = (was: boolean) => {
    compare(was)
    highlight('')
    tint('')
    select('')
  }
  const overlap = data?.pairs.find((p) => p.id === mark)?.highlight
  const count = data?.pairs.filter((p) => p.kind === 'overlap').length || 0
  const unseen = data?.pairs.filter((p) => p.kind === 'unknown').length || 0
  const missing = data?.cuts.filter((c) => !c.visible).length || 0
  return (
    <section className="sculpt-check" aria-label="Preview fit">
      <div className="check-head">
        <button ref={first} onClick={back}>
          <ArrowLeft size={17} />
          Back to sculpt
        </button>
        <h2>Check fit</h2>
        <span>{edited.name}</span>
      </div>
      {!data ? (
        <div className="check-loading" role={error ? 'alert' : 'status'}>
          {error || (
            <>
              <LoaderCircle size={24} />
              Rebuilding the assembly…
            </>
          )}
        </div>
      ) : (
        <div className="check-content">
          <section className="check-view">
            <ReviewView
              review={prior ? data.before : data.after}
              reference={prior ? data.after : data.before}
              selected={focus}
              choose={(id) => {
                tint('')
                highlight('')
                select(id === focus ? '' : id)
              }}
              overlap={overlap}
              highlight={cut || undefined}
            />
            <div className="check-switch" role="group" aria-label="Sculpt comparison">
              <button aria-pressed={prior} onClick={() => reset(true)}>
                Before sculpt
              </button>
              <button aria-pressed={!prior} onClick={() => reset(false)}>
                With edits
              </button>
            </div>
            <p role="status">
              {overlap
                ? 'The red region shows where both bodies occupy the same space.'
                : cut
                  ? 'The cut faces are highlighted in blue.'
                  : 'Drag to rotate. Select a part to highlight it.'}
            </p>
          </section>
          <section className="check-details">
            <h3>{edited.name}</h3>
            <p>
              {Math.abs(data.delta) < 0.01
                ? 'Volume unchanged within 0.01 mm³.'
                : (data.delta < 0 ? 'Removed ' : 'Added ') +
                  volume(Math.abs(data.delta)) +
                  ' after rebuilding the body.'}
            </p>
            <div className="fit-note" data-flag={!!(count || unseen || missing)} role="status">
              {count || unseen || missing ? <TriangleAlert size={17} /> : <Check size={17} />}
              <b>
                {count
                  ? count + ' possible ' + (count === 1 ? 'overlap' : 'overlaps')
                  : unseen
                    ? 'Some parts need review'
                    : missing
                      ? 'Check the cut locations'
                      : data.pairs.length
                        ? 'No overlap detected'
                        : 'Rebuilt the edited body'}
              </b>
            </div>
            {data.cuts.length > 0 && (
              <>
                <h4>Cuts with edits</h4>
                {data.cuts.map((c) => (
                  <button
                    className="fit-part"
                    key={c.id}
                    disabled={!c.visible}
                    aria-pressed={cut === c.id}
                    onClick={() => {
                      reset(false)
                      if (cut !== c.id) {
                        tint(c.id)
                        select(edited.id)
                      }
                    }}
                  >
                    <span>{c.name}</span>
                    <small>{c.visible ? 'Show faces' : 'No visible face'}</small>
                  </button>
                ))}
                {!!missing && (
                  <p>
                    Inspect each cut without a visible face. It may miss the new surface or another operation
                    may cover it.
                  </p>
                )}
              </>
            )}
            {data.pairs.length > 0 && (
              <>
                <h4>Other bodies with edits</h4>
                {data.pairs.map((p) => (
                  <button
                    key={p.id}
                    className="fit-part"
                    data-kind={p.kind}
                    aria-pressed={mark === p.id || focus === p.id}
                    onClick={() => {
                      reset(false)
                      if (p.highlight) {
                        if (mark !== p.id) highlight(p.id)
                      } else if (focus !== p.id) select(p.id)
                    }}
                  >
                    <span>{p.name}</span>
                    <small>
                      {p.kind === 'overlap'
                        ? volume(p.volume!) + ' overlap'
                        : p.kind === 'unknown'
                          ? 'Inspect manually'
                          : 'No overlap'}
                    </small>
                  </button>
                ))}
              </>
            )}
            <p className="check-limit">
              Mesh estimate for this body against visible parts. Touching surfaces can show no overlap. Verify
              clearances and dimensions separately.
            </p>
          </section>
        </div>
      )}
    </section>
  )
}
