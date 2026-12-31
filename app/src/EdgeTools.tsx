import { useState, useEffect } from 'react'
import {
  Check,
  Plus,
  X,
  RotateCcw,
  ChevronUp,
  ChevronDown,
  Maximize,
  MousePointer2,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
} from 'lucide-react'
import { NumberBox } from './Fields'
import { ed } from './store'
import type { DirectEdge } from './directEdge'

function Corner({ rounded = false }: { rounded?: boolean }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.9"
      aria-hidden="true"
    >
      <path strokeDasharray="2 3" opacity=".5" d="M3 13V3H14" />
      <path d={rounded ? 'M3 21V14A11 11 0 0 1 14 3H21' : 'M3 21V14L14 3H21'} />
    </svg>
  )
}

export function EdgeGrip({ edge }: { edge?: DirectEdge }) {
  return (
    <button
      type="button"
      id="edge-grip"
      aria-label="Drag edge finish"
      title="Drag up to round, down to chamfer"
      disabled={!edge}
      tabIndex={-1}
    >
      <svg className="grip-shape" width="40" height="84" viewBox="0 0 40 84" aria-hidden="true">
        <path d="M20 8V76" stroke="white" strokeWidth="6" />
        <path d="M20 8V76" stroke="#2359ef" strokeWidth="3" />
        <path
          d="M20 2L31 22L20 19L9 22Z M20 82L9 62L20 65L31 62Z"
          stroke="white"
          strokeWidth="2"
          strokeLinejoin="round"
          fill="#215bf9"
        />
        <circle cx="20" cy="42" r="6" fill="white" stroke="#1b54fa" strokeWidth="3" />
      </svg>
      {edge && (
        <span className={'edge-hint' + (edge.problem ? ' failed' : '')}>
          {edge.circleLabel ? (
            <span className="rim-diameter">{edge.circleLabel}</span>
          ) : edge.count > 1 ? (
            <span className="edge-count">{edge.count} edges</span>
          ) : null}
          {edge.amount === 0 ? (
            <>
              <span>
                <ChevronUp />
                Round
              </span>
              <span>
                <ChevronDown />
                Chamfer
              </span>
            </>
          ) : (
            <>
              <span>
                <Corner rounded={edge.kind === 'fillet'} />
                {edge.name}
              </span>
              <b>
                {edge.kind === 'fillet' ? 'R ' : ''}
                {Math.abs(edge.amount)} mm
              </b>
            </>
          )}
        </span>
      )}
    </button>
  )
}

