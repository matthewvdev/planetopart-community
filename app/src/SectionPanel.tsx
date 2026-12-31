import { useState } from 'react'
import { SplitSquareHorizontal as Split } from 'lucide-react'
import { splitView, inspectView, type SplitView } from './section'
import { splitBody, problem, isMeshOnly } from './split'
import { solidHistory } from './edgeFinish'
import { ArrowLeftRight, Download, Maximize, Scan, Slice, VectorSquare, X } from 'lucide-react'
import { ed } from './store'
import { Choice, NumberBox } from './Fields'
import { faceName, sectionDXF, traceSection, type SectionView } from './section'
import { round } from './model'

export function SectionPanel({
  view,
  save,
}: {
  view: SectionView
  save: (blob: Blob, name: string) => Promise<void>
}) {
  const { axis, bounds, offset, split } = view
  const [busy, working] = useState(false)
  const [error, warn] = useState('')
  const owner = split && ed.fs.find((f) => f.id === split.id)
  const meshOnly = owner && isMeshOnly(solidHistory(ed.doc, owner).features)
  const meshes = ed.stage?.meshes || []
  const pending = ed.stage?.lastSection !== view
  const min = bounds.min[axis],
    max = bounds.max[axis]
  const area = meshes.reduce((a, m) => a + (m.section?.area || 0), 0)
  const volume = meshes.reduce((a, m) => a + m.volume, 0)
  const empty = !!ed.visibleError || pending || !area
  const issue = split && !pending && problem(view, meshes)
  const change = (patch: Partial<SectionView>, face = false) => {
    warn('')
    ed.section = { ...view, ...patch }
    ed.notify()
    if (face) ed.stage?.orient(faceName(ed.section))
  }
  function adjust(patch: Partial<SplitView>) {
    if (split) change({ split: { ...split, ...patch } })
  }
  async function commit() {
    const doc = ed.doc
    if (busy || pending || issue) return
    working(true)
    try {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      if (ed.section !== view || ed.doc !== doc) return
      const result = await splitBody(doc, view)
      if (ed.section !== view || ed.doc !== doc) return
      ed.use('select')
      ed.update(result)
      ed.stage?.fit()
    } catch (e) {
      warn((e as Error).message || 'Move the plane and try again.')
    } finally {
      working(false)
    }
  }
  function trace() {
    try {
      const profiles = traceSection(meshes, view, ed.fs.length)
      ed.use('select')
      ed.update({ features: [...ed.fs, ...profiles], selected: profiles[0].id })
      ed.startRegions(profiles[0].id)
    } catch (e) {
      ed.toast((e as Error).message)
    }
  }
  async function download() {
    try {
      await save(
        sectionDXF(meshes),
        ed.doc.name.replace(/[^\p{L}\p{N}_ .-]/gu, '_') + ' - ' + ['YZ', 'XZ', 'XY'][axis] + ' section.dxf',
      )
    } catch (e) {
      ed.toast((e as Error).message)
    }
  }
  return (
    <section className="loft-panel cut-panel" aria-label={split ? 'Split body' : 'Section view'}>
      <div className="section-h">
        {split ? (
          <>
            <Split /> Split body
          </>
        ) : (
          <>
            <Slice /> Section view
          </>
        )}
        <div className="spacer" />
        <button className="icon" title="Fit preview" onClick={() => ed.stage?.fit()}>
          <Maximize />
        </button>
        <button
          className="icon"
          title={split ? 'Cancel split' : 'Close section view'}
          onClick={() => ed.use('select')}
        >
          <X />
        </button>
      </div>
      <div className="loft-scroll" inert={busy}>
        {split && (
          <div className="loft-pick">
            <Choice
              label="Body to split"
              value={split.id}
              opts={Object.fromEntries(
                view.parts.map(({ id }) => [id, ed.fs.find((f) => f.id === id)?.name || id]),
              )}
              onChange={(id) => {
                change(splitView(view, id, true))
                ed.stage?.fit()
              }}
            />
          </div>
        )}
        <div className="tabs">
          {(['YZ', 'XZ', 'XY'] as const).map((p, i) => (
            <button
              key={p}
              className={i === axis ? 'on' : ''}
              aria-pressed={i === axis}
              onClick={() => {
                change({ axis: i as 0 | 1 | 2, offset: bounds.center[i], flip: false })
                ed.stage?.orient('home')
              }}
            >
              {p}
            </button>
          ))}
        </div>
        <div className="row cut-offset">
          <span>{'XYZ'[axis]} position</span>
          <NumberBox
            label="Section position"
            value={offset}
            min={min}
            max={max}
            onChange={(offset) => change({ offset })}
          />
        </div>
        <input
          className="section-slider"
          aria-label="Slide section"
          type="range"
          min={min}
          max={max}
          step="any"
          value={offset}
          onChange={(e) => change({ offset: +e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Escape') ed.use('select')
          }}
        />
        <div className="cut-actions">
          <button className="soft" onClick={() => change({ flip: !view.flip }, true)}>
            <ArrowLeftRight size={16} /> Flip side
          </button>
          <button className="soft" onClick={() => ed.stage?.orient(faceName(view))}>
            <Scan size={16} /> Face plane
          </button>
        </div>
        {split ? (
          <div className="split-details">
            <div className="tabs">
              <button
                aria-pressed={split.both}
                className={split.both ? 'on' : ''}
                onClick={() => adjust({ both: true })}
              >
                Keep both
              </button>
              <button
                aria-pressed={!split.both}
                className={!split.both ? 'on' : ''}
                onClick={() => adjust({ both: false })}
              >
                Keep shown side
              </button>
            </div>
            {split.both && (
              <>
                <div className="row cut-offset">
                  Separation
                  <NumberBox
                    label="Separation"
                    value={split.gap}
                    min={0}
                    onChange={(gap) => {
                      adjust({ gap })
                      ed.stage?.fit()
                    }}
                  />
                </div>
                {split.gap === 0 && (
                  <label>
                    <input
                      type="checkbox"
                      checked={split.spread}
                      onChange={(e) => adjust({ spread: e.target.checked })}
                    />
                    Spread apart in preview only
                  </label>
                )}
              </>
            )}
            <dl className="section-values">
              <dt>Cut area</dt>
              <dd>{pending ? '…' : round(meshes[0]?.section?.area || 0) + ' mm²'}</dd>
              {meshes.map((m, i) => (
                <div className="split-volume" key={i}>
                  <dt>{i ? 'Other' : 'Shown'} volume</dt>
                  <dd>{pending ? '…' : round(m.volume / 1000) + ' cm³'}</dd>
                </div>
              ))}
            </dl>
            <p>
              {split.both ? 'Creates two independent bodies.' : 'Creates one trimmed body.'} The originals stay
              hidden in Items.{' '}
              {meshOnly
                ? 'This model contains a mesh. Use STL for export.'
                : 'The new bodies retain STEP surfaces.'}
            </p>
          </div>
        ) : (
          <>
            <button className="soft wide split-open" onClick={() => ed.startSplit()}>
              <Split size={16} />
              Split body
            </button>
            <dl className="section-values">
              <dt>Cut area</dt>
              <dd>{pending ? '…' : round(area) + ' mm²'}</dd>
              <dt>Visible volume</dt>
              <dd>{pending ? '…' : round(volume / 1000) + ' cm³'}</dd>
            </dl>
            <p>
              Slide the plane to inspect the inside. The hatched surface shows the cut. Overlapping bodies are
              measured separately.
            </p>
            <p>
              Save the outlines as a DXF or make independent sketches for Regions. Curves use short straight
              segments.
            </p>
          </>
        )}
      </div>
      {split ? (
        <>
          {(issue || error) && (
            <p className="hole-error" role="alert">
              {error || issue}
            </p>
          )}
          <div className="loft-apply cut-actions">
            <button
              className="soft"
              disabled={busy}
              onClick={() => {
                change(inspectView(view))
                ed.stage?.fit()
              }}
            >
              Section
            </button>
            <button className="primary" disabled={pending || !!issue || busy} onClick={commit}>
              {busy ? 'Splitting…' : split.both ? 'Create 2 bodies' : 'Trim body'}
            </button>
          </div>
        </>
      ) : (
        <div className="loft-apply cut-actions">
          <button disabled={empty} className="soft" onClick={download}>
            <Download size={16} /> DXF
          </button>
          <button disabled={empty} className="primary" onClick={trace}>
            <VectorSquare size={16} /> Trace sketches
          </button>
        </div>
      )}
    </section>
  )
}
