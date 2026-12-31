import { visibleGeometry } from '../visibleGeometry'
import { useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, ShieldCheck } from 'lucide-react'
import { ed } from '../store'
import { resultRoot } from '../transform'
import { recipeText } from './transfer'
import { CopyText } from './Connection'
import { measurements, recipeFromBodies } from './share'
import type { Recipe } from './recipe'

export function ShareBodies({ back, preview }: { back: () => void; preview: (model: Recipe) => void }) {
  const [meshes] = useState(() => {
    try {
      return visibleGeometry(ed.doc, ed.excluded)
    } catch {
      return []
    }
  })
  const roots = useMemo(() => new Map(meshes.map((m) => [m.id, ed.fs.find((f) => f.id === m.id)!])), [meshes])
  const [chosen, select] = useState<string[]>(() => {
    const part = resultRoot(ed.doc, ed.sel)?.id
    return part && roots.has(part) ? [part] : []
  })
  const [brief, reference] = useState(false)
  const { model, reason, text } = useMemo(() => {
    if (!chosen.length) return { text: '', reason: '' }
    let model: Recipe | undefined,
      reason = ''
    const targets = new Map(chosen.map((id) => [id, roots.get(id)!.name]))
    if (!brief) {
      try {
        model = recipeFromBodies(ed.doc, chosen)
      } catch (e) {
        reason = e instanceof Error ? e.message : 'Only measurements are available.'
      }
    }
    return {
      model,
      reason,
      text: model ? recipeText(model) : JSON.stringify(measurements(meshes, targets), null, 2),
    }
  }, [chosen, roots, brief, meshes])
  return (
    <div className="agent-inset">
      <button className="agent-link" onClick={back}>
        <ArrowLeft size={15} />
        Setup
      </button>
      <h2>Choose what to copy</h2>
      <p>
        Make a reference for your next request. Nothing is sent to an agent. Review the text, copy it and paste
        it into a chat when you’re ready.
      </p>
      {ed.section && (
        <p className="agent-alert">
          Section view is on. The data below describes whole bodies, including material beyond the section.
        </p>
      )}
      {!meshes.length && (
        <p role="alert" className="agent-alert">
          Show a valid solid before copying from this project.
        </p>
      )}
      <div className="share-bodies">
        <section>
          <h3>Visible bodies</h3>
          <div className="share-list">
            {[...roots].map(([id, f]) => (
              <label key={id}>
                <input
                  type="checkbox"
                  checked={chosen.includes(id)}
                  onChange={(e) => select(e.target.checked ? [...chosen, id] : chosen.filter((k) => k !== id))}
                />
                <i style={{ backgroundColor: f.color }} />
                {f.name}
              </label>
            ))}
          </div>
          <button
            className="agent-link"
            onClick={() => select(chosen.length === roots.size ? [] : [...roots.keys()])}
          >
            {chosen.length === roots.size ? 'Clear selection' : 'Select all visible bodies'}
          </button>
          <label className="share-toggle">
            <input type="checkbox" checked={brief} onChange={(e) => reference(e.target.checked)} />
            Measurements only
          </label>
          <p>
            Measurements include part names, outside bounds and approximate volume. Recipes include editable
            features and the formulas they use.
          </p>
        </section>
        <section>
          <h3>
            {!chosen.length ? 'Preview' : model ? 'Editable recipe' : 'Measurements'}{' '}
            <small>{chosen.length} selected</small>
          </h3>
          {reason && <p className="agent-alert">{reason}</p>}
          <textarea
            rows={10}
            value={text}
            readOnly
            aria-label="Data to copy"
            placeholder="Select one or more bodies to review their data."
          />
          <div className="share-actions">
            {text && (
              <CopyText key={text} text={text} label={model ? 'Copy editable recipe' : 'Copy measurements'} />
            )}
            {model && (
              <button className="agent-secondary" onClick={() => preview(model)}>
                Preview copy <ArrowRight size={15} />
              </button>
            )}
          </div>
        </section>
      </div>
      <p className="agent-boundary">
        <ShieldCheck size={17} />
        Keep the project file as your master copy. An agent only needs the parts you decide to share.
      </p>
    </div>
  )
}
