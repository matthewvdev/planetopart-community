import { useRef, useState, useEffect, useMemo } from 'react'
import { ChevronDown, Ruler, LoaderCircle } from 'lucide-react'
import { dimension } from '../dimension'
import type { Drawing } from '../model'
import { checkOptionFits } from '../agent/reviewClient'
import type { PreviewGeometry } from '../agent/variableRevision'
import { pairChoices } from './pairView'
import type { PairStudy } from './pairStudy'
import type { Study } from './study'

type Props = {
  base: Drawing
  before: PreviewGeometry
  study: Study
  check?: PairStudy
  running: boolean
  disabled: boolean
  setCheck: (check?: PairStudy) => void
  active: (running: boolean) => void
}

export function FitOptions({ base, before, study, check, running, disabled, setCheck, active }: Props) {
  const { entries, paired } = useMemo(() => pairChoices(base, before), [base, before])
  const [a, first] = useState(paired.a)
  const [b, second] = useState(paired.b)
  const [raw, input] = useState('0.25')
  const [at, measuring] = useState(-1)
  const [error, warn] = useState('')
  const task = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => task.current?.abort(), [])
  if (entries.length < 2) return null
  const gap = dimension(raw)
  const valid = Number.isFinite(gap) && gap >= 0 && gap <= 10000
  const reset = () => {
    task.current?.abort()
    task.current = undefined
    measuring(-1)
    active(false)
    setCheck()
    warn('')
  }
  const run = async () => {
    if (!valid || a === b || disabled || running) return
    reset()
    const ctrl = new AbortController()
    task.current = ctrl
    active(true)
    try {
      const result = await checkOptionFits(base, study, { a, b, gap }, ctrl.signal, (i) => {
        if (!ctrl.signal.aborted) measuring(i)
      })
      if (!ctrl.signal.aborted) setCheck(result)
    } catch (e) {
      if (!ctrl.signal.aborted) warn(e instanceof Error ? e.message : 'Could not measure the selected pair.')
    } finally {
      if (!ctrl.signal.aborted) {
        task.current = undefined
        active(false)
        measuring(-1)
      }
    }
  }
  const checked = check?.rows.filter((r) => r.fit).length || 0
  const good = check?.rows.filter((r) => r.fit?.kind === 'clear').length || 0
  const total = study.rows.filter((r) => r.result).length
  const options = entries.map((p) => (
    <option key={p.id} value={p.id}>
      {p.name}
    </option>
  ))
  return (
    <details className="fit-options">
      <summary>
        <Ruler size={16} />
        Check a fit<small>{running ? 'Checking…' : check ? checked + ' measured' : 'Optional'}</small>
        <ChevronDown size={15} />
      </summary>
      <div>
        <p>Choose two solids. Measure their closest gap on the original and every rebuilt option.</p>
        <label>
          First body
          <select
            value={a}
            onChange={(e) => {
              reset()
              if (e.target.value === b) second(a)
              first(e.target.value)
            }}
          >
            {options}
          </select>
        </label>
        <label>
          Second body
          <select
            value={b}
            onChange={(e) => {
              reset()
              if (e.target.value === a) first(b)
              second(e.target.value)
            }}
          >
            {options}
          </select>
        </label>
        <label>
          Minimum gap (mm)
          <input
            type="text"
            spellCheck={false}
            maxLength={100}
            value={raw}
            aria-invalid={!valid}
            onChange={(e) => {
              reset()
              input(e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                run()
              }
            }}
          />
        </label>
        {!valid ? (
          <p className="trial-failed">Enter a gap from 0 to 10,000 mm.</p>
        ) : (
          <p>Use your own target. The starting value is an example.</p>
        )}
        {error && (
          <p className="trial-failed" role="alert">
            {error}
          </p>
        )}
        {running ? (
          <button className="soft study-run" onClick={reset}>
            Cancel fit check
          </button>
        ) : check ? (
          <button className="soft study-run" onClick={reset}>
            Clear fit results
          </button>
        ) : (
          <button className="soft study-run" onClick={run} disabled={disabled || !valid || a === b}>
            Measure every option
          </button>
        )}
        <div role="status" aria-live="polite">
          {running && (
            <p className="fit-progress">
              <LoaderCircle size={15} />
              {at < 0 ? 'Preparing solids…' : at === 0 ? 'Checking original…' : 'Checking option ' + at + '…'}
            </p>
          )}
          {check && (
            <p>
              <strong>
                {good} of {total} clear the target.
              </strong>{' '}
              {checked < total ? total - checked + ' unresolved. ' : ''}Contact means the parts touch. An
              overlap is measured in mm³. Results are in the chart and CSV.
            </p>
          )}
        </div>
      </div>
    </details>
  )
}
