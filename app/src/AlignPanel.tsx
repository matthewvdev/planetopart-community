import {
  ArrowLeftRight,
  Check,
  Crosshair,
  Maximize,
  RotateCw,
  X,
  Undo2,
  Copy,
  FlipVertical2,
} from 'lucide-react'
import { Choice, NumberBox } from './Fields.tsx'
import { ed } from './store.ts'
import { alignmentDefaults, type AlignState } from './alignFaces.ts'
import './alignment.css'

export function AlignPanel({ state: d }: { state: AlignState }) {
  const review = d.slot === 'review'
  const problem = d.error || ed.visibleError
  const set = (patch: Partial<AlignState>) => ed.setAlignment({ before: false, ...patch })
  const reference = (slot: 'moving' | 'fixed') => {
    const ref = d[slot],
      label = slot === 'moving' ? 'Moving' : 'Fixed'
    const owner = ref && ed.fs.find((f) => f.id === ref.id)
    const desc = owner?.name || 'Pick face or rim'
    const kind = ref?.diameter ? 'Ø' + Number(ref.diameter.toFixed(3)) : ref ? 'Flat face' : ''
    return (
      <button
        className={'align-ref ' + slot}
        aria-label={label + ' reference'}
        aria-pressed={d.slot === slot}
        title={[label, kind, desc].filter(Boolean).join(' · ')}
        onClick={() => set({ slot })}
      >
        <strong>{label}</strong>
        <span>
          {kind && <b>{kind} · </b>}
          {desc}
        </span>
      </button>
    )
  }
  const tip = review
    ? 'Drag the blue arrow for a gap. A negative gap inserts the part. Align places it once.'
    : d.slot === 'moving'
      ? 'Pick a flat face or circular rim on the part to move.'
      : 'Pick a flat face or circular rim on the part that stays put.'
  return (
    <section
      aria-label="Align faces"
      className={'loft-panel align-panel' + (review ? ' reviewing' : ' choosing')}
    >
      <div className="section-h">
        <Crosshair size={20} />
        Align faces
        <div className="spacer" />
        <button className="icon" title="Fit preview" onClick={() => ed.stage?.fit()}>
          <Maximize />
        </button>
        <button
          className="icon"
          aria-label="Cancel alignment"
          title="Cancel alignment"
          onClick={() => ed.finishAlignment()}
        >
          <X />
        </button>
      </div>
      <div className="loft-scroll">
        <div className="align-picks">
          {reference('moving')}
          <button
            className="icon"
            title="Swap references"
            aria-label="Swap references"
            disabled={!d.moving || !d.fixed}
            onClick={() => set({ slot: 'review', moving: d.fixed, fixed: d.moving })}
          >
            <ArrowLeftRight size={18} />
          </button>
          {reference('fixed')}
        </div>
        {problem && (
          <p className="align-warning" role="alert">
            {problem}
          </p>
        )}
        {!review && (
          <p className="align-prompt" role="status">
            {tip}
          </p>
        )}
        {review && (
          <>
            <div className="align-option">
              <span>Match</span>
              <Choice
                label="Alignment mode"
                value={d.mode}
                opts={{ centers: 'Centers', plane: 'Planes only', points: 'Picked points' }}
                onChange={(mode) => set({ mode })}
              />
            </div>
            <div className="align-choice">
              <button
                className="soft"
                aria-pressed={d.flip}
                onClick={() => set({ flip: !d.flip })}
                title="Flip moving face"
              >
                <FlipVertical2 size={16} />
                {d.flip ? 'Same direction' : 'Face to face'}
              </button>
              <button className="soft" aria-pressed={d.copy} onClick={() => set({ copy: !d.copy })}>
                <Copy size={15} />
                Copy
              </button>
            </div>
            <div className="align-pair">
              <div className="align-value">
                Gap
                <NumberBox label="Alignment gap" value={d.gap} onChange={(gap) => set({ gap })} />
              </div>
              <div className="align-value">
                Twist
                <div>
                  <NumberBox label="Twist" unit="°" value={d.spin} onChange={(spin) => set({ spin })} />
                  <button
                    className="icon"
                    aria-label="Rotate 90 degrees"
                    title="Rotate 90°"
                    onClick={() => set({ spin: (d.spin + 90) % 360 })}
                  >
                    <RotateCw size={16} />
                  </button>
                </div>
              </div>
              <div className="align-value">
                Slide X<NumberBox label="Slide X" value={d.u} onChange={(u) => set({ u })} />
              </div>
              <div className="align-value">
                Slide Y<NumberBox label="Slide Y" value={d.v} onChange={(v) => set({ v })} />
              </div>
            </div>
            <div className="align-option">
              <div className="tabs">
                <button
                  className={d.before ? 'on' : ''}
                  aria-pressed={!!d.before}
                  onClick={() => ed.setAlignment({ before: true })}
                >
                  Original
                </button>
                <button className={!d.before ? 'on' : ''} aria-pressed={!d.before} onClick={() => set({})}>
                  Preview
                </button>
              </div>
              <button
                className="icon"
                aria-label="Reset alignment settings"
                title="Reset settings"
                onClick={() => set(alignmentDefaults)}
              >
                <Undo2 size={17} />
              </button>
            </div>
            <p className="align-tip">{tip}</p>
          </>
        )}
      </div>
      <div className="align-actions">
        <button className="soft" onClick={() => ed.finishAlignment()}>
          Cancel
        </button>
        {!review && d.moving && d.fixed ? (
          <button className="primary" onClick={() => set({ slot: 'review' })}>
            Keep picks
          </button>
        ) : (
          <button
            className="primary"
            disabled={!review || !!problem || !d.plan}
            onClick={() => ed.finishAlignment(true)}
          >
            <Check size={18} />
            {d.copy ? 'Align copy' : 'Align'}
          </button>
        )}
      </div>
    </section>
  )
}
