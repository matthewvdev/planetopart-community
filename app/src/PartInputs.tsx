import { useRef, useState } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import { dimension } from './dimension'
import type { GearSpec } from './gearPart'
import { hardwareSizes, type HardwareSpec } from './hardware'
import { hardwareNames } from './mechanical'

export function Size({
  label,
  value,
  change,
  unit = 'mm',
}: {
  label: string
  value: number
  change: (n: number) => void
  unit?: string
}) {
  const [raw, write] = useState<string>()
  const original = useRef(value)
  const parse = (text: string) =>
    unit === '' ? (/^\d+$/.test(text.trim()) ? Number(text) : NaN) : dimension(text, unit)
  const typed = raw !== undefined && Object.is(parse(raw), value)
  return (
    <label className="bin-field">
      <span>{label}</span>
      <span className="bin-numeric">
        <input
          value={typed ? raw : Number.isFinite(value) ? String(value) : ''}
          aria-label={label}
          maxLength={44}
          aria-invalid={!Number.isFinite(value)}
          autoComplete="off"
          spellCheck={false}
          inputMode={unit ? 'decimal' : 'numeric'}
          onFocus={(e) => {
            original.current = value
            e.target.select()
          }}
          onBlur={() => {
            if (Number.isFinite(value)) write(undefined)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || e.key === 'Enter') {
              e.preventDefault()
              e.stopPropagation()
              if (e.key === 'Escape') {
                change(original.current)
                write(undefined)
              }
              e.currentTarget.blur()
            }
          }}
          onChange={(e) => {
            write(e.target.value)
            change(parse(e.target.value))
          }}
        />
        {unit && <small>{unit}</small>}
      </span>
    </label>
  )
}

export function GearInputs({ spec: g, change }: { spec: GearSpec; change: (s: GearSpec) => void }) {
  const patch = (x: Partial<GearSpec>) => change({ ...g, ...x })
  const field = (label: string, key: Exclude<keyof GearSpec, 'pair'>, unit = 'mm') => (
    <Size label={label} value={g[key]} unit={unit} change={(v) => patch({ [key]: v })} />
  )
  return (
    <>
      <div className="bin-tabs bin-shapes">
        <button
          aria-pressed={!g.pair}
          onClick={() =>
            patch({
              pair: false,
              driven: Number.isInteger(g.driven) && g.driven >= 12 && g.driven <= 80 ? g.driven : 40,
              drivenBore:
                g.drivenBore === 0 || (g.drivenBore >= 0.1 && g.drivenBore <= 10000)
                  ? Number(g.drivenBore.toFixed(3))
                  : 8,
            })
          }
        >
          Single gear
        </button>
        <button aria-pressed={g.pair} onClick={() => patch({ pair: true })}>
          Gear pair
        </button>
      </div>
      <div className="bin-sizes two">
        {field('Driver teeth', 'teeth', '')}
        {field('Driver bore', 'bore')}
      </div>
      {g.pair && (
        <>
          <div className="bin-sizes two">
            {field('Driven teeth', 'driven', '')}
            {field('Driven bore', 'drivenBore')}
          </div>
          <div className="gear-presets">
            {[1, 2, 3].map((r) => (
              <button
                key={r}
                disabled={!Number.isInteger(g.teeth) || g.teeth * r > 80 || g.teeth < 12}
                aria-label={'Set ratio ' + r + ' to 1'}
                aria-pressed={g.driven === r * g.teeth}
                onClick={() => patch({ driven: g.teeth * r })}
              >
                {r}∶1
              </button>
            ))}
            <button
              aria-label="Swap gears"
              onClick={() =>
                patch({ teeth: g.driven, bore: g.drivenBore, driven: g.teeth, drivenBore: g.bore })
              }
            >
              <ArrowLeftRight size={14} />
              Swap
            </button>
          </div>
        </>
      )}
      <div className="bin-sizes two">
        {field('Module', 'module')}
        {field('Face width', 'width')}
        {field('Pressure angle', 'pressure', '°')}
        {field('Backlash', 'backlash')}
      </div>
      <p className="bin-help">
        Module sets tooth size. Face width is the thickness. Use a zero bore for a solid center. Backlash adds
        space between mating teeth.
      </p>
    </>
  )
}

export function HardwareInputs({ spec: h, change }: { spec: HardwareSpec; change: (s: HardwareSpec) => void }) {
  const screw = h.kind === 'socket' || h.kind === 'hex'
  const patch = (x: Partial<HardwareSpec>) => change({ ...h, ...x })
  return (
    <>
      <div className="hardware-options">
        {(Object.keys(hardwareNames) as HardwareSpec['kind'][]).map((kind) => (
          <button
            key={kind}
            aria-pressed={kind === h.kind}
            onClick={() => patch({ kind, length: h.length >= 1 && h.length <= 1000 ? h.length : 16 })}
          >
            <svg
              width="26"
              height="24"
              viewBox="0 0 26 24"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            >
              {kind === 'socket' ? (
                <path d="M6 2h14v7H6zM10 2v4h6V2M10 9v12h6V9" />
              ) : kind === 'hex' ? (
                <path d="M4 4l3-2h12l3 2v5H4zM9 2v7m8-7v7m-7 0v12h6V9" />
              ) : kind === 'nut' ? (
                <>
                  <path d="M8 3h10l5 9-5 9H8l-5-9z" />
                  <circle cx="13" cy="12" r="4" />
                </>
              ) : (
                <>
                  <ellipse cx="13" cy="10" rx="10" ry="6" />
                  <ellipse cx="13" cy="10" rx="5" ry="3" />
                  <path d="M3 10v4a10 6 0 0 0 20 0v-4" />
                </>
              )}
            </svg>
            {hardwareNames[kind]}
          </button>
        ))}
      </div>
      <div className="bin-sizes two">
        <label className="bin-field">
          Metric size
          <select
            aria-label="Hardware size"
            value={h.size}
            onChange={(e) => patch({ size: Number(e.target.value) })}
          >
            {hardwareSizes.map((s) => (
              <option key={s} value={s}>
                M{s}
              </option>
            ))}
          </select>
        </label>
        {screw && <Size label="Shank length" value={h.length} change={(length) => patch({ length })} />}
      </div>
      {screw && <p className="bin-help">Length is measured from the underside of the head to the tip.</p>}
      <p className="bin-help">Simplified fit models without threads. Check actual hardware before printing.</p>
    </>
  )
}
