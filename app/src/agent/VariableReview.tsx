import { formulaNotice } from '../review/formulaNotice'
import { useEffect, useState } from 'react'
import { ArrowLeft, Check, LoaderCircle } from 'lucide-react'
import { ed } from '../store'
import type { Variable } from '../variables'
import { previewVariables } from './reviewClient'
import { localGeometry, variablePatch, type VariableResult } from './variableRevision'
import { ReviewView } from './ReviewView'

type Choice = Variable & { prior: string }
const message = (error: unknown) => (error instanceof Error ? error.message : 'Could not rebuild this design.')

export function VariableReview({ choices, exit }: { choices: Choice[]; exit: () => void }) {
  const [base] = useState(ed.doc)
  const [before] = useState(() => {
    try {
      return localGeometry(base)
    } catch {
      return undefined
    }
  })
  const linkNotes = new Map(
    choices.map((c) => [c.name, formulaNotice(base.parameters?.variables || [], c.name, c.prior, c.formula)]),
  )
  const [selected, choose] = useState<Choice[]>([])
  const [focus, pick] = useState('')
  const [original, showOriginal] = useState(false)
  const [built, set] = useState<VariableResult>()
  const [error, warn] = useState('')
  const busy = selected.length > 0 && !error && !built
  const preview = !original && built ? built.preview : before
  const match = ed.doc === base
  const canApply = !!built && match && !error && !!selected.length
  const toggle = (v: Choice, checked: boolean) => {
    warn('')
    set(undefined)
    showOriginal(false)
    choose(checked ? [...selected, v] : selected.filter((a) => a.name !== v.name))
  }
  useEffect(() => {
    if (!selected.length) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      previewVariables(base, selected, controller.signal)
        .then((result) => {
          if (!controller.signal.aborted) set(result)
        })
        .catch((error) => {
          if (!controller.signal.aborted) warn(message(error))
        })
    }, 120)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [base, selected])
  function apply() {
    if (!canApply || ed.doc !== base) return
    try {
      // Regenerate against the live design so unrelated objects retain
      // their identity and the ordinary Variables undo path handles it.
      const patch = variablePatch(base, selected)
      ed.update(patch, false, true)
      ed.show(null)
      ed.stage?.fit()
      ed.toast(
        'Applied ' +
          selected.length +
          (selected.length === 1 ? ' formula' : ' formulas') +
          '. Undo to restore your previous design.',
      )
    } catch (error) {
      warn(message(error))
    }
  }

  return (
    <>
      <div className="agent-inset agent-revision">
        <div className="review-heading">
          <button className="agent-link" onClick={exit}>
            <ArrowLeft size={15} />
            Back to draft
          </button>
          <h2>{base.name}</h2>
          <span>Current project</span>
        </div>
        <div className="review-columns">
          <section className="review-left">
            {preview && (
              <ReviewView
                review={preview}
                reference={built ? (original ? built.preview : before) : undefined}
                selected={focus}
                choose={(id) => pick(focus === id ? '' : id)}
              />
            )}
            {built && (
              <div className="revision-toggle" role="group" aria-label="Compare the shape">
                <button aria-pressed={original} onClick={() => showOriginal(true)}>
                  Before
                </button>
                <button aria-pressed={!original} onClick={() => showOriginal(false)}>
                  After
                </button>
              </div>
            )}
            <p>
              Only the formulas you select will transfer. The editor recalculates linked dimensions throughout
              your project. It keeps your existing feature history.
            </p>
            {base.features.some((f) => f.hidden) && (
              <p className="agent-alert">
                Hidden features may also use these variables. Measurements below cover visible bodies.
              </p>
            )}
          </section>
          <section className="review-right">
            <h3>Compare variables</h3>
            <p>Match by name. Check that each variable means the same thing in both designs.</p>
            <div className="revision-choices">
              {choices.map((c) => (
                <label key={c.name}>
                  <input
                    type="checkbox"
                    aria-label={'Use ' + c.name}
                    checked={selected.some((s) => s.name === c.name)}
                    onChange={(e) => toggle(c, e.currentTarget.checked)}
                  />
                  <span>
                    <b>{c.name}</b>
                    <small>
                      {c.prior} → {c.formula}
                    </small>
                    {linkNotes.get(c.name) && <small className="revision-note">{linkNotes.get(c.name)}</small>}
                  </span>
                </label>
              ))}
            </div>
            <div role="status" className="revision-result">
              {!match ? (
                <p className="agent-alert">This project changed. Go back and compare again.</p>
              ) : error ? (
                <p role="alert" className="agent-alert">
                  {error} Check the formulas you selected. No changes applied.
                </p>
              ) : busy ? (
                <p className="agent-loading">
                  <LoaderCircle size={18} />
                  Rebuilding your design…
                </p>
              ) : built ? (
                <>
                  <h3>Recalculated values</h3>
                  {built.comparison.variables.map((v) => (
                    <p key={v.name}>
                      <b>{v.name}</b> {v.description}
                    </p>
                  ))}
                  <h3>Visible bodies affected · {built.comparison.bodies.length}</h3>
                  {built.comparison.bodies.length === 0 && <p>No measured body changes.</p>}
                  {built.comparison.bodies.map((b, i) => (
                    <p key={i}>
                      <b>{b.name}</b>
                      <br />
                      {b.description}
                    </p>
                  ))}
                  <p>Dimensions are in millimeters. Check fit and interference before making the part.</p>
                </>
              ) : (
                <p>Choose a formula to preview the effect on your design.</p>
              )}
            </div>
          </section>
        </div>
      </div>
      <div className="agent-commit">
        <span>One edit. You can undo it.</span>
        <button className="agent-secondary" onClick={exit}>
          Cancel
        </button>
        <button className="agent-action" disabled={!canApply} onClick={apply}>
          <Check size={16} />
          Apply selected formulas
        </button>
      </div>
    </>
  )
}
