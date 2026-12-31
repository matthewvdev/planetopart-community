import { formulaNotice } from './formulaNotice'
import { useMemo, useState, useEffect, useRef, useLayoutEffect } from 'react'
import { ArrowLeft, Check, Download, FileDown, LoaderCircle } from 'lucide-react'
import { ed } from '../store'
import { exportProject } from '../files'
import { localGeometry, variablePatch, type VariableResult } from '../agent/variableRevision'
import { compareValues, previewVariables } from '../agent/reviewClient'
import { FitOptions } from './FitOptions'
import { pairView, fitLabel } from './pairView'
import type { PairStudy } from './pairStudy'
import { ReviewView } from '../agent/ReviewView'
import { studyCSV, studyMetrics, suggestions, trialValues, trialCopy, type Study } from './study'
import '../agent/agent.css'
import './compareValues.css'

const problem = (error: unknown) => (error instanceof Error ? error.message : 'Could not compare these values.')
const fmt = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })
type Save = (blob: Blob, name: string) => Promise<void>

export default function CompareValues({
  save,
  back,
  values,
}: {
  save: Save
  back: () => void
  values: Map<string, number>
}) {
  const [base] = useState(ed.doc)
  const [before] = useState(() => {
    try {
      return localGeometry(base)
    } catch {
      return undefined
    }
  })
  const variables = base.parameters!.variables
  const [name, select] = useState(variables[0].name)
  const selected = variables.find((v) => v.name === name)!
  const [raw, write] = useState(() => suggestions(base, name, values.get(name.toLowerCase())!))
  const [study, store] = useState<Study>()
  const [fit, measured] = useState<PairStudy>()
  const [fitBusy, measure] = useState(false)
  const [pairOnly, isolate] = useState(false)
  const setCheck = (result?: PairStudy) => {
    measured(result)
    isolate(!!result)
    highlight('')
  }
  const [index, pick] = useState(0)
  const [metric, track] = useState(0)
  const [change, show] = useState<VariableResult>()
  const [focus, highlight] = useState('')
  const [original, flip] = useState(false)
  const [busy, task] = useState('')
  const [issue, warn] = useState('')
  const [note, report] = useState('')
  const request = useRef<AbortController | undefined>(undefined)
  const root = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLElement>(null)
  const reveal = useRef<HTMLDivElement>(null)
  useEffect(() => () => request.current?.abort(), [])
  useLayoutEffect(() => {
    const parent = root.current?.closest('.dialog')
    if (parent) parent.scrollTop = 0
    root.current?.querySelector('select')?.focus({ preventScroll: true })
  }, [])
  const stillHere = ed.doc === base && !ed.excluded.size
  const metrics = study && studyMetrics(study)
  const output = metrics?.[metric]
  const data = study?.rows.map((r) => (r.result && output ? output.read(r.result) : 0)) || []
  const min = Math.min(0, ...data)
  const range = Math.max(0, ...data) - min || 1
  const trial = study?.rows[index]
  const ready = stillHere && !original && !!change && !!trial?.result && !!index && !busy && !fitBusy
  const pair = pairOnly ? fit : undefined
  const start = useMemo(() => pairView(before, pair), [before, pair])
  const end = useMemo(() => pairView(change?.preview, pair), [change, pair])
  const view = original || !end ? start : end
  const currentFit = fit?.rows[original || !end ? 0 : index]
  const common = pair ? currentFit?.fit?.overlap : undefined
  const same = selected.formula.trim() === trial?.formula
  const linkNote =
    trial?.result && !!index && !original ? formulaNotice(variables, name, selected.formula, trial.formula) : ''
  const clear = () => {
    request.current?.abort()
    store(undefined)
    setCheck()
    measure(false)
    pick(0)
    show(undefined)
    flip(false)
    warn('')
    report('')
    task('')
    track(0)
  }
  const reset = (next: string) => {
    clear()
    select(next)
    write(suggestions(base, next, values.get(next.toLowerCase())!))
  }
  async function run() {
    if (!stillHere || busy) return
    clear()
    const control = new AbortController()
    request.current = control
    try {
      trialValues(raw)
      task('Rebuilding each option…')
      const results = await compareValues(base, name, raw, control.signal)
      if (control.signal.aborted) return
      store(results)
      const valid = results.rows.findIndex((r, i) => i > 0 && !!r.result)
      pick(Math.max(0, valid))
      requestAnimationFrame(() =>
        panel.current?.scrollIntoView({ block: matchMedia('(max-width:720px)').matches ? 'start' : 'nearest' }),
      )
    } catch (e) {
      if (!control.signal.aborted) warn(problem(e))
    } finally {
      if (!control.signal.aborted) task('')
    }
  }
  // Do not retain all of the alternative meshes on a phone. Only construct
  // the one the user is inspecting, discarding it on any subsequent input.
  useEffect(() => {
    if (!index || !trial?.result || !stillHere) return
    const controller = new AbortController()
    request.current = controller
    task('Preparing the 3D view…')
    previewVariables(base, [{ name, formula: trial.formula }], controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) show(result)
      })
      .catch((e) => {
        if (!controller.signal.aborted) warn(problem(e))
      })
      .finally(() => {
        if (!controller.signal.aborted) task('')
      })
    return () => controller.abort()
  }, [base, name, trial, index, stillHere])
  const display = (i: number) => {
    if (i !== index) {
      request.current?.abort()
      task('')
      warn('')
      report('')
      show(undefined)
      pick(i)
    }
    flip(false)
    if (matchMedia('(max-width:720px)').matches)
      requestAnimationFrame(() => reveal.current?.scrollIntoView({ block: 'nearest' }))
  }
  const download = async (copy: boolean) => {
    if (!study || busy || fitBusy || !stillHere || !trial || (copy && !ready)) return
    const filename = base.name.replace(/[^\p{L}\p{N}_ .-]/gu, '_') + ' - ' + name
    warn('')
    report('')
    task('Preparing file…')
    try {
      if (copy) {
        const project = trialCopy(base, name, trial)
        await save(exportProject(project), filename + ' ' + trial.result!.value + '.planetopart')
        report('Editable copy prepared. The original stays open.')
      } else {
        await save(
          new Blob([studyCSV(study, fit)], { type: 'text/csv;charset=utf-8' }),
          filename + ' - comparison.csv',
        )
        report('Comparison prepared. Only rebuilt options are included.')
      }
    } catch (e) {
      warn(problem(e))
    } finally {
      task('')
    }
  }
  function apply() {
    if (!ready || same || ed.doc !== base || !trial) return
    try {
      const patch = variablePatch(base, [{ name, formula: trial.formula }])
      ed.update(patch, false, true)
      ed.show(null)
      ed.stage?.fit()
      ed.toast('Applied ' + name + ' = ' + trial.formula + '. Undo to return to the original.')
    } catch (e) {
      warn(problem(e))
    }
  }
  return (
    <div className="study" ref={root}>
      <div className="study-nav">
        <button onClick={back}>
          <ArrowLeft size={16} />
          Variables
        </button>
        <h2>Compare values</h2>
        <span>Local preview</span>
      </div>
      <p>Try one variable at a time. Predict what else will change, then rebuild the model to check.</p>
      <div className="study-body">
        <section className="study-inputs">
          <label>
            Variable
            <select value={name} aria-label="Variable to compare" onChange={(e) => reset(e.target.value)}>
              {variables.map((v) => (
                <option key={v.name}>{v.name}</option>
              ))}
            </select>
          </label>
          <p>
            Current formula <strong>{selected.formula}</strong>
          </p>
          <label>
            Values to try
            <textarea
              rows={3}
              spellCheck={false}
              maxLength={612}
              value={raw}
              onChange={(e) => {
                clear()
                write(e.target.value)
              }}
              placeholder={'24 mm\n36 mm\n42 mm'}
            />
          </label>
          <p>
            One expression per line, up to six. Use mm for lengths. Each option starts with your current design.
          </p>
          <button className="primary study-run" disabled={!stillHere || !!busy || !before} onClick={run}>
            Compare options
          </button>
          {study && output && (
            <section className="study-chart" ref={panel}>
              {before && (
                <FitOptions
                  base={base}
                  before={before}
                  study={study}
                  check={fit}
                  running={fitBusy}
                  disabled={!stillHere || !!busy}
                  setCheck={setCheck}
                  active={measure}
                />
              )}
              <label>
                Track
                <select value={metric} onChange={(e) => track(Number(e.target.value))}>
                  {metrics!.map((m, i) => (
                    <option key={i} value={i}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="study-legend">
                <span>{name}</span>
                <span>{output.label}</span>
              </div>
              <div className="study-bars" role="group" aria-label={'Compare ' + name + ' with ' + output.label}>
                {study.rows.map((r, i) =>
                  r.result ? (
                    <button
                      key={i}
                      aria-label={
                        (i ? 'Option ' + i : 'Original') +
                        ', ' +
                        name +
                        ' ' +
                        r.result.value +
                        ', ' +
                        output.label +
                        ' ' +
                        data[i] +
                        (fit ? ', ' + fitLabel(fit.rows[i]) : '')
                      }
                      aria-pressed={i === index}
                      onClick={() => display(i)}
                      disabled={busy === 'Preparing file…'}
                    >
                      <span>
                        <small>{i ? 'Option ' + i : 'Original'}</small>
                        <b>{fmt(r.result.value)}</b>
                      </span>
                      <i aria-hidden="true">
                        <i
                          style={{
                            left: (100 * (Math.min(data[i], 0) - min)) / range + '%',
                            width: (100 * Math.abs(data[i])) / range + '%',
                          }}
                        />
                      </i>
                      <b>{fmt(data[i])}</b>
                      {fit && (
                        <strong className="fit-chip" data-kind={fit.rows[i]?.fit?.kind}>
                          {fitLabel(fit.rows[i])}
                        </strong>
                      )}
                    </button>
                  ) : (
                    <p key={i} className="trial-failed">
                      <b>
                        Option {i} · {r.formula}
                      </b>
                      <br />
                      {r.error}
                    </p>
                  ),
                )}
              </div>
            </section>
          )}
        </section>
        <section className="study-view">
          {view ? (
            <ReviewView
              review={view}
              reference={view === start ? end : start}
              overlap={common}
              selected={focus}
              choose={highlight}
            />
          ) : (
            <p className="trial-failed">Show at least one solid body to compare values.</p>
          )}
          {trial?.result && (
            <div className="study-toggle" ref={reveal}>
              <strong>
                {name} = {index && !original && change ? trial.formula : selected.formula}
              </strong>
              {!!index && change && (
                <div>
                  <button aria-pressed={original} onClick={() => flip(true)}>
                    Original
                  </button>
                  <button aria-pressed={!original} onClick={() => flip(false)}>
                    Option {index}
                  </button>
                </div>
              )}
            </div>
          )}
          {fit && currentFit && (
            <div className="fit-caption">
              <div>
                <b className="fit-chip" data-kind={currentFit.fit?.kind}>
                  {fitLabel(currentFit)}
                </b>
                <button
                  aria-pressed={pairOnly}
                  onClick={() => {
                    isolate(!pairOnly)
                    highlight('')
                  }}
                >
                  {pairOnly ? 'Show assembly' : 'Show pair only'}
                </button>
              </div>
              <p>
                {fit.names[0]} + {fit.names[1]} · Target {Number(fit.pair.gap.toPrecision(8))} mm
              </p>
              {currentFit.error && <p className="trial-failed">{currentFit.error}</p>}
              {common ? (
                <p>The red volume is shared by both parts.</p>
              ) : (
                currentFit.fit?.points && (
                  <p>Closest surfaces in the assembled position. Check the remaining parts separately.</p>
                )
              )}
            </div>
          )}
          {view && focus && (
            <button className="study-focus" onClick={() => highlight('')}>
              {view.doc.features.find((f) => f.id === focus)?.name} · Show all
            </button>
          )}
          <div role="status" className="study-notice">
            {!stillHere ? (
              <p className="trial-failed">The current design or visible selection changed. Reopen Variables.</p>
            ) : busy ? (
              <p>
                <LoaderCircle size={16} />
                {busy}
              </p>
            ) : issue ? (
              <p role="alert" className="trial-failed">
                {issue}
              </p>
            ) : note ? (
              <p>{note}</p>
            ) : null}
          </div>
          {change && trial?.result ? (
            <div className="study-output">
              <h3>
                Option {index} · {trial.result.changes} {trial.result.changes === 1 ? 'body' : 'bodies'} changed
              </h3>
              {change.comparison.variables
                .filter((v) => v.name !== name)
                .map((v) => (
                  <p key={v.name}>
                    <b>{v.name}</b> {v.description}
                  </p>
                ))}
              {change.comparison.bodies.map((b, i) => (
                <details key={i}>
                  <summary>{b.name}</summary>
                  <p>{b.description}</p>
                </details>
              ))}
              {!trial.result.changes && <p>No measured changes to the visible bodies. Check your links.</p>}
              <p>
                Sizes follow world axes. Mesh volumes are approximate and include overlapping parts. Check
                interference before making a part.
              </p>
            </div>
          ) : (
            <p>
              {study
                ? 'Select a rebuilt option to inspect the changes.'
                : 'Your original design stays open. The comparison uses the same formulas, features and parts you can edit here.'}
            </p>
          )}
        </section>
      </div>
      {study && (
        <div className="study-footer">
          {linkNote && (
            <p className="study-link-note">
              <b>{linkNote}</b> Keep the original relationship by changing a source variable instead.
            </p>
          )}
          <p>
            The CSV contains rebuilt values and measurements
            {fit ? ', including the selected body names and fit results' : ''}. A project copy includes the
            entire design, including hidden items. Applying an option replaces the formula for <b>{name}</b> in
            one undoable edit.
          </p>
          <div>
            <button className="soft" disabled={!stillHere || !!busy || fitBusy} onClick={() => download(false)}>
              <Download size={15} />
              Save CSV
            </button>
            <button className="soft" disabled={!ready} onClick={() => download(true)}>
              <FileDown size={15} />
              Save project copy
            </button>
            <button className="primary" disabled={!ready || same} onClick={apply}>
              <Check size={15} />
              {index ? 'Apply option ' + index : 'Apply option'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
