import { useEffect, useRef, useState } from 'react'
import {
  Check,
  CheckCheck,
  ChevronRight,
  Download,
  Focus,
  Maximize,
  ScanSearch,
  TriangleAlert,
  X,
} from 'lucide-react'
import type { FitView } from './fitPreview'
import type { Clash, Report } from './interference'
import { fitCSV, fitLabels, fitValue, tableOf } from './fitReport'
import { inspectFit, foreground } from './edgeClient'
import { exportGroup } from './print'
import { ed } from './store'
import { NumberBox, Choice } from './Fields'
import './fit.css'

function show(current?: Clash, display: FitView['display'] = 'pair', zoom = true) {
  if (!ed.fitCheck) return
  ed.fitCheck = { ...ed.fitCheck, current, display }
  ed.notify()
  if (zoom) {
    if (display === 'whole' || !current) ed.stage?.fit()
    else ed.stage?.fitStudy(display === 'common')
  }
}
export function FitTag({ view }: { view: FitView }) {
  const c = view.current
  if (!c) return null
  return (
    <div className={'fit-tag floating ' + c.kind}>
      <span>
        <i />
        {fitLabels[c.kind]} <strong>{fitValue(c)}</strong>
      </span>
      <small>
        <b>{ed.fs.find((f) => f.id === c.a)?.name || c.a}</b>
        <span> · </span>
        <b>{ed.fs.find((f) => f.id === c.b)?.name || c.b}</b>
      </small>
    </div>
  )
}
export function FitPanel({ view, save }: { view: FitView; save: (blob: Blob, name: string) => Promise<void> }) {
  const [picked, scope] = useState(view.selection.length > 1)
  const [clearance, set] = useState(0)
  const [report, update] = useState<Report>()
  const [status, notify] = useState('')
  const [error, warn] = useState('')
  const [index, filter] = useState(0)
  const task = useRef<AbortController | undefined>(undefined)
  const ids = picked ? view.selection : view.ids
  const changed = () => {
    task.current?.abort()
    update(undefined)
    warn('')
    show()
  }
  const inspect = async () => {
    if (task.current) return
    const control = new AbortController()
    task.current = control
    notify('Preparing exact solids…')
    warn('')
    update(undefined)
    show(undefined, 'pair', false)
    try {
      const group = exportGroup(ed.doc, ids)
      const data = await inspectFit(group.features, group.combines, clearance, control.signal, (text) => {
        if (!control.signal.aborted) notify(text)
      })
      if (control.signal.aborted) return
      update(data)
      if (Math.abs(clearance - 0.25) < 0.0005) ed.recordLessonEvent('fit-0.25')
      const first = data.results[0]
      filter(first ? category(first) : 0)
      show(first)
    } catch (e) {
      if (!control.signal.aborted) warn(e instanceof Error ? e.message : 'Could not check this assembly.')
    } finally {
      if (task.current === control) {
        task.current = undefined
        notify('')
      }
    }
  }
  useEffect(() => {
    inspect()
    return () => {
      const ctrl = task.current
      task.current = undefined
      ctrl?.abort()
    }
  }, [])
  const names = report ? tableOf(report) : new Map<string, string>()
  const rows = report?.results || []
  const groups = ['Overlaps', 'Gaps', 'Contacts', 'Unresolved'].map((label, i) => ({
    label,
    items: rows.filter((c) => category(c) === i),
  }))
  const titles = groups.map((g) => g.label)
  const list = groups[index].items
  const strong = rows.filter((x) => x.kind === 'overlap').length
  const trace = groups[0].items.length - strong
  const unknown = groups[3].items.length
  const gaps = rows.filter((x) => x.kind === 'gap').length
  const c = view.current
  const label = (id: string) => names.get(id) || id
  const title = strong
    ? strong + (strong === 1 ? ' overlap' : ' overlaps')
    : trace
      ? trace + (trace === 1 ? ' trace overlap' : ' trace overlaps')
      : unknown
        ? 'Incomplete check'
        : gaps
          ? 'Clearance too small'
          : 'No interference'
  const download = async () => {
    if (!report) return
    try {
      await save(
        fitCSV(report, ed.doc.name, picked ? 'Selected bodies' : 'Visible bodies'),
        ed.doc.name.replace(/[^\p{L}\p{N}_ .-]/gu, '_') + ' - fit report.csv',
      )
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Could not export the report.')
    }
  }
  return (
    <section className="loft-panel fit-panel" aria-label="Check interference">
      <div className="section-h">
        <ScanSearch />
        Interference
        <div className="spacer" />
        <button
          className="icon"
          title="Fit inspection"
          onClick={() =>
            view.display === 'whole' ? ed.stage?.fit() : ed.stage?.fitStudy(view.display === 'common')
          }
        >
          <Maximize />
        </button>
        <button className="icon" title="Close inspection" onClick={() => ed.finishFit()}>
          <X />
        </button>
      </div>
      <div className="loft-scroll">
        <div className="fit-settings">
          <div className="fit-setting">
            <span>Check</span>
            {view.selection.length > 1 && view.selection.length !== view.ids.length ? (
              <Choice
                label="Inspect bodies"
                value={picked ? 'picked' : 'visible'}
                opts={{
                  picked: view.selection.length + ' selected bodies',
                  visible: view.ids.length + ' visible bodies',
                }}
                onChange={(value) => {
                  scope(value === 'picked')
                  changed()
                }}
              />
            ) : (
              <strong>{ids.length} visible bodies</strong>
            )}
          </div>
          <div className="fit-setting">
            <span>Min. clearance</span>
            <NumberBox
              label="Minimum clearance"
              min={0}
              max={10000}
              value={clearance}
              onChange={(n) => {
                set(n)
                changed()
              }}
            />
          </div>
        </div>
        {status ? (
          <div className="fit-working" role="status">
            <span className="fit-busy" />
            {status}
          </div>
        ) : report ? (
          <div className="fit-report" data-ready="true">
            <div
              className={'fit-summary ' + (strong ? 'overlap' : trace || unknown || gaps ? 'trace' : 'clear')}
            >
              {strong || trace || unknown || gaps ? <TriangleAlert size={19} /> : <CheckCheck size={19} />}
              <div>
                <strong>{title}</strong>
                <span>
                  {report.total} {report.total === 1 ? 'pair' : 'pairs'} checked · {report.bodies.length} bodies
                </span>
              </div>
            </div>
            {rows.length > 0 && (
              <>
                {groups.filter((g) => g.items.length).length > 1 && (
                  <div className="fit-types">
                    {groups.map(
                      ({ label, items }, k) =>
                        items.length > 0 && (
                          <button
                            aria-pressed={k === index}
                            key={k}
                            onClick={() => {
                              filter(k)
                              show(items[0])
                            }}
                          >
                            {label} <b>{items.length}</b>
                          </button>
                        ),
                    )}
                  </div>
                )}
                {c && (
                  <>
                    <div className="fit-detail" data-kind={c.kind}>
                      <div className="fit-feature fit-a">
                        <i />
                        {label(c.a)}
                      </div>
                      <div className="fit-feature fit-b">
                        <i />
                        {label(c.b)}
                      </div>
                      <div className="fit-result">
                        {fitLabels[c.kind]}
                        <strong>{fitValue(c)}</strong>
                      </div>
                      {c.kind === 'trace' && (
                        <p>
                          This overlap is extremely thin. Check the seating surfaces and modeling precision.
                        </p>
                      )}
                      {c.kind === 'unknown' && (
                        <p>
                          The geometry engine could not resolve this pair. Inspect each part before relying on
                          this result.
                        </p>
                      )}
                      {c.kind === 'contact' && <p>The surfaces meet without shared solid volume.</p>}
                      {c.kind === 'gap' && <p>The shortest gap is below {clearance} mm.</p>}
                      {c.volume !== undefined && (
                        <p>
                          {c.overlap
                            ? 'Red shows the shared material.'
                            : 'The common volume is measured. Its preview is unavailable.'}
                        </p>
                      )}
                    </div>
                    <div className="tabs fit-views">
                      <button
                        className={view.display === 'pair' ? 'on' : ''}
                        aria-pressed={view.display === 'pair'}
                        onClick={() => show(c)}
                      >
                        Pair
                      </button>
                      {c.overlap && (
                        <button
                          className={view.display === 'common' ? 'on' : ''}
                          aria-pressed={view.display === 'common'}
                          onClick={() => show(c, 'common')}
                        >
                          Overlap
                        </button>
                      )}
                      <button
                        className={view.display === 'whole' ? 'on' : ''}
                        aria-pressed={view.display === 'whole'}
                        onClick={() => show(c, 'whole')}
                      >
                        Assembly
                      </button>
                    </div>
                  </>
                )}
                {c && (
                  <button
                    className="soft wide use-fit"
                    onClick={() => {
                      const ids = [c.a, c.b]
                      ed.fitCheck = undefined
                      ed.setBatch(ids)
                      ed.stage?.focusSelection()
                    }}
                  >
                    Select pair for editing
                  </button>
                )}
                {list.length > 1 && (
                  <div className="fit-pairs" aria-label={titles[index]}>
                    {list.map((item, i) => (
                      <button key={i} aria-pressed={c === item} onClick={() => show(item)}>
                        <span>
                          {label(item.a)}
                          <br />
                          {label(item.b)}
                        </span>
                        <strong>{fitValue(item)}</strong>
                        <ChevronRight size={14} />
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
            {!rows.length && (
              <p>
                All bodies are separate
                {clearance > 0 ? ' and meet your minimum gap of ' + clearance + ' mm' : ''}.
              </p>
            )}
            {!!unknown && index !== 3 && (
              <p className="fit-warning">
                {unknown} {unknown === 1 ? 'pair' : 'pairs'} could not be measured. Open Unresolved for details.
              </p>
            )}
            <p>
              Touching faces count as contacts. The check uses the original solid surfaces. It leaves your
              design unchanged.
            </p>
          </div>
        ) : (
          <p>Set the minimum clearance to flag close gaps. Zero checks for overlaps and contact.</p>
        )}
        {error && (
          <p role="alert" className="fit-warning">
            {error}
          </p>
        )}
      </div>
      <div className="loft-apply">
        {status ? (
          <button className="soft wide" onClick={() => task.current?.abort()} disabled={status === foreground}>
            Cancel check
          </button>
        ) : report ? (
          <>
            <button
              className="soft"
              aria-label="Export fit report"
              title="Export results and summary as CSV"
              onClick={download}
            >
              <Download size={16} /> CSV
            </button>
            {c && (
              <button className="soft" title="Zoom to result" onClick={() => ed.stage?.fitStudy(true)}>
                <Focus size={16} />
              </button>
            )}
            <button className="primary" onClick={() => ed.finishFit()}>
              <Check size={16} /> Done
            </button>
          </>
        ) : (
          <button className="primary wide" onClick={inspect}>
            Check fit
          </button>
        )}
      </div>
    </section>
  )
}
function category(c: Clash) {
  return c.kind === 'unknown' ? 3 : c.kind === 'contact' ? 2 : c.kind === 'gap' || c.kind === 'clear' ? 1 : 0
}
