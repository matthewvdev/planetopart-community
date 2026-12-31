import { useRef, useState } from 'react'
import { Check, ChevronDown, Eye, EyeOff, Layers, Plus, Trash2 } from 'lucide-react'
import type { StrokeHistory } from './brush'
import { layerStrength, maxLayers, selectLayer, type LayerEdit } from './layers'
import './layers.css'

export function SculptLayers({
  history,
  exportSurface,
  disabled,
  change,
  fail,
}: {
  history: StrokeHistory
  exportSurface: () => void
  disabled: boolean
  change: (commit: boolean) => void
  fail: (text: string) => void
}) {
  const drag = useRef(false)
  const [bake, ask] = useState(false)
  const { surface } = history
  const rows = surface.layers?.items || []
  const index = surface.layers?.active ?? -1
  const row = rows[index]
  const commit = (edit: LayerEdit, preview = false) => {
    if (history.active && !drag.current) return
    try {
      ask(false)
      const changed = history.layer(edit, preview)
      change(!preview && changed)
    } catch (error) {
      change(false)
      fail(error instanceof Error ? error.message : 'Try another layer.')
    }
  }
  const finish = () => {
    if (!drag.current) return
    drag.current = false
    change(history.commit())
  }
  const choose = (i: number) => {
    if (history.active) return
    ask(false)
    if (selectLayer(surface, i)) change(false)
  }
  return (
    <details className="sculpt-layers">
      <summary>
        <Layers size={16} />
        Layers <span>{rows.length ? rows.length + ' / ' + maxLayers : 'Keep edits separate'}</span>
        <ChevronDown size={15} />
      </summary>
      <div className="layer-list" aria-label="Sculpt layers" role="group">
        {rows.map((item, i) => (
          <div key={i} className="layer-row" data-active={i === index}>
            <button
              aria-label={(item.visible ? 'Hide ' : 'Show ') + item.name}
              title={item.visible ? 'Hide layer' : 'Show layer'}
              onClick={() => commit({ kind: 'visibility', index: i })}
            >
              {item.visible ? <Eye size={17} /> : <EyeOff size={17} />}
            </button>
            <button
              aria-pressed={i === index}
              aria-label={'Select layer ' + (i + 1) + ' ' + item.name}
              onClick={() => choose(i)}
            >
              <span>{item.name}</span>
              <small>{item.visible ? item.amount + '%' : 'Hidden'}</small>
            </button>
          </div>
        ))}
      </div>
      {row && (
        <div className="layer-controls">
          <div>
            <input
              type="text"
              aria-label="Layer name"
              key={index + '-' + row.name}
              maxLength={40}
              defaultValue={row.name}
              autoComplete="off"
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
                if (e.key === 'Escape') {
                  e.preventDefault()
                  e.currentTarget.value = row.name
                  e.currentTarget.blur()
                }
              }}
              onBlur={(e) => {
                const el = e.currentTarget
                if (el.value.trim() !== row.name) commit({ kind: 'rename', index, name: el.value })
                el.value = row.name
              }}
            />
            <button
              title="Remove this layer"
              aria-label="Remove layer"
              onClick={() => commit({ kind: 'remove', index })}
            >
              <Trash2 size={16} />
            </button>
          </div>
          <label className="sculpt-slider">
            Layer
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              aria-label="Layer strength"
              value={row.amount}
              disabled={!row.visible}
              onPointerDown={(e) => {
                if (e.button === 0 && !history.active) {
                  drag.current = true
                  e.currentTarget.setPointerCapture(e.pointerId)
                }
              }}
              onPointerUp={finish}
              onPointerCancel={finish}
              onLostPointerCapture={finish}
              onBlur={finish}
              onChange={(e) => commit({ kind: 'amount', index, amount: +e.target.value }, drag.current)}
            />
            <output>{row.amount}%</output>
          </label>
        </div>
      )}
      <div className="layer-actions">
        <button disabled={rows.length >= maxLayers} onClick={() => commit({ kind: 'add' })}>
          <Plus size={15} />
          Add layer
        </button>
        {!!rows.length && (
          <button aria-expanded={bake} onClick={() => ask(!bake)}>
            Bake visible
          </button>
        )}
      </div>
      {bake ? (
        <section>
          <p>
            Keep the visible shape as the base and clear all layers, including hidden ones. Undo works until you
            leave Sculpt or refine the surface.
          </p>
          <div className="layer-actions">
            <button onClick={() => ask(false)}>Cancel</button>
            <button onClick={() => commit({ kind: 'bake' })}>
              <Check size={15} />
              Bake shape
            </button>
          </div>
        </section>
      ) : (
        <p>
          {!row
            ? 'Your next brush stroke starts a new layer. Earlier edits stay separate.'
            : !layerStrength(surface)
              ? 'Show this layer and raise its strength, or add one to keep sculpting.'
              : 'Brush on the selected layer. Lower its strength to soften the change. Save a .planetopart file to keep the layers.'}
        </p>
      )}
      <div className="layer-export">
        <strong>Continue in Blender or Nomad</strong>
        <p id="layer-disclosure">
          Export this surface before CAD cuts. All layers, including hidden edits, become shape keys. Other
          bodies stay out of the file.
        </p>
        <div className="layer-actions">
          <button aria-describedby="layer-disclosure" disabled={disabled} onClick={exportSurface}>
            Save sculpt GLB
          </button>
        </div>
      </div>
    </details>
  )
}
