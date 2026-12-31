import { useEffect, useRef, useState } from 'react'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Box,
  Check,
  Link,
  PenTool,
  RotateCcw,
  Ruler,
  TriangleAlert,
} from 'lucide-react'
import { round, type Drawing } from './model'
import { dimension } from './dimension'
import { Choice } from './Fields'
import { ed } from './store'
import type { ArtworkOptions, ArtworkReview, TraceSettings } from './artwork'
import { PictureMeasure } from './PictureMeasure'
import { fitsDrawing, measuredScale, type Reference } from './pictureScale'
import { traceHint } from './trace'
import { processArtwork } from './artworkClient'
import { stampArtwork, type StampOperation } from './faceArtwork'
import { StampPreview, StampFields, useStamp, showUnit as shownUnit } from './StampPreview'
import './artwork.css'
import './picture.css'

type Axis = 'width' | 'height'
export function ArtworkPanel({
  review,
  accept,
}: {
  review: ArtworkReview
  accept: (d: Drawing, insert: boolean, summary?: string) => void
}) {
  const { insert, file } = review
  const [v, show] = useState(review.preview)
  const picture = v.picture
  const [settings, setSettings] = useState<TraceSettings>({})
  const [measuring, measure] = useState(false)
  const [reference, calibrate] = useState<Reference>()
  const ruler = useRef<HTMLButtonElement>(null)
  const [op, operation] = useState<StampOperation>('sketch')
  const raised = op !== 'sketch'
  const [active, choose] = useState(() => new Set(v.layers.map((c) => c.fill)))
  const [size, setSize] = useState<{ axis: Axis; input: string }>()
  const [thickness, depth] = useState(insert && ed.selectedFace ? '1' : '3')
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const placement = useStamp(insert, () => fail(''))
  const face = placement.active
  const job = useRef<AbortController | null>(null)
  useEffect(() => () => job.current?.abort(), [])
  const scale =
    picture && reference
      ? measuredScale(picture.frame, reference)
      : size
        ? dimension(size.input) / v[size.axis]
        : 1
  const valid = fitsDrawing(v, scale) && (size === undefined || dimension(size.input) >= 0.1)
  const lift = dimension(thickness)
  const validLift = !raised || (Number.isFinite(lift) && lift >= 0.1 && lift <= 10000)
  const empty = raised && !active.size
  const warning = !valid
    ? 'Set a size from 0.1 to 10,000 mm.'
    : !validLift
      ? (face ? (op === 'engrave' ? 'Depth' : 'Height') : 'Thickness') + ' must be between 0.1 and 10,000 mm.'
      : !placement.valid
        ? 'Use offsets within 10,000 mm and an angle from −360° to 360°.'
        : empty
          ? 'Select at least one color.'
          : error
  const field = (axis: Axis, label: string) => (
    <label>
      {label}
      <span>
        <input
          aria-label={(picture ? 'Picture ' : 'SVG ') + axis}
          autoComplete="off"
          spellCheck={false}
          disabled={!v[axis] || busy}
          value={size?.axis === axis ? size.input : valid ? String(round(v[axis] * scale)) : ''}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={() => {
            if (size?.axis === axis && valid)
              setSize({ axis, input: String(+dimension(size.input).toFixed(6)) })
          }}
          onChange={(e) => {
            fail('')
            calibrate(undefined)
            setSize({ axis, input: e.target.value })
          }}
        />
        {size?.axis === axis ? shownUnit(size.input) : 'mm'}
      </span>
    </label>
  )
  const apply = async () => {
    if (empty || !placement.valid || !valid || !validLift || busy || job.current) return
    const options: ArtworkOptions = { ...settings }
    if (picture && reference) {
      const axis = v.width >= v.height ? 'width' : 'height'
      options[axis] = Math.min(10000, Math.max(0.1, v[axis] * scale))
    } else if (size) options[size.axis] = dimension(size.input)
    if (raised) {
      options.lift = lift
      options.intoPage = !!face && op === 'engrave'
      options.one = !!face
      options.colors = [...active]
    }
    const controller = new AbortController()
    job.current = controller
    fail('')
    setBusy(true)
    try {
      const doc = await processArtwork(file, controller.signal, options)
      if (controller.signal.aborted || ed.artworkReview !== review || ed.panel !== 'artwork') return
      if (face) {
        const change = stampArtwork(ed.doc, doc, face, placement.at, op)
        ed.clearFace()
        ed.update(change)
        ed.show(null)
        if (raised) ed.stage?.fit()
        ed.toast(
          op === 'sketch' ? 'Sketch placed on face' : op === 'raise' ? 'Artwork raised' : 'Artwork engraved',
        )
        return
      }
      const n = doc.paths?.length || 0
      accept(
        doc,
        insert,
        raised
          ? undefined
          : picture
            ? 'Picture traced'
            : n + ' SVG ' + (n === 1 ? 'sketch' : 'sketches') + ' imported',
      )
      ed.show(null)
      if (raised) ed.stage?.fit()
    } catch (e) {
      if (!controller.signal.aborted) fail(e instanceof Error ? e.message : 'Could not import this drawing.')
    } finally {
      job.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  const retrace = async (update: TraceSettings) => {
    if (job.current) return
    const controller = new AbortController()
    job.current = controller
    fail('')
    setBusy(true)
    try {
      const config = { ...settings, ...update }
      const next = await processArtwork(file, controller.signal, undefined, config)
      if (controller.signal.aborted || ed.artworkReview !== review || ed.panel !== 'artwork') return
      setSettings(config)
      show(next)
      const excluded = new Set(v.layers.filter((layer) => !active.has(layer.fill)).map((layer) => layer.fill))
      choose(new Set(next.layers.map((c) => c.fill).filter((fill) => !excluded.has(fill))))
    } catch (e) {
      if (!controller.signal.aborted) fail(e instanceof Error ? e.message : 'Could not trace this picture.')
    } finally {
      job.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  if (picture && measuring)
    return (
      <PictureMeasure
        file={file}
        preview={v}
        picture={picture}
        saved={reference}
        close={(result) => {
          if (result) {
            calibrate(result)
            setSize(undefined)
            fail('')
          }
          measure(false)
          requestAnimationFrame(() => ruler.current?.focus({ preventScroll: true }))
        }}
      />
    )
  const skipped = v.notes.filter(([key]) => key !== 'White background' && key !== 'Border color')
  const text = v.notes.some(([key]) => key === 'Text')
  const white = v.notes.some(([key]) => key === 'White background')
  const border = v.notes.some(([key]) => key === 'Border color')
  const toggle = (fill: string) => {
    const picked = new Set(active)
    if (picked.has(fill)) picked.delete(fill)
    else picked.add(fill)
    choose(picked)
    fail('')
  }
  return (
    <form
      className={picture ? 'art-picture' : undefined}
      onSubmit={(e) => {
        e.preventDefault()
        void apply()
      }}
    >
      <div className="art-intro">
        <strong title={file.name}>{file.name}</strong>
        <small>
          {v.curves} {v.curves === 1 ? 'curve' : 'curves'}
        </small>
      </div>
      {placement.face && (
        <div className="art-destination">
          <button
            type="button"
            aria-pressed={!!face}
            disabled={busy}
            onClick={() => {
              placement.enable(true)
              fail('')
            }}
          >
            Selected face{' '}
            <small>
              {round(placement.face.width)} × {round(placement.face.height)} mm
            </small>
          </button>
          <button
            type="button"
            aria-pressed={!face}
            disabled={busy}
            onClick={() => {
              placement.enable(false)
              if (op === 'engrave') operation('raise')
              fail('')
            }}
          >
            XY plane
          </button>
        </div>
      )}
      <StampPreview
        placement={placement}
        width={v.width}
        height={v.height}
        scale={valid ? scale : 1}
        disabled={busy}
        fit={(factor) => {
          const axis = v.width >= v.height ? 'width' : 'height'
          calibrate(undefined)
          setSize({ axis, input: String(round(v[axis] * factor)) })
        }}
      >
        {v.layers.map((layer) => (
          <path
            key={layer.fill}
            fill={layer.fill}
            fillRule="evenodd"
            opacity={raised ? (active.has(layer.fill) ? 1 : 0) : 0.17}
            className={raised && !face && !busy ? 'art-pick-fill' : undefined}
            onClick={raised && !face && !busy ? () => toggle(layer.fill) : undefined}
            d={layer.d}
          />
        ))}
        <path
          d={v.outlines}
          pointerEvents="none"
          stroke={raised ? '#15284f' : '#194cd6'}
          fill="none"
          opacity={raised ? 0.48 : 1}
          strokeWidth={raised ? 1 : 1.45}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </StampPreview>
      <div className={'art-mode' + (face ? ' art-stamp' : '')}>
        <button
          type="button"
          aria-pressed={!raised}
          disabled={busy}
          onClick={() => {
            fail('')
            operation('sketch')
          }}
        >
          <PenTool size={16} />
          Sketch
        </button>
        <button
          type="button"
          aria-pressed={op === 'raise'}
          disabled={!v.layers.length || busy}
          onClick={() => {
            fail('')
            operation('raise')
          }}
        >
          {face ? <ArrowUpFromLine size={16} /> : <Box size={17} />}
          {face ? 'Raise' : 'Extrude fills'}
        </button>
        {face && (
          <button
            type="button"
            aria-pressed={op === 'engrave'}
            disabled={!v.layers.length || busy}
            onClick={() => {
              fail('')
              operation('engrave')
            }}
          >
            <ArrowDownToLine size={16} />
            Engrave
          </button>
        )}
      </div>
      <div className="art-size">
        {field('width', 'Width')}
        <Link size={15} aria-label="Locked proportions" />
        {field('height', 'Height')}
        <button
          type="button"
          className="icon"
          title={picture ? 'Reset picture size' : 'Reset SVG size'}
          disabled={busy || (!size && !reference)}
          onClick={() => {
            calibrate(undefined)
            setSize(undefined)
            fail('')
          }}
        >
          <RotateCcw size={16} />
        </button>
      </div>
      {picture && (
        <button
          type="button"
          ref={ruler}
          className="art-ruler"
          disabled={busy}
          onClick={() => measure(true)}
          aria-label="Set scale"
        >
          <Ruler size={17} />
          <strong>Set scale</strong>
          <span>{reference ? 'Reference · ' + round(reference.mm) + ' mm' : 'Measure two points'}</span>
        </button>
      )}
      <StampFields disabled={busy} placement={placement} />
      {picture && (
        <fieldset className="art-tracing" disabled={busy}>
          <div>
            Colors
            <Choice
              label="Colors to tell apart"
              value={String(settings.tones ?? 0)}
              onChange={(n: string) => void retrace({ tones: +n || undefined })}
              opts={{ 0: 'Auto', ...Object.fromEntries([2, 3, 4, 5, 6, 8, 12].map((n) => [n, String(n)])) }}
            />
          </div>
          <div>
            Background
            <Choice
              label="Picture background"
              value={settings.background === undefined ? 'auto' : settings.background ? 'keep' : 'drop'}
              onChange={(n: string) => void retrace({ background: n === 'auto' ? undefined : n === 'keep' })}
              opts={{ auto: 'Auto', drop: 'Remove', keep: 'Keep' }}
            />
          </div>
          <div>
            Detail
            <Choice
              label="Trace detail"
              value={String(settings.speck ?? 0)}
              onChange={(n: string) => void retrace({ speck: +n || undefined })}
              opts={{ 0: 'Auto', 1: 'Fine', 6: 'Simple' }}
            />
          </div>
        </fieldset>
      )}
      {picture && !size && !reference && (
        <p className="art-hint">A picture has no physical size. Check the width or set a scale.</p>
      )}
      {picture && valid && (
        <p className="art-hint art-accuracy">
          {traceHint({ within: picture.within * scale, rough: picture.rough })}
        </p>
      )}
      {!picture && !v.sure && (
        <p className="art-hint">The file has no physical units. Check the size above before importing.</p>
      )}
      {!raised && (
        <p className="art-hint">
          {v.layers.length
            ? 'Edit the outlines in Path, then select areas to extrude.'
            : 'Only strokes were found. They import as editable centerlines.'}
        </p>
      )}
      {raised && (
        <>
          <div className="art-rise">
            <label>
              {face ? (op === 'engrave' ? 'Cut depth' : 'Raise by') : 'Thickness'}
              <span>
                <input
                  aria-label={picture ? 'Picture thickness' : 'SVG thickness'}
                  autoComplete="off"
                  value={thickness}
                  disabled={busy}
                  onFocus={(e) => e.currentTarget.select()}
                  onBlur={() => {
                    if (validLift) depth(String(round(lift)))
                  }}
                  onChange={(e) => {
                    depth(e.target.value)
                    fail('')
                  }}
                />
                {shownUnit(thickness)}
              </span>
            </label>
            {face && v.layers.length === 1 ? (
              <div className="art-single">
                <small>Fill color</small>
                <span>
                  <i style={{ backgroundColor: v.layers[0].fill }} />
                  {v.layers[0].fill}
                </span>
              </div>
            ) : (
              <div className="art-color-title">
                <strong>Filled colors</strong>
                <small>
                  {active.size} of {v.layers.length}
                </small>
              </div>
            )}
          </div>
          {(!face || v.layers.length > 1) && (
            <div className="art-palette">
              {v.layers.map(({ fill }) => (
                <button
                  type="button"
                  key={fill}
                  disabled={busy}
                  aria-label={'Include ' + fill}
                  aria-pressed={active.has(fill)}
                  onClick={() => toggle(fill)}
                >
                  <i style={{ backgroundColor: fill }} />
                  {fill}
                  {active.has(fill) ? <Check size={14} /> : null}
                </button>
              ))}
            </div>
          )}
          {(!face || v.layers.length > 1) && (
            <p className="art-hint">
              {face
                ? 'Only checked colors change the part. Each area gets an editable tool in Items.'
                : 'Each filled island becomes a solid. Uncheck a color to leave that area open. The linked sketch stays in Items.'}
            </p>
          )}
        </>
      )}
      {skipped.length > 0 && (
        <div className="art-warning">
          <TriangleAlert size={16} />
          <span>
            Skipped {skipped.map(([item, count]) => item.toLowerCase() + ' ×' + count).join(', ')}.{' '}
            {picture && 'It is too small or there is too much of it. '}
            {text ? 'Convert text to outlines in the original file to include it.' : ''}
          </span>
        </div>
      )}
      {white && <p className="art-hint">A white page background was left out.</p>}
      {border && <p className="art-hint">The most common border color was left out.</p>}
      <div className="art-buttons">
        {warning && (
          <div className="error" role="alert">
            {warning}
          </div>
        )}
        <div className="pair">
          <button
            className="soft"
            type="button"
            onClick={() => {
              job.current?.abort()
              ed.closePanel()
            }}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="primary"
            disabled={busy || !placement.valid || !valid || !validLift || empty}
          >
            {busy
              ? 'Converting…'
              : face
                ? op === 'raise'
                  ? 'Raise artwork'
                  : op === 'engrave'
                    ? 'Engrave artwork'
                    : 'Place sketch'
                : (insert ? 'Insert ' : 'Import ') + (raised ? 'solids' : 'sketch')}
          </button>
        </div>
      </div>
    </form>
  )
}
