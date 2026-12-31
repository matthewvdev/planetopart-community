import {
  ScanSearch,
  ArrowLeftRight,
  Check,
  Focus,
  Move,
  Plus,
  Upload,
  X,
  ChevronDown,
  Eye,
  Maximize,
} from 'lucide-react'
import { ed } from './store'
import type { BodyBatch } from './bodyBatch'
import { opName, type Combine } from './model.ts'

function BooleanIcon({ op }: { op: Combine['op'] }) {
  return (
    <svg
      aria-hidden="true"
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    >
      <path
        opacity={op === 'intersect' ? 0.55 : 1}
        d="M3 3h12v12H3Z"
        fill="currentColor"
        fillOpacity={op === 'join' ? 0.25 : 0.11}
      />
      <path
        strokeDasharray={op === 'cut' ? '3 2' : undefined}
        d="M9 9h12v12H9Z"
        fill="currentColor"
        fillOpacity={op === 'join' ? 0.25 : 0.04}
      />
      {op !== 'cut' && (
        <path d="M9 9h6v6H9Z" fill="currentColor" fillOpacity={op === 'intersect' ? 0.95 : 0.25} />
      )}
    </svg>
  )
}
const name = (id: string) => ed.fs.find((f) => f.id === id)?.name || 'Part'
const volume = (v: number) => Number((v / 1000).toFixed(3)).toLocaleString() + ' cm³'
export function MoreBodies() {
  const body = ed.selectedBody
  if (!body || !ed.stage || ed.stage.meshes.length < 2) return null
  return (
    <>
      <button
        className="soft"
        title="Add bodies · Shift-click"
        aria-label="Select multiple bodies"
        onClick={() => ed.setBatch([body.mesh.id])}
      >
        <Plus size={18} />
      </button>
      <button
        className="soft"
        title="Isolate this body"
        aria-label="Isolate body"
        onClick={() => ed.isolate([body.mesh.id])}
      >
        <Focus size={16} />
      </button>
    </>
  )
}
export function BatchTools({ group: b }: { group: BodyBatch }) {
  const n = b.ids.length,
    choosing = !b.mode
  const rest = b.pool.length > n
  return (
    <div
      className="context floating batch-tools"
      data-selection="group"
      role="toolbar"
      aria-label="Body group"
      data-count={n}
      data-preview={!!b.preview}
    >
      <button
        className="group-total soft"
        aria-label="Selected bodies"
        title="Show selection in Items"
        onClick={() => {
          ed.sideOpen = !ed.sideOpen
          ed.notify()
        }}
      >
        <b>{n}</b>
        <span>{n === 1 ? 'body' : 'bodies'}</span>
        <ChevronDown size={14} />
      </button>
      {n > 1 && (
        <div className="edge-options">
          {(['join', 'cut', 'intersect'] as const).map((op) => (
            <button
              aria-label={'Preview ' + opName[op]}
              title={opName[op]}
              key={op}
              aria-pressed={b.mode === op}
              onClick={() => ed.previewBatch(b.mode === op ? undefined : op)}
            >
              <BooleanIcon op={op} />
              <span>{opName[op]}</span>
            </button>
          ))}
        </div>
      )}
      {choosing ? (
        <>
          <button
            className="soft"
            aria-label="Move selected bodies"
            title="Move or copy selected bodies"
            onClick={() => ed.show('transform')}
          >
            <Move size={17} />
          </button>
          {rest && (
            <button
              className="soft"
              aria-label="Isolate selection"
              title="Isolate selected bodies"
              onClick={() => ed.isolate(b.ids)}
            >
              <Focus size={17} />
            </button>
          )}
          <button
            className="soft"
            aria-label="Export selected bodies"
            title="Export selected bodies"
            onClick={() => ed.show('export')}
          >
            <Upload size={16} />
          </button>
        </>
      ) : (
        <button
          className="soft"
          title="Change target"
          aria-label="Change target"
          onClick={() => ed.switchTarget()}
        >
          <ArrowLeftRight size={16} />
        </button>
      )}
      <button
        aria-label={choosing ? 'Clear body group' : 'Cancel group preview'}
        title={choosing ? 'Clear selection' : 'Back to selection'}
        onClick={() => (choosing ? ed.select('') : ed.previewBatch())}
      >
        <X size={17} />
      </button>
      {!choosing && (
        <button
          disabled={!b.preview || !!ed.visibleError}
          className="primary"
          aria-label="Apply group operation"
          onClick={() => ed.applyBatch()}
        >
          <Check size={16} />
          <span>Apply</span>
        </button>
      )}
    </div>
  )
}
export function BatchDetails({ group: b }: { group: BodyBatch }) {
  const n = b.ids.length
  const total = b.pool.filter((m) => b.ids.includes(m.id)).reduce((v, m) => v + m.volume, 0)
  return (
    <section className="properties body-info edge-details batch-details">
      <div className="section-h">
        {b.mode ? opName[b.mode] : 'Selected bodies'}
        <div className="spacer" />
        <button className="icon" title="Fit selection" onClick={() => ed.stage?.focusSelection()}>
          <Maximize />
        </button>
      </div>
      <p>
        {b.error ||
          (b.mode
            ? 'Check the result. Pick a name below to make that part the target.'
            : 'Tap bodies on the canvas or in Items. Blue is the target. Orange marks the other parts.')}
      </p>
      {n > 1 && !b.mode && (
        <button className="soft wide check-batch" onClick={() => ed.inspectFit()}>
          <ScanSearch size={17} />
          Check interference
        </button>
      )}
      <div className="group-names">
        {b.ids.map((id, i) => (
          <div key={id}>
            <button
              className="group-first"
              aria-pressed={i === 0}
              aria-label={'Make ' + name(id) + ' the target'}
              title={'Make ' + name(id) + ' the target'}
              onClick={() => i && ed.switchTarget(id)}
            >
              <i />
              <span>{name(id)}</span>
              <small>{i ? 'Tool' : 'Target'}</small>
            </button>
            {!b.mode && (
              <button className="icon" aria-label={'Deselect ' + name(id)} onClick={() => ed.toggleBody(id)}>
                <X size={15} />
              </button>
            )}
          </div>
        ))}
      </div>
      {!b.mode && n < b.pool.length && (
        <button className="soft wide" onClick={() => ed.setBatch(b.pool.map((m) => m.id))}>
          Select all visible
        </button>
      )}
      <dl>
        <div>
          <dt>Sum of volumes</dt>
          <dd>{volume(total)}</dd>
        </div>
        {b.volume !== undefined && (
          <div>
            <dt>Result volume</dt>
            <dd>{volume(b.volume)}</dd>
          </div>
        )}
      </dl>
      {!b.mode && (
        <button className="soft wide" onClick={() => ed.show('transform')}>
          <Move size={15} />
          Move or copy
        </button>
      )}
      {b.preview && (
        <p>
          Apply adds {n - 1} editable {n === 2 ? 'step' : 'steps'}. Undo reverses the group.
        </p>
      )}
    </section>
  )
}
export function groupHint(b: BodyBatch) {
  if (b.error) return b.error
  if (!b.mode)
    return b.ids.length === 1 ? 'Tap another body · Blue is the target' : 'Tap to add or remove bodies'
  const target = name(b.ids[0])
  return b.mode === 'cut'
    ? 'Subtract from ' + target
    : b.mode === 'intersect'
      ? 'Intersect · Keep shared material'
      : 'Union · Join ' + b.ids.length + ' bodies'
}
export function Isolated() {
  if (!ed.excluded.size) return null
  return (
    <button
      className="exit-isolation floating"
      title="Show other bodies"
      aria-label="Exit isolation"
      onClick={() => ed.exitIsolation()}
    >
      <Eye size={15} />
      <span>Isolated</span>
      <X size={14} />
    </button>
  )
}
