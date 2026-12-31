import { useMemo, useState } from 'react'
import { Check, ChevronLeft, Download, FileText, Trash2, X } from 'lucide-react'
import { ed } from './store'
import { Choice } from './Fields'
import { buildSolids } from './kernel'
import { expand, round } from './model'
import { solidChoices, solidExport } from './print'
import { allViews } from './orthographic'
import {
  sheetDefaults,
  makeSheet,
  ratios,
  ratioLabel,
  pickView,
  fromPaper,
  snapDimension,
  markValue,
  diameter,
  type SheetOptions,
  type Mark,
  type SavedSheet,
  validSheets,
} from './sheet'
import { PaperPreview, type Pending } from './PaperPreview'
import type { Pt } from './sketchTools'
import { latin } from './vectorPage'
import './sheet.css'
const axes = { x: 'Horizontal', y: 'Vertical', aligned: 'Aligned', diameter: 'Diameter' } as const
export function SheetPanel({ save }: { save: (blob: Blob, name: string) => Promise<void> }) {
  const bodies = useMemo(() => solidChoices(ed.doc), [])
  const [scope, select] = useState(ed.sheetScope || '')
  const [saved, keep] = useState<SavedSheet[]>(ed.doc.sheets || [])
  const active = saved.find((s) => s.scope === scope)
  const title = bodies.find((f) => f.id === scope)?.name || ed.doc.name
  const o = useMemo(() => active?.options || sheetDefaults(title), [active, title])
  const dims = useMemo(() => active?.marks || [], [active])
  const [busy, working] = useState('')
  const [warning, warn] = useState('')
  const [tab, panel] = useState<'paper' | 'measures'>('paper')
  const [mode, choose] = useState<Mark['axis']>('x')
  const [pending, point] = useState<Pending>()
  const [message, hint] = useState('')
  const geom = useMemo(() => {
    try {
      const { features, combines } = solidExport(ed.doc, scope)
      const meshes = buildSolids(expand(features), combines)
      return { views: allViews(meshes) }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [scope])
  const sheet = useMemo(() => {
    if (!geom.views) return
    try {
      const result = makeSheet(geom.views, o, dims)
      return { ...result, svg: result.page.svg() }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [geom, o, dims])
  const error = geom.error || sheet?.error
  const rendered = sheet && 'page' in sheet && sheet.page ? sheet : undefined
  const update = (patch: Partial<SheetOptions>, marks = dims) => {
    warn('')
    keep([...saved.filter((s) => s.scope !== scope), { options: { ...o, ...patch }, marks, scope }])
  }
  const clear = () => {
    point(undefined)
    hint('')
  }
  const pick = (q: Pt, tol: number) => {
    if (!rendered || tab !== 'measures') return
    if (dims.length >= 100) return hint('Remove a dimension to stay within 100.')
    const v = pickView(rendered.items, q)
    if (!v || (pending && pending.view !== v.name)) return hint('Use the same top, front or right view.')
    const p = fromPaper(v, q)
    if (mode === 'diameter') {
      const found = diameter(v, p, tol / v.scale)
      if (!found) return hint('Zoom in and tap a rim with both sides shown.')
      update({}, [...dims, found])
      clear()
      return
    }
    if (pending?.b) {
      const mark = { view: v.name, a: pending.a, b: pending.b, axis: mode, pos: p }
      update({}, [...dims, mark])
      clear()
      return
    }
    const snap = snapDimension(v, p, tol / v.scale, o.hidden)
    if (!snap) return hint('Tap closer to an endpoint or center.')
    if (!pending) {
      point({ view: v.name, a: snap })
      hint('')
      return
    }
    if (markValue({ view: v.name, a: pending.a, b: snap, pos: p, axis: mode }) < 0.0001)
      return hint('Pick a point farther away on this axis.')
    point({ ...pending, b: snap })
    hint('')
  }
  const help =
    tab === 'paper'
      ? 'Pinch or scroll to zoom. Drag to pan.'
      : mode === 'diameter'
        ? 'Tap a circular rim.'
        : pending?.b
          ? 'Tap to position the dimension.'
          : pending
            ? 'Pick another point in this view.'
            : 'Tap an endpoint or a circle center.'
  const store = () => {
    if (!validSheets(saved)) {
      warn('Check the title, dimensions and number of saved sheets.')
      return
    }
    if (!error && saved !== ed.doc.sheets && saved.length) ed.update({ sheets: saved })
    ed.show(null)
  }
  const validText = [o.title, o.note, o.number, o.revision].every(latin)
  const write = async (format: 'svg' | 'pdf') => {
    if (!rendered || busy) return
    working(format)
    try {
      const blob =
        format === 'pdf'
          ? rendered.page!.pdf()
          : new Blob([rendered.svg!], { type: 'image/svg+xml;charset=utf-8' })
      const file = (o.title || 'Drawing').replace(/[^\p{L}\p{N}_ .-]/gu, '_').trim()
      await save(blob, file + ' - Sheet.' + format)
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Could not export sheet.')
    } finally {
      working('')
    }
  }
  const edit = (key: 'title' | 'number' | 'note' | 'revision', label: string, n: number) => (
    <label className="sheet-field">
      {label}
      <input
        type="text"
        aria-label={label}
        maxLength={n}
        value={o[key]}
        onChange={(e) => update({ [key]: e.target.value })}
      />
    </label>
  )
  return (
    <div role="dialog" aria-label="Drawing sheet" className="sheet-workspace">
      <div className="sheet-top">
        <button title="Back to export" onClick={() => ed.show('export')}>
          <ChevronLeft size={20} />
        </button>
        <FileText size={18} />
        <strong>Drawing sheet</strong>
        <span className="spacer" />
        <button title="Close sheet without saving" onClick={() => ed.show(null)}>
          <X size={19} />
        </button>
        <button className="primary" disabled={!!error} onClick={store}>
          <Check size={17} /> Done
        </button>
      </div>
      {rendered ? (
        <PaperPreview
          width={rendered.w!}
          height={rendered.h!}
          svg={rendered.svg!}
          items={rendered.items!}
          pending={pending}
          active={tab === 'measures'}
          pick={pick}
          hint={message || help}
        />
      ) : (
        <div className="paper-empty" role="alert">
          {error}
        </div>
      )}
      <section className="sheet-side">
        <div className="tabs sheet-tabs">
          <button
            className={tab === 'paper' ? 'on' : ''}
            onClick={() => {
              panel('paper')
              clear()
            }}
          >
            Layout
          </button>
          <button className={tab === 'measures' ? 'on' : ''} onClick={() => panel('measures')}>
            Dimensions
          </button>
        </div>
        <div className="sheet-scroll">
          {tab === 'paper' ? (
            <>
              {bodies.length > 1 && (
                <div className="sheet-field">
                  Model
                  <Choice
                    label="Sheet body"
                    value={scope}
                    opts={{
                      '': 'All visible bodies',
                      ...Object.fromEntries(bodies.map((a, i) => [a.id, i + 1 + ' · ' + a.name])),
                    }}
                    onChange={(key) => {
                      select(key)
                      clear()
                      warn('')
                    }}
                  />
                </div>
              )}
              <div className="sheet-pair">
                <div className="sheet-field">
                  Paper
                  <Choice
                    label="Paper size"
                    value={o.paper}
                    opts={{ A4: 'A4', A3: 'A3', Letter: 'US Letter' }}
                    onChange={(paper) => update({ paper })}
                  />
                </div>
                <div className="sheet-field">
                  Units
                  <Choice
                    label="Sheet units"
                    value={o.unit}
                    opts={{ mm: 'Millimeters', in: 'Inches' }}
                    onChange={(unit) => update({ unit })}
                  />
                </div>
              </div>
              <div className="sheet-field">
                Scale
                <Choice
                  label="Sheet scale"
                  value={String(o.scale)}
                  opts={{
                    '0': 'Auto' + (rendered ? ' · ' + ratioLabel(rendered.k!) : ''),
                    ...Object.fromEntries(ratios.map((n) => [String(n), ratioLabel(n)])),
                  }}
                  onChange={(n) => update({ scale: +n })}
                />
              </div>
              <div className="sheet-checks">
                {(['hidden', 'centers', 'dimensions'] as const).map((key, i) => (
                  <label key={key}>
                    <input type="checkbox" checked={o[key]} onChange={() => update({ [key]: !o[key] })} />
                    {['Hidden lines', 'Center marks', 'Overall dimensions'][i]}
                  </label>
                ))}
              </div>
              {edit('title', 'Drawing title', 80)}
              <div className="sheet-pair">
                {edit('number', 'Drawing number', 30)}
                {edit('revision', 'Revision', 12)}
              </div>
              {edit('note', 'Note', 100)}
              <p>
                Third-angle views from the visible mesh. Check critical sizes on the model. Print at actual
                size. Done saves this layout in the project.
              </p>
            </>
          ) : (
            <>
              <div className="sheet-field">
                Add dimension
                <Choice
                  label="Dimension type"
                  value={mode}
                  opts={axes}
                  onChange={(axis) => {
                    choose(axis)
                    clear()
                  }}
                />
              </div>
              {pending && (
                <button className="soft wide" onClick={clear}>
                  Cancel placement
                </button>
              )}
              {!dims.length && (
                <p>
                  Zoom in for close picks. Tap two corners or centers, then tap to place the dimension. Diameter
                  needs one tap on a rim. The isometric view is for reference.
                </p>
              )}
              {dims.map((m, i) => (
                <div className="sheet-mark" key={i}>
                  <span>
                    {m.view} · {axes[m.axis]}
                  </span>
                  <strong>
                    {rendered?.live?.includes(m)
                      ? round(markValue(m) / (o.unit === 'mm' ? 1 : 25.4)) + ' ' + o.unit
                      : rendered?.suppressed?.includes(m)
                        ? 'Hidden'
                        : 'Stale'}
                  </strong>
                  <button
                    className="icon"
                    title={'Remove dimension ' + (i + 1)}
                    onClick={() =>
                      update(
                        {},
                        dims.filter((_, j) => i !== j),
                      )
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
              <p>
                Added dimensions refer to the picked locations. If an edit removes an endpoint, its label is
                omitted. Pick again for stale labels. Turn on Hidden lines to restore hidden labels.
              </p>
            </>
          )}
        </div>
        <div className="sheet-save">
          {rendered && rendered.suppressed!.length > 0 && (
            <p role="status">Hidden dimensions omitted. Turn on Hidden lines to restore them.</p>
          )}
          {rendered && rendered.live!.length + rendered.suppressed!.length !== dims.length && (
            <p role="alert">Stale dimensions omitted. Review Dimensions.</p>
          )}
          {!validText && <p role="alert">Use SVG for characters outside the PDF font.</p>}
          {warning && <p role="alert">{warning}</p>}
          <div className="sheet-pair">
            <button className="soft" disabled={!rendered || !!busy} onClick={() => write('svg')}>
              <Download size={17} /> SVG
            </button>
            <button
              className="primary"
              disabled={!rendered || !!busy || !validText}
              onClick={() => write('pdf')}
            >
              <Download size={17} /> PDF
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
