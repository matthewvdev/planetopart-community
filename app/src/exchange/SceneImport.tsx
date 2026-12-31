import { useMemo, useRef, useState } from 'react'
import { AlertTriangle, ChevronRight } from 'lucide-react'
import { ReviewView } from '../agent/ReviewView'
import { base, type Drawing } from '../model'
import { placement, sceneDrawing, selectionBox, type ScenePreview } from './scene'
import '../agent/agent.css'
import './scene.css'

type Props = {
  scene: ScenePreview
  insert: boolean
  keepPosition: boolean
  close: () => void
  accept: (doc: Drawing, insert: boolean) => void
}
const lengthText = (value: number) => Number(value.toFixed(3)).toString()
const measure = (size: number[]) => size.map(lengthText).join(' × ') + ' mm'
const bodyLabel = (n: number) => (n === 1 ? '1 body' : n + ' bodies')
export default function SceneImport({ scene, insert, keepPosition, close, accept }: Props) {
  const usable = useMemo(() => scene.parts.filter((p) => !p.issue), [scene])
  const all = useMemo(() => new Set(usable.map((p) => p.id)), [usable])
  const [selected, pick] = useState(all)
  const [focus, highlight] = useState('')
  const [keep, place] = useState(keepPosition)
  const [layers, editable] = useState(true)
  const [input, write] = useState('')
  const [problem, report] = useState('')
  const [loading, prepare] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const choose = (next: Set<string>) => {
    pick(next)
    if (!next.has(focus)) highlight('')
    write('')
    report('')
  }
  const toggle = (id: string) => {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    choose(next)
  }
  const partNames = useMemo(() => new Map(scene.parts.map((p) => [p.id, p.name])), [scene])
  const parts = useMemo(() => usable.filter((p) => selected.has(p.id)), [selected, usable])
  const preview = useMemo(
    () => ({
      meshes: scene.meshes.filter((m) => selected.has(m.id)),
      doc: { features: parts.map((p) => ({ ...base, id: p.id, body: p.id, color: p.color, name: p.name })) },
      size: selectionBox(parts).size,
    }),
    [parts, scene, selected],
  )
  const mark = (id: string) => {
    highlight(id === focus ? '' : id)
    const item = list.current?.querySelector<HTMLElement>('[data-body="' + id + '"]')
    if (item && list.current)
      list.current.scrollTop = item.offsetTop - (list.current.clientHeight - item.offsetHeight) / 2
  }
  const options = {
    selected,
    keepPosition: keep,
    keepLayers: layers,
    length: input.trim() ? Number(input.trim().replace(',', '.')) : undefined,
  }
  let message = ''
  let size = preview.size
  try {
    size = placement(parts, options).size
  } catch (e) {
    message = (e as Error).message
  }
  const count = parts.reduce((n, p) => n + (p.layers?.items.length || 0), 0)
  const finish = async () => {
    if (loading || message) return
    prepare(true)
    report('')
    try {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      if (!root.current?.isConnected) return
      accept(sceneDrawing(scene, options), insert)
      close()
    } catch (e) {
      report(e instanceof Error ? e.message : 'Could not open this selection.')
      prepare(false)
    }
  }
  return (
    <div className="scene-content" ref={root}>
      <div className="scene-scroll">
        <h2>{scene.name}</h2>
        <p>
          Choose the parts to keep. Each closed object becomes a separate mesh. Save a project to continue
          editing offline.
        </p>
        <div className="scene-grid">
          <section className="scene-stage" aria-label="Selected objects">
            {parts.length ? (
              <ReviewView review={preview} selected={focus} choose={mark} />
            ) : (
              <div className="scene-placeholder">Choose a body to preview.</div>
            )}
            <div aria-live="polite" className="scene-dims">
              <b>{message ? 'Check size' : measure(size)}</b>
              {parts.length > 0 && (
                <span>
                  {focus ? partNames.get(focus) + ' highlighted' : bodyLabel(parts.length) + ' selected'}
                </span>
              )}
            </div>
            <p>Drag to rotate. Tap a body to identify it in the list.</p>
          </section>
          <section className="scene-options" aria-label="Import settings">
            <div className="scene-all">
              <strong>Bodies</strong>
              <button onClick={() => choose(all)}>All</button>
              <button onClick={() => choose(new Set())}>None</button>
            </div>
            <div className="scene-list" ref={list}>
              {scene.parts.map((p, i) => (
                <div key={p.id} data-body={p.id} data-active={p.id === focus}>
                  <label>
                    <input
                      type="checkbox"
                      disabled={!!p.issue}
                      checked={selected.has(p.id)}
                      onChange={() => toggle(p.id)}
                      aria-label={'Include ' + p.name}
                    />
                    <i style={{ backgroundColor: p.color }} />
                    <span>
                      {p.name}
                      <small>
                        {p.issue ||
                          (p.points.length / 9).toLocaleString() +
                            ' triangles' +
                            (p.layers ? ' · ' + p.layers.items.length + ' layers' : '')}
                      </small>
                    </span>
                  </label>
                  {!p.issue && usable.length > 1 && (
                    <button
                      aria-label={'Only ' + p.name + ' · ' + (i + 1)}
                      onClick={() => choose(new Set([p.id]))}
                    >
                      Only
                    </button>
                  )}
                </div>
              ))}
            </div>
            {usable.length < scene.parts.length && (
              <p className="scene-warning">
                <AlertTriangle size={15} />
                Only closed solids can be imported. Seal any open edges in the source app.
              </p>
            )}
            <div className="scene-label">
              <label htmlFor="scene-length">Longest side (mm)</label>
              <div>
                <input
                  id="scene-length"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  disabled={!selected.size}
                  maxLength={16}
                  value={input}
                  placeholder={parts.length ? lengthText(Math.max(...preview.size)) : '—'}
                  onChange={(ev) => {
                    write(ev.target.value)
                    report('')
                  }}
                />
                <button
                  disabled={!input}
                  onClick={() => {
                    write('')
                    report('')
                  }}
                >
                  Reset
                </button>
              </div>
            </div>
            <p>
              GLB uses meters. We convert to millimeters. Enter a size to scale the selected set together.
              Changing the selection resets this value.
            </p>
            <label className="scene-check">
              <input
                type="checkbox"
                checked={!keep}
                onChange={(ev) => {
                  place(!ev.target.checked)
                  report('')
                }}
              />
              Center on grid
            </label>
            {!!count && (
              <>
                <label className="scene-check">
                  <input
                    type="checkbox"
                    checked={layers}
                    onChange={(ev) => {
                      editable(ev.target.checked)
                      report('')
                    }}
                  />
                  Keep {count} editable sculpt {count === 1 ? 'layer' : 'layers'}
                </label>
                <p>
                  {layers
                    ? 'Change the shape keys later in Edit sculpt → Layers.'
                    : 'Import only the visible shape. Hidden layers will be left out.'}
                </p>
              </>
            )}
          </section>
        </div>
        {scene.notes.map((note) => (
          <p className="scene-note" key={note}>
            {note}
          </p>
        ))}
      </div>
      <div className="scene-bottom">
        {(problem || message) && (
          <p className="error" role="alert">
            {problem || message}
          </p>
        )}
        <div className="scene-actions">
          <button className="soft" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={!!message || loading} onClick={finish}>
            {loading ? 'Checking bodies…' : insert ? 'Insert ' + bodyLabel(parts.length) : 'Open editable copy'}
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    </div>
  )
}
