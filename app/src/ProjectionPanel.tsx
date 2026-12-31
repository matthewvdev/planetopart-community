import { useState } from 'react'
import { ed } from './store'
import { Choice } from './Fields'
import { traceBody } from './projection'
import { LIMIT, names } from './pathTypes'
import type { PathUI } from './pathUI'
import { add } from './sketch'
import { ScanLine } from 'lucide-react'

export function ProjectionPanel({ ui }: { ui: PathUI }) {
  const bodies = ed.roots.filter((f) => f.h)
  const [source, setSource] = useState(ui.item.support || ed.sel?.body || '')
  const [slice, section] = useState(false),
    [arcs, fit] = useState(true),
    [guide, construction] = useState(false)
  const [error, warn] = useState('')
  if (!bodies.length) return null
  const id = bodies.find((f) => f.id === source)?.id || bodies[0].id
  const trace = () => {
    try {
      const { plane, level, curves } = ui.item
      const cs = traceBody(ed.doc, { id, plane, level, slice, arcs }, LIMIT - names(curves).size)
      const data = ui.data
      const result = add(data, cs, { rules: false })
      if (result === data) throw Error('This outline already exists or is too small.')
      ui.reset()
      if (ui.accept(result, guide)) {
        warn('')
        ui.choose('select')
        ed.toast(guide ? 'Construction guides added' : 'Projected curves added')
      }
    } catch (e) {
      warn(e instanceof Error ? e.message : 'The body could not be projected.')
    }
  }
  return (
    <details className="precision path-project">
      <summary>Project solid</summary>
      <Choice
        label="Projection source"
        value={id}
        opts={Object.fromEntries(bodies.map((f) => [f.id, f.name]))}
        onChange={(s) => {
          setSource(s)
          warn('')
        }}
      />
      <div className="tabs">
        <button
          className={!slice ? 'on' : ''}
          onClick={() => {
            section(false)
            warn('')
          }}
        >
          Silhouette
        </button>
        <button
          className={slice ? 'on' : ''}
          onClick={() => {
            section(true)
            warn('')
          }}
        >
          At plane
        </button>
      </div>
      <p>
        {slice ? 'Trace a slice at the sketch offset.' : 'Copy the outer shape and through openings.'} These
        curves stay independent of the source.
      </p>
      <div className="path-flags">
        <label>
          <input type="checkbox" checked={arcs} onChange={() => fit(!arcs)} /> Fit arcs
        </label>
        <label>
          <input type="checkbox" checked={guide} onChange={() => construction(!guide)} /> Guides only
        </label>
      </div>
      {error && (
        <p role="alert" className="hole-error">
          {error}
        </p>
      )}
      <button className="soft" onClick={trace}>
        <ScanLine size={17} /> Project onto path
      </button>
    </details>
  )
}
