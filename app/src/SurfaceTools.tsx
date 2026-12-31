import { Check, MoveVertical, X, BoxSelect, PanelTopOpen } from 'lucide-react'
import { ed } from './store'
import { NumberBox } from './Fields'
import type { FaceEdit } from './faceEdit'

export function SurfaceAction() {
  return (
    <button
      className="soft face-press"
      aria-label="Press pull or shell"
      title="Push, pull or shell this face"
      data-help-tool="Press / Pull"
      onClick={() => ed.startFaceEdit()}
    >
      <PanelTopOpen size={17} />
      <span>Press / Pull</span>
    </button>
  )
}
export function SurfaceGrip() {
  return (
    <button
      type="button"
      id="surface-grip"
      tabIndex={-1}
      aria-label="Drag face distance"
      title="Drag out to add or in to cut"
    >
      <svg width="44" height="90" viewBox="0 0 44 90" aria-hidden="true">
        <path d="M22 9V81" stroke="white" strokeWidth="6" />
        <path d="M22 9V81" stroke="#2359ef" strokeWidth="3" />
        <path
          d="M22 3L33 23L22 19L11 23Z M22 87L11 67L22 71L33 67Z"
          stroke="white"
          strokeWidth="2"
          strokeLinejoin="round"
          fill="#215bf9"
        />
        <circle cx="22" cy="45" r="6" fill="white" stroke="#1b54fa" strokeWidth="3" />
      </svg>
    </button>
  )
}
export function SurfaceTools({ edit }: { edit: FaceEdit }) {
  return (
    <div
      className="context floating form-tools"
      role="toolbar"
      aria-label="Edit flat face"
      data-valid={edit.valid}
      data-busy={edit.busy}
      data-ready={edit.ready}
    >
      <div className="edge-options">
        <button
          title="Push or pull face"
          data-help-tool="Press / Pull"
          aria-label="Push or pull face"
          aria-pressed={!edit.shell}
          onClick={() => edit.choose('press')}
        >
          <MoveVertical size={16} />
          <span>Press / Pull</span>
        </button>
        <button
          title="Shell from face"
          data-help-tool="Shell"
          aria-label="Shell from face"
          aria-pressed={edit.shell}
          onClick={() => edit.choose('shell')}
        >
          <BoxSelect size={16} />
          <span>Shell</span>
        </button>
      </div>
      <NumberBox
        small
        label="Face distance"
        value={edit.amount}
        min={edit.shell ? 0.01 : -10000}
        max={10000}
        onChange={(n) => edit.setSize(n)}
      />
      <button title="Cancel face operation" aria-label="Cancel face operation" onClick={() => edit.cancel()}>
        <X size={17} />
      </button>
      <button
        className="primary"
        title="Apply face operation"
        aria-label="Apply face operation"
        disabled={!!edit.problem || !!edit.error || edit.committing || !edit.amount}
        onClick={() => edit.apply()}
      >
        <Check size={18} />
        <span>Apply</span>
      </button>
    </div>
  )
}
export function SurfaceDetails({ edit: d }: { edit: FaceEdit }) {
  return (
    <section className="properties body-info edge-details">
      <div className="section-h">
        <PanelTopOpen size={17} /> {d.shell ? 'Shell' : 'Press / Pull'}
        <div className="spacer" />
        <button title="Close face editor" className="icon" onClick={() => d.cancel()}>
          <X />
        </button>
      </div>
      <strong>{d.root.name}</strong>
      <dl>
        <div>
          <dt>{d.shell ? 'Wall thickness' : d.amount < 0 ? 'Cut depth' : 'Added height'}</dt>
          <dd>{Math.abs(d.amount)} mm</dd>
        </div>
        <div>
          <dt>Result</dt>
          <dd>
            {d.error || d.problem ? 'Check size' : d.busy ? 'Calculating…' : d.valid ? 'Preview' : 'Original'}
          </dd>
        </div>
      </dl>
      <p>
        {d.shell
          ? 'The selected face becomes the opening. Enter a wall thickness or drag the handle.'
          : 'Drag the blue handle along the face normal to add material. Reverse to cut. You can also type a signed distance.'}
      </p>
      <p>
        {d.existing
          ? 'Apply to revise this operation. Later sketches stay in the project.'
          : 'Apply creates an editable STEP body and hides the original in Items. Rotate the preview to check the result.'}
      </p>
      {(d.error || d.problem) && (
        <p role="alert" className="edge-error">
          {d.error || d.problem}
        </p>
      )}
    </section>
  )
}
