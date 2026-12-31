import { useEffect, useState } from 'react'
import { type RecoveredPlate, recoverPlate } from './plateRecovery'
import { pathData } from './artwork'
import { round } from './model'
import { ed } from './store'

export function PlatePanel() {
  const [result, setResult] = useState<RecoveredPlate | string>()
  const [edit, setEdit] = useState(true)
  const source = ed.doc
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        setResult(recoverPlate(source))
      } catch (e) {
        setResult((e as Error).message)
      }
    }, 25)
    return () => clearTimeout(timer)
  }, [source])
  if (!result) return <p role="status">Checking every surface of the plate…</p>
  if (typeof result === 'string')
    return (
      <>
        <p role="alert">{result}</p>
        <p className="art-hint">
          Your design is unchanged. To reuse just one outline, select a flat face and choose Trace face.
        </p>
        <div className="art-buttons">
          <button className="primary" onClick={() => ed.show(null)}>
            Back to design
          </button>
        </div>
      </>
    )
  const { metrics, thickness, loops, holes, copy } = result
  const { width, height, left, top } = metrics,
    margin = Math.max(width, height) * 0.08
  const sizes = new Set(holes.map((f) => round(f.w)))
  const count = holes.length
  const slots = loops.length - 1 - count
  const open = () => {
    if (source !== ed.doc) return ed.show(null)
    ed.open(copy)
    ed.stage?.fit()
    if (edit && count >= 2) ed.show('spacing')
    else ed.toast('Editable copy created')
  }
  return (
    <>
      <div className="art-intro">
        <strong>{copy.features[0].name}</strong>
        <small>{thickness} mm thick</small>
      </div>
      <div className="art-preview spacing-preview">
        <svg
          role="img"
          aria-label="Editable plate preview"
          viewBox={[left - margin, -top - margin, width + 2 * margin, height + 2 * margin].join(' ')}
        >
          <g transform="scale(1,-1)">
            <path
              d={loops.map((loop) => pathData(loop, true)).join(' ')}
              fill="#d9e6f7"
              stroke="#637faa"
              fillRule="evenodd"
              vectorEffect="non-scaling-stroke"
              strokeWidth="1.4"
            />
            {holes.map((f) => (
              <circle
                key={f.id}
                cx={f.x}
                cy={f.y}
                r={f.w / 2}
                fill="#fff"
                stroke="#125de6"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </g>
        </svg>
      </div>
      <div className="spacing-readout">
        <strong>
          {count} round {count === 1 ? 'hole' : 'holes'}
        </strong>
        {sizes.size === 1 ? (
          <span>Ø {round(holes[0].w)} mm</span>
        ) : (
          <span>
            Ø {Math.min(...sizes)} – {Math.max(...sizes)} mm
          </span>
        )}
        {slots > 0 && (
          <span>
            {slots} other {slots === 1 ? 'opening' : 'openings'}
          </span>
        )}
      </div>
      <p className="art-hint">
        Only this body will be copied. The original stays in My designs. Circles are estimated from the mesh triangles.
        Check the dimensions before printing.
      </p>
      {count >= 2 && (
        <label className="plate-next">
          <input type="checkbox" checked={edit} onChange={(e) => setEdit(e.target.checked)} />
          Open Hole spacing next
        </label>
      )}
      <div className="art-buttons">
        <div className="pair">
          <button className="soft" onClick={() => ed.show(null)}>
            Cancel
          </button>
          <button className="primary" onClick={open}>
            Create editable copy
          </button>
        </div>
      </div>
    </>
  )
}
