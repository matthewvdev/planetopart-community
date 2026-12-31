import { workshops } from '../workshops'
import { useEffect, useRef, useState } from 'react'
import { Download, FileInput, PackageOpen, ScanSearch } from 'lucide-react'
import { ed } from '../store'
import type { Drawing } from '../model'
import { visibleGeometry } from '../visibleGeometry'
import { Miniature } from '../Miniature'
import { exportProject } from '../files'
import { measurePrevious } from '../agent/reviewClient'
import { partsCSV, reviewPack, type Report } from './packet'
import {
  changesFrom,
  comparisonText,
  dimensions,
  limitsText,
  snapshot,
  titles,
  type Difference,
  type Snapshot,
} from './snapshot'
import './designReview.css'

const message = (e: unknown) => (e instanceof Error ? e.message : 'Could not prepare the report. Try again.')
const colors = (s: Snapshot) =>
  new Map(
    s.parts.map((p) => [
      p.id,
      p.color
        .slice(1)
        .match(/../g)!
        .map((n) => parseInt(n, 16)),
    ]),
  )
type Reference = { label: string; value: Snapshot }
function capture() {
  try {
    const doc = ed.doc
    // A section is a viewing aid. Do not report the volume of the sliced
    // display geometry or the rest of an isolated selection.
    const meshes = visibleGeometry(doc, ed.excluded)
    if (!meshes.length) throw Error('Show a solid body before preparing a review.')
    const current = snapshot(doc, meshes)
    return { doc, current, meshes, colors: colors(current) }
  } catch (error) {
    return { error: message(error) }
  }
}
function Changes({ list }: { list: Difference[] }) {
  return (
    <ul className="difference-list">
      {list.map((c, i) => (
        <li key={i}>
          <div>
            <b>{c.name}</b>
            <span data-kind={c.kind}>{titles[c.kind]}</span>
          </div>
          <p>{c.description}</p>
        </li>
      ))}
    </ul>
  )
}
export default function DesignReview({ save }: { save: (file: Blob, name: string) => Promise<void> }) {
  const [model] = useState(capture)
  const initial = ed.reviewOrigin
  const [reference, select] = useState<Reference | undefined>(() =>
    initial && !ed.excluded.size ? { label: 'Opened draft', value: initial } : undefined,
  )
  const [intent, describe] = useState(ed.reviewNotes.intent)
  const [ask, request] = useState(ed.reviewNotes.ask)
  const [project, attach] = useState(false)
  const [variables, include] = useState(false)
  const [busy, task] = useState('')
  const [issue, problem] = useState('')
  const [saved, status] = useState('')
  const preview = useRef<HTMLDivElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const [controller] = useState(() => new AbortController())
  useEffect(() => () => controller.abort(), [controller])
  if (!model.current)
    return (
      <p role="alert" className="error">
        {model.error}
      </p>
    )
  const { doc, current, meshes } = model
  const brief = workshops.find((w) => w.id === ed.handoff?.workshop?.id)
  const previous = ed.past.at(-1)
  const changes = reference ? changesFrom(reference.value, current) : undefined
  const count = current.parts.length
  const stem =
    doc.name
      .replace(/[^\p{L}\p{N}_ .-]/gu, '_')
      .slice(0, 66)
      .trim() || 'Model'
  async function compare(source: Drawing | File, label: string) {
    select(undefined)
    problem('')
    status('')
    task('Reading earlier design…')
    try {
      const value = await measurePrevious(source, controller.signal)
      select({ label: label || value.name, value })
    } catch (e) {
      problem(e instanceof SyntaxError ? 'Choose a valid .planetopart file.' : message(e))
    } finally {
      task('')
    }
  }
  const send = async (pack: boolean) => {
    task(pack ? 'Preparing review ZIP…' : 'Preparing parts…')
    problem('')
    status('')
    try {
      if (pack) {
        const image = preview.current?.querySelector('canvas')?.toDataURL('image/png') || ''
        const r: Report = {
          current,
          intent,
          ask,
          image,
          includeVariables: variables,
          comparison: reference && changes ? { name: reference.label, ...changes } : undefined,
        }
        const data = await reviewPack(r, project ? exportProject(doc) : undefined)
        if (controller.signal.aborted) return
        await save(data, stem + ' - review.zip')
        status('Review ZIP prepared. Open review.html in a browser to read or print it.')
      } else {
        await save(new Blob([partsCSV(current)], { type: 'text/csv;charset=utf-8' }), stem + ' - parts.csv')
        status('Parts list prepared. It contains the current visible bodies only.')
      }
    } catch (e) {
      problem(message(e))
    } finally {
      task('')
    }
  }
  return (
    <>
      <div className="design-review-main">
        <div className="design-review-top">
          <div ref={preview}>
            <Miniature meshes={meshes} label={current.name} width={620} height={420} colors={model.colors} />
          </div>
          <div>
            <h2>{current.name}</h2>
            <p>
              {count} visible {count === 1 ? 'body' : 'bodies'} · {dimensions(current.size)}
            </p>
            <p>Approximate volume {current.volume.toLocaleString('en-US')} mm³</p>
            {count > 1 && (
              <button className="check-fits" onClick={() => ed.inspectFit()}>
                <ScanSearch size={15} />
                Check interference
              </button>
            )}
          </div>
        </div>
        {brief && (
          <div className="workshop-tip">
            <b>{brief.title}</b>
            <p>{brief.explain}</p>
            <p>{brief.verify}</p>
            <p>
              <b>Try next</b> {brief.challenge}
            </p>
          </div>
        )}
        <details className="listed" open={count < 7}>
          <summary>Parts list · {count}</summary>
          {current.parts.map((b) => (
            <div className="listed-item" key={b.id}>
              <i style={{ backgroundColor: b.color }} />
              <div>
                <b>{b.name}</b>
                <small>
                  {b.type} · {b.count} {b.count === 1 ? 'feature' : 'features'}
                </small>
              </div>
              <div>
                <b>{dimensions(b.size)}</b>
                <small>≈ {b.volume.toLocaleString('en-US')} mm³</small>
              </div>
            </div>
          ))}
          <p>{limitsText}</p>
        </details>
        <section className="diff">
          <h3>Compare revisions</h3>
          <p>
            Choose a reference from this session or open an earlier .planetopart file. Only the current project
            can go in the ZIP.
          </p>
          <div className="diff-choose">
            {initial && (
              <button
                disabled={!!busy}
                aria-pressed={reference?.value === initial}
                onClick={() => select({ label: 'Opened draft', value: initial })}
              >
                Opened draft
              </button>
            )}
            {previous && (
              <button
                disabled={!!busy}
                aria-pressed={reference?.label === 'Before last edit'}
                onClick={() => compare(previous, 'Before last edit')}
              >
                Before last edit
              </button>
            )}
            <button disabled={!!busy} onClick={() => file.current?.click()}>
              <FileInput size={15} />
              Earlier file
            </button>
            <input
              hidden
              ref={file}
              type="file"
              aria-label="Compare a project file"
              accept=".planetopart"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void compare(f, '')
                e.target.value = ''
              }}
            />
            {reference && (
              <button
                disabled={!!busy}
                onClick={() => {
                  select(undefined)
                  problem('')
                }}
              >
                Clear comparison
              </button>
            )}
          </div>
          {reference && changes && (
            <>
              <strong>From {reference.label}</strong>
              <p className="diff-count" role="status">
                {changes.bodies.length} body {changes.bodies.length === 1 ? 'change' : 'changes'} ·{' '}
                {changes.variables.length} variable {changes.variables.length === 1 ? 'change' : 'changes'}
              </p>
              <Changes list={changes.bodies} />
              <Changes list={changes.variables} />
              <p className="diff-note">{comparisonText}</p>
            </>
          )}
        </section>
        <section className="review-notes">
          <h3>Prepare a review ZIP</h3>
          <p>
            Includes the parts CSV and a printable report with this view, measurements, notes and any body
            comparison. Notes stay here until you switch designs or reload.
          </p>
          <label>
            Design intent <span>Optional</span>
            <textarea
              rows={2}
              maxLength={1200}
              value={intent}
              placeholder="What should this part do?"
              onChange={(e) => describe((ed.reviewNotes.intent = e.target.value))}
            />
          </label>
          <label>
            Questions for review <span>Optional</span>
            <textarea
              rows={2}
              maxLength={1200}
              value={ask}
              placeholder="Which fit or dimension needs a second look?"
              onChange={(e) => request((ed.reviewNotes.ask = e.target.value))}
            />
          </label>
          {!!(current.variables.length || changes?.variables.length) && (
            <label className="report-include">
              <input type="checkbox" checked={variables} onChange={(e) => include(e.target.checked)} />
              Include named variables and formulas in the report
            </label>
          )}
          <label className="report-include">
            <input type="checkbox" checked={project} onChange={(e) => attach(e.target.checked)} />
            Include the full editable project
          </label>
          <p className={project ? 'project-alert' : ''}>
            {project
              ? 'The project includes hidden items, imported geometry, sketches, sheets and formulas. Share only with people authorized to see the complete file.'
              : 'The editable project stays out of the ZIP.'}
          </p>
        </section>
      </div>
      <div className="design-review-end">
        {issue ? (
          <p className="error" role="alert">
            {issue}
          </p>
        ) : (
          <p role="status">
            {busy || saved || (project ? 'Includes design.planetopart' : 'Report and parts list only')}
          </p>
        )}
        <button className="soft" disabled={!!busy} onClick={() => send(false)}>
          <Download size={16} />
          Parts CSV
        </button>
        <button className="primary" disabled={!!busy} onClick={() => send(true)}>
          <PackageOpen size={16} />
          Save review ZIP
        </button>
      </div>
    </>
  )
}
