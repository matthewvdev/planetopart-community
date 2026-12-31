import { useMemo, useRef, useState } from 'react'
import {
  Box,
  Check,
  Circle,
  Copy,
  Grid2X2,
  Minus,
  Plus,
  RotateCcw,
  Square,
  SquareRoundCorner,
  TriangleAlert,
} from 'lucide-react'
import {
  defaultBin,
  fittingRemainder,
  layoutBin,
  maxRows,
  maxSlots,
  mm,
  blankRow,
  presets,
  savedBin,
  type BinSpec,
  type BinLayout,
  type Size,
} from './binLayout'
import { binChanges, binDesign, binFeatures, canRebuildBin } from './binPart'
import { exampleSolids } from './kernel'
import { dimension } from './dimension'
import { ed } from './store'
import { BinPlan } from './BinPlan'
import { Miniature } from './Miniature'
import './binPanel.css'

type Preset = keyof typeof presets
type NumKey = 'width' | 'depth' | 'height' | 'floor' | 'wall' | 'divider' | 'radius'
const labels: Record<NumKey, string> = {
  width: 'Width',
  depth: 'Depth',
  height: 'Height',
  floor: 'Floor',
  wall: 'Wall',
  divider: 'Divider',
  radius: 'Corner radius',
}
function SizeInput({
  label,
  value,
  change,
  auto = false,
  fit,
  unit = 'mm',
  id,
}: {
  label: string
  value: Size
  change: (v: Size) => void
  auto?: boolean
  fit?: number
  unit?: string
  id?: string
}) {
  const [raw, setRaw] = useState<string>()
  const invalid = value !== null && (!Number.isFinite(value) || value <= 0)
  const initial = value === null || !Number.isFinite(value) ? '' : String(value)
  const parse = (s: string) => (!s.trim() && auto ? null : mm(dimension(s, unit)))
  const original = useRef<Size>(value)
  return (
    <label className="bin-field">
      <span>{label}</span>
      <span className={'bin-numeric' + (value === null ? ' auto' : '')}>
        <input
          id={id}
          aria-label={label}
          aria-invalid={invalid}
          autoComplete="off"
          inputMode="decimal"
          spellCheck={false}
          maxLength={60}
          value={raw !== undefined && Object.is(parse(raw), value) ? raw : initial}
          placeholder={auto && fit !== undefined ? String(fit) : auto ? 'Auto' : '–'}
          onFocus={(e) => {
            original.current = value
            e.target.select()
          }}
          onChange={(e) => {
            const text = e.target.value
            setRaw(text)
            change(parse(text))
          }}
          onBlur={() => {
            if (value === null || Number.isFinite(value)) setRaw(undefined)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              e.currentTarget.blur()
            }
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              change(original.current)
              setRaw(undefined)
              e.currentTarget.blur()
            }
          }}
        />
        {value === null ? <em>Auto</em> : <small>{unit}</small>}
      </span>
    </label>
  )
}
function Count({
  label,
  one,
  value,
  max,
  set,
}: {
  label: string
  one: string
  value: number
  max: number
  set: (n: number) => void
}) {
  return (
    <div className="bin-count">
      <span>{label}</span>
      <div>
        <button
          type="button"
          disabled={value <= 1}
          aria-label={'Remove ' + one}
          onClick={() => set(value - 1)}
        >
          <Minus size={15} />
        </button>
        <output aria-label={label}>{value}</output>
        <button
          type="button"
          disabled={value >= max}
          aria-label={'Add ' + one}
          onClick={() => set(value + 1)}
        >
          <Plus size={15} />
        </button>
      </div>
    </div>
  )
}
function previews(spec: BinSpec, render: boolean) {
  try {
    const plan = layoutBin(spec)
    if (!render) return { plan }
    const meshes = exampleSolids(binFeatures(plan))
    if (meshes.length !== 1 || !(meshes[0].volume > 0)) throw Error('Try a larger opening or thinner walls.')
    return { plan, meshes }
  } catch (e) {
    return { error: (e as Error).message }
  }
}
function binName(plan: BinLayout) {
  return plan.cells.length === 1 ? '1 compartment' : plan.cells.length + ' compartments'
}
export function BinPanel() {
  const saved = useMemo(() => savedBin(ed.doc.bin), [])
  const [spec, set] = useState<BinSpec>(() => saved || defaultBin())
  const [rowIndex, setRow] = useState(0)
  const savedFootprints = useRef<Partial<Record<'flat' | 'disc', Pick<BinSpec, 'width' | 'rows'>>>>({})
  const [view, setView] = useState<'3D' | 'Top'>('3D')
  const [error, report] = useState('')
  const result = useMemo(() => previews(spec, view === '3D'), [spec, view])
  const { plan, meshes } = result
  const source = useRef(ed.doc)
  const update = canRebuildBin(ed.doc)
  const disc = spec.shape === 'round',
    rows = spec.rows,
    selected = Math.min(rowIndex, rows.length - 1),
    row = rows[selected]
  const edit = (p: Partial<BinSpec>) => {
    report('')
    set((prev) => ({ ...prev, ...p }))
  }
  const patchRow = (index: number, p: Partial<typeof row>) =>
    edit({ rows: rows.map((r, i) => (i === index ? { ...r, ...p } : r)) })
  const preset = (key: Preset) => {
    setRow(0)
    report('')
    savedFootprints.current = {}
    set(defaultBin(key))
  }
  const field = (key: NumKey) => (
    <SizeInput
      key={key}
      label={disc && key === 'width' ? 'Diameter' : labels[key]}
      value={spec[key]}
      change={(v) => edit({ [key]: v })}
    />
  )
  function changeShape(shape: BinSpec['shape']) {
    if (shape === spec.shape) return
    setRow(0)
    savedFootprints.current[disc ? 'disc' : 'flat'] = { width: spec.width, rows }
    const next = savedFootprints.current[shape === 'round' ? 'disc' : 'flat']
    edit({
      shape,
      width: next?.width ?? spec.width,
      rows: next?.rows || [blankRow(shape === 'round' ? 4 : 2)],
      radius: shape === 'rounded' && (!spec.radius || spec.radius < 0) ? 5 : spec.radius,
    })
  }
  function setRows(n: number) {
    const next = rows.slice(0, n)
    if (n > rows.length) {
      next.push(blankRow(row.widths.length))
      setRow(n - 1)
    } else setRow(Math.min(selected, n - 1))
    edit({ rows: next.map((r) => ({ ...r, depth: null })) })
  }
  function setColumns(n: number) {
    const widths = row.widths.slice(0, n)
    if (n > row.widths.length) widths.push(null)
    if (!widths.includes(null)) widths[n - 1] = null
    if (disc) widths.fill(null)
    patchRow(selected, { widths })
  }
  function pick(r: number, c: number) {
    setRow(r)
    requestAnimationFrame(() => {
      const input = document.getElementById('ptp-bin-slot-' + r + '-' + c)
      if (input instanceof HTMLInputElement) {
        input.focus({ preventScroll: true })
        input.select()
        input.scrollIntoView({ block: 'nearest' })
      }
    })
  }
  function create(replace: boolean) {
    if (!plan) return
    if (ed.doc !== source.current)
      return report('The project changed. Reopen Part builder to use its latest settings.')
    try {
      if (!meshes) {
        const check = previews(spec, true)
        if (!check.meshes) return report(check.error || 'Check the bin dimensions.')
      }
      if (replace) {
        const patch = binChanges(ed.doc, plan.spec)
        ed.show(null)
        ed.use('select')
        ed.update(patch)
      } else {
        const next = binDesign(plan)
        const used = new Set(ed.library.map((d) => d.name))
        const original = next.name
        for (let n = 2; used.has(next.name); n++) next.name = original + ' (' + n + ')'
        ed.open(next)
      }
      ed.stage?.fit()
      ed.toast(
        replace
          ? 'Bin updated · Undo to restore the previous layout'
          : 'New design created · Reopen Part builder to adjust it',
      )
    } catch (e) {
      report((e as Error).message)
    }
  }
  const hint = error || result.error
  const repair = hint ? fittingRemainder(spec) : undefined
  const [fold, setFold] = useState(false)
  return (
    <>
      <div className="bin-workbench">
        <section className="bin-preview" aria-label="Storage bin preview">
          <div className="bin-head">
            <strong>{plan ? binName(plan) : 'Check dimensions'}</strong>
            <div className="bin-tabs">
              <button aria-pressed={view === '3D'} onClick={() => setView('3D')}>
                <Box size={15} />
                3D
              </button>
              <button aria-pressed={view === 'Top'} onClick={() => setView('Top')}>
                <Grid2X2 size={15} />
                Top
              </button>
            </div>
          </div>
          <div className="bin-paper">
            {plan ? (
              meshes ? (
                <Miniature
                  meshes={meshes}
                  label={'3D storage bin with ' + binName(plan)}
                  width={800}
                  height={592}
                  angle={28}
                  tilt={42}
                />
              ) : (
                <BinPlan plan={plan} active={selected} onPick={pick} onEdit={(s) => edit({ rows: s.rows })} />
              )
            ) : (
              <div className="bin-invalid">
                <TriangleAlert size={25} />
                <span>{hint}</span>
              </div>
            )}
          </div>
          <div className="bin-caption">
            {plan && (
              <strong>
                {disc
                  ? 'Ø ' + plan.spec.width + ' × ' + plan.spec.height
                  : [plan.spec.width, plan.depth, plan.spec.height].join(' × ')}{' '}
                mm
              </strong>
            )}
            {plan && <span>{plan.freeHeight} mm usable height</span>}
          </div>
          {plan && (
            <p className="bin-help">
              {view === '3D'
                ? 'Choose Top to size individual compartments.'
                : plan.cells.length === 1
                  ? 'Add compartments below to divide the bin.'
                  : disc
                    ? 'Drag a blue divider or select a sector to set its angle.'
                    : 'Drag a blue divider or select a slot to enter its width.'}
            </p>
          )}
        </section>
        <section className="bin-controls" aria-label="Storage bin settings">
          <div className="bin-head">
            <b>{disc ? 'Round caddy' : 'Storage bin'}</b>
            <label>
              <select
                aria-label="Start from preset"
                value=""
                onChange={(e) => preset(e.target.value as Preset)}
              >
                <option value="" disabled>
                  Load preset…
                </option>
                {Object.entries(presets).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="bin-shapes bin-tabs" role="group" aria-label="Bin shape">
            <button aria-pressed={spec.shape === 'rectangle'} onClick={() => changeShape('rectangle')}>
              <Square size={16} />
              Rectangle
            </button>
            <button aria-pressed={spec.shape === 'rounded'} onClick={() => changeShape('rounded')}>
              <SquareRoundCorner size={16} />
              Rounded
            </button>
            <button aria-pressed={disc} onClick={() => changeShape('round')}>
              <Circle size={16} />
              Round
            </button>
          </div>
          <div
            className={
              'bin-sizes' + (disc ? ' disc-sizes' : spec.shape === 'rounded' ? ' rounded-sizes' : '')
            }
          >
            {field('width')}
            {!disc && field('depth')}
            {field('height')}
            {field('wall')}
            {field('floor')}
            {field('divider')}
            {spec.shape === 'rounded' && field('radius')}
          </div>
          <div className="bin-split">
            <div className="bin-head">
              <b>Compartments</b>
              <button
                aria-label="Reset compartment sizes"
                className="bin-link"
                onClick={() => edit({ rows: rows.map((r) => blankRow(r.widths.length)) })}
              >
                <RotateCcw size={13} />
                Equal sizes
              </button>
            </div>
            <div className="bin-row-controls">
              {!disc && <Count label="Rows" one="row" value={rows.length} max={maxRows} set={setRows} />}
              {!disc && rows.length > 1 && (
                <label className="bin-field bin-row-select">
                  <span>Editing</span>
                  <select
                    aria-label="Edit row"
                    value={selected}
                    onChange={(e) => {
                      setRow(Number(e.target.value))
                      setView('Top')
                    }}
                  >
                    {rows.map((r, i) => (
                      <option key={i} value={i}>
                        Row {i + 1}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <Count
                label={disc ? 'Sectors' : 'Slots in row'}
                one={disc ? 'sector' : 'slot'}
                value={row.widths.length}
                max={maxSlots}
                set={setColumns}
              />
            </div>
            {!disc && rows.length > 1 && (
              <div className="bin-sizes two" key={'r' + selected}>
                <SizeInput
                  label={'Row ' + (selected + 1) + ' depth'}
                  value={row.depth}
                  auto
                  fit={plan?.depths[selected]}
                  change={(v) => patchRow(selected, { depth: v })}
                />
                <button
                  className="bin-link bin-match"
                  title="Copy this row’s slot count and widths to the other rows"
                  onClick={() => edit({ rows: rows.map((r) => ({ ...r, widths: row.widths.slice() })) })}
                >
                  <Copy size={14} />
                  Match all rows
                </button>
              </div>
            )}
            {(!disc || row.widths.length > 1) && (
              <div className="bin-sizes" key={'c' + selected}>
                {row.widths.map((v, i) => (
                  <SizeInput
                    key={i}
                    id={'ptp-bin-slot-' + selected + '-' + i}
                    label={(disc ? 'Angle ' : 'Slot ') + (i + 1)}
                    auto
                    value={v}
                    fit={plan?.widths[selected][i]}
                    unit={disc ? '°' : 'mm'}
                    change={(size) =>
                      patchRow(selected, { widths: row.widths.map((w, j) => (j === i ? size : w)) })
                    }
                  />
                ))}
              </div>
            )}
            <p className="bin-help">
              {disc ? 'Angles add up to 360°.' : 'Sizes are inside measurements.'} Clear a size to share the
              remaining space automatically.
            </p>
            <button
              className="bin-link bin-details-toggle"
              aria-expanded={fold}
              onClick={() => setFold(!fold)}
            >
              How sizing works
            </button>
            {fold && (
              <p className="bin-help">
                Outside dimensions include both walls. The floor sets the bottom thickness. Enter millimeters
                or a value like 3/4 in. Changing the number of rows redistributes their depths. Round bins
                divide a full circle into angles.
              </p>
            )}
          </div>
        </section>
      </div>
      <div className="bin-bottom">
        {hint ? (
          <p role="alert">
            {hint}{' '}
            {repair && (
              <button className="bin-link" onClick={() => edit({ rows: repair.rows })}>
                {repair.label}
              </button>
            )}
          </p>
        ) : (
          <p>
            {update
              ? 'Update this design or keep both versions.'
              : saved
                ? 'This design has manual edits. The builder will make a new copy using its original settings.'
                : 'Creates a new editable design. Your current project stays in My designs.'}
          </p>
        )}
        <div>
          <button
            type="button"
            className="bin-return bin-link"
            aria-label="Back to preview"
            onClick={() => document.querySelector('.bin-workbench')?.scrollTo({ top: 0 })}
          >
            <Box size={17} />
          </button>
          <button className="soft" onClick={() => ed.show(null)}>
            Cancel
          </button>
          {update && (
            <button className="soft" disabled={!plan} onClick={() => create(false)}>
              Create copy
            </button>
          )}
          <button className="primary" disabled={!plan} onClick={() => create(update)}>
            {update ? <Check size={16} /> : <Plus size={16} />}
            {update ? 'Update bin' : 'Create design'}
          </button>
        </div>
      </div>
    </>
  )
}