// Keep fast gestures free of transient controls. A cold kernel or complex
// body can take longer. Let the user leave safely even after releasing.
export function EdgeWait({ edge }: { edge: DirectEdge }) {
  const [visible, show] = useState(false)
  useEffect(() => {
    const token = window.setTimeout(() => show(true), 900)
    return () => window.clearTimeout(token)
  }, [edge])
  if (!visible || edge.dragging || edge.add || edge.error || edge.problem) return null
  return (
    <div className="feedback edge-wait" role="status">
      <span>{edge.progress || 'Checking edge finish…'}</span>
      <button
        aria-label="Cancel edge operation"
        onClick={() => {
          edge.cancel()
          if (!edge.ready && !edge.dirty) edge.done()
        }}
      >
        Cancel
      </button>
    </div>
  )
}
export function EdgeTools({ edge: d }: { edge: DirectEdge }) {
  const { kind, amount } = d
  const waiting = d.pending
  return (
    <div
      className="context floating edge-tools"
      data-selection="edge"
      role="toolbar"
      aria-label="Direct edge finish"
      data-ready={d.ready}
      data-preview={d.preview}
      data-pending={waiting}
      data-applied={d.dirty}
    >
      <span className="picked-edges" role="status">
        {d.count} {d.count === 1 ? 'edge' : 'edges'}
        <small>{d.diameter ? 'Ø' + d.diameter : d.length} mm</small>
      </span>
      {!d.error && (
        <>
          <button
            className="edge-add"
            disabled={d.dirty || waiting}
            title="Add edges or select a loop (Shift-click)"
            aria-label="Select multiple edges"
            aria-pressed={d.add}
            onClick={() => {
              d.add = !d.add
              ed.notify()
            }}
          >
            <Plus size={18} />
          </button>
          <div className="edge-options">
            <button
              title="Round · Drag up"
              data-help-tool="Fillet"
              aria-label="Round edge"
              aria-pressed={kind === 'fillet'}
              disabled={waiting}
              onClick={() => d.choose('fillet')}
            >
              <Corner rounded />
              <span>Round</span>
            </button>
            <button
              title="Chamfer · Drag down"
              data-help-tool="Chamfer"
              aria-label="Chamfer edge"
              aria-pressed={kind === 'chamfer'}
              disabled={waiting}
              onClick={() => d.choose('chamfer')}
            >
              <Corner />
              <span>Chamfer</span>
            </button>
          </div>
          <NumberBox small label="Edge size" value={Math.abs(amount)} onChange={(n) => d.setSize(n)} />
        </>
      )}
      {d.add && !waiting && !d.error && !d.dragging && (
        <div className="edge-group-menu floating" role="group" aria-label="Edge selection shortcuts">
          <span className={d.diameter ? 'ring-indicator' : ''}>
            {d.circleLabel || 'Tap more edges · ' + d.count + ' selected'}
          </span>
          {d.groups.map((group, i) => (
            <button key={i} className="soft" onClick={() => d.chooseSet(group)}>
              {group.name}
              <small>{group.edges.length}</small>
            </button>
          ))}
          {d.count > 1 && <button onClick={() => d.chooseSet()}>Last edge only</button>}
        </div>
      )}
      {d.error && (
        <button className="soft" onClick={() => ed.pickEdges({ mode: d.kind })}>
          Pick edges
        </button>
      )}
      {!d.error && (
        <button
          className="edge-advanced soft"
          title="More finish options"
          aria-label="More finish options"
          disabled={!d.ready || waiting}
          onClick={() => d.advanced()}
        >
          <SlidersHorizontal size={17} />
        </button>
      )}
      <button
        className="edge-fit soft"
        title="Fit edge (Space)"
        aria-label="Fit edge"
        onClick={() => ed.stage?.focusSelection()}
      >
        <Maximize size={16} />
      </button>
      <button
        className={d.dirty || waiting ? 'primary' : 'soft'}
        aria-label={d.dirty || waiting ? 'Done editing edge' : 'Clear edge selection'}
        title={d.dirty || waiting ? 'Done' : 'Clear edge selection'}
        onClick={() => d.done()}
      >
        {d.dirty || waiting ? <Check size={18} /> : <X size={18} />}
      </button>
    </div>
  )
}
export function EdgeDetails({ edge: d }: { edge: DirectEdge }) {
  const last = ed.lastFinish
  return (
    <section className="properties body-info edge-details">
      <div className="section-h">
        <Corner rounded={d.kind === 'fillet'} />
        Edge finish
        <div className="spacer" />
        <button className="icon" title="Close edge controls" onClick={() => d.done()}>
          <X />
        </button>
      </div>
      <strong>{d.root.name}</strong>
      <dl>
        <div>
          <dt>Selected</dt>
          <dd>
            {d.count} {d.count === 1 ? 'edge' : 'edges'}
          </dd>
        </div>
        <div>
          <dt>Total length</dt>
          <dd>{d.length} mm</dd>
        </div>
        {d.diameter && (
          <div>
            <dt>Diameter</dt>
            <dd>{Number(d.diameter.toFixed(3))} mm</dd>
          </div>
        )}
        {!!d.amount && (
          <div>
            <dt>{d.kind === 'fillet' ? 'Radius' : 'Distance'}</dt>
            <dd>{Math.abs(d.amount)} mm</dd>
          </div>
        )}
      </dl>
      {d.error ? (
        <p className="edge-error">{d.error}</p>
      ) : (
        <>
          <div className="edge-directions">
            <div>
              <Corner rounded />
              <ArrowUp />
              Drag up to round
            </div>
            <div>
              <Corner />
              <ArrowDown />
              Drag down to chamfer
            </div>
          </div>
          <p>
            {d.problem ||
              (d.pending
                ? d.progress || 'Checking the solid…'
                : !d.ready
                  ? (d.progress || 'Reading the solid…') + (d.resuming ? '' : ' You can start dragging.')
                  : d.dirty
                    ? 'Saved. Drag again or type a size to adjust. Undo restores the previous shape.'
                    : d.add
                      ? 'Tap edges to add or remove them. A shortcut replaces your selection.'
                      : 'Drag the edge or the blue handle. Release to apply. Use + for loops and multiple edges.')}
          </p>
          {!!d.groups.length && !d.dirty && !d.add && !d.pending && (
            <div className="edge-shortcuts" role="group" aria-label="Select related edges">
              {d.groups.map((group, i) => (
                <button className="soft" key={i} onClick={() => d.chooseSet(group)}>
                  {group.name}
                  <small>{group.edges.length}</small>
                </button>
              ))}
            </div>
          )}
          {last && !d.dirty && (
            <button
              className="soft wide"
              onClick={() => {
                d.choose(last.kind)
                d.setSize(last.size)
              }}
            >
              <RotateCcw size={15} />
              Repeat {last.kind === 'fillet' ? 'round' : 'chamfer'} · {last.size} mm
            </button>
          )}
          {d.dirty && (
            <button className="soft wide" disabled={!d.ready || d.pending} onClick={() => d.setSize(0)}>
              <RotateCcw size={15} />
              Remove this finish
            </button>
          )}
          <button className="soft wide" disabled={!d.ready || d.pending} onClick={() => d.advanced()}>
            <SlidersHorizontal size={15} />
            Advanced finish
          </button>
          <p className="edge-preserve">
            {d.resuming
              ? 'This changes the saved finish on this part. The original inputs stay hidden.'
              : 'The finish creates an editable STEP copy. Find the original in Items with its visibility off.'}
          </p>
        </>
      )}
      <button
        className="soft wide"
        onClick={() => {
          const mesh = ed.stage?.meshes.find((m) => m.id === d.visibleRoot)
          if (mesh) ed.selectBody(mesh)
        }}
        disabled={d.pending}
      >
        <MousePointer2 size={16} />
        Select body
      </button>
    </section>
  )
}
