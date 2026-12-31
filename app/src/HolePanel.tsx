import { useState } from 'react'
import { ArrowLeft, Maximize, CircleDot, Check, Trash2, X, Plus, ChevronDown } from 'lucide-react'
import {
  type HoleDraft,
  placeCenter,
  removeCenter,
  circleMode,
  holeCoordinates,
  editHoleCoordinate,
  mirrorHolePlacement,
  mirroredCenters,
} from './holes'
import { faceName } from './faces'
import { headDepth, type Drill } from './drill'
import { round } from './model'
import { NumberBox } from './Fields'
import { ed } from './store'
import { hardwareSizes, hardwareHole, holePreset, type Clearance } from './hardware'
import './holePresets.css'

function Profile({ d }: { d: HoleDraft }) {
  const { style, head } = d.drill
  const sink = style === 'sink'
  const r = Math.min(47, Math.max(7, (47 * d.diameter) / head))
  const R = style === 'plain' ? r : 47
  const depth = style === 'plain' ? 0 : Math.min(41, Math.max(10, (headDepth(d.drill, d.diameter) * 94) / head))
  const h = d.through ? 70 : 51
  const side = (sign: number) =>
    `M${sign * 117} 0H${sign * R} L${sign * (sink ? r : R)} ${depth} H${r * sign} V${h} H${d.through ? 117 * sign : 0} V70 H${117 * sign}Z`
  return (
    <svg
      className="hole-profile"
      viewBox="-130 -11 260 95"
      role="img"
      aria-label={
        (style === 'bore' ? 'Counterbore' : sink ? 'Countersink' : 'Straight') +
        (d.through ? ' through hole' : ' blind hole')
      }
    >
      <path fill="#dce7fe" stroke="#4063a6" strokeWidth="1.3" d={side(1) + side(-1)} />
      <path stroke="#7892bf" strokeDasharray="8 2 2 2" d="M0 -9V78" />
      <path stroke="#2a61e7" d={`M-${r} 42H${r}m-5 -3l5 3 -5 3M-${r - 5} 39l-5 3 5 3`} fill="none" />
    </svg>
  )
}

export function HolePanel({ d }: { d: HoleDraft }) {
  const { drill, existing, centers, active } = d
  const change = (patch: Partial<HoleDraft>) => ed.setHoles({ ...d, ...patch, error: undefined })
  // Only dimensions go into the project. Recover a matching preset on reopen,
  // and release it immediately when a diameter or recess is edited by hand.
  const [preset, selectPreset] = useState(() => holePreset(d.diameter, drill))
  const manual = (patch: Partial<HoleDraft>) => {
    selectPreset(undefined)
    change(patch)
  }
  const applyPreset = (size: number, fit: Clearance, style = drill.style) => {
    if (!size) return selectPreset(undefined)
    const { diameter, head, depth } = hardwareHole(size, fit)
    selectPreset({ size, fit })
    change({ diameter, drill: { ...drill, style, head, depth } })
  }
  const changeStyle = (style: Drill['style']) => {
    if (preset && style !== 'sink') return applyPreset(preset.size, preset.fit, style)
    manual({ drill: { ...drill, style, head: drill.head > d.diameter ? drill.head : round(2 * d.diameter) } })
  }
  const set = (patch: Partial<Drill>) => manual({ drill: { ...drill, ...patch } })
  const point = holeCoordinates(d)
  const extra = mirroredCenters(d).length
  const styles = ['plain', 'bore', 'sink'] as const
  const circle = d.circle
  const editCircle = (p: Partial<NonNullable<HoleDraft['circle']>>) => change({ circle: { ...circle!, ...p } })
  const complete = circle
    ? existing
      ? 'Update circle'
      : 'Cut ' + circle.count + ' holes'
    : existing
      ? 'Update hole'
      : centers.length > 1
        ? 'Cut ' + centers.length + ' holes'
        : 'Cut hole'
  const names = ['Simple', 'Counterbore', 'Countersink']
  return (
    <section className="loft-panel hole-panel" aria-label="Hole settings">
      <div className="section-h">
        <CircleDot size={18} />
        {existing ? 'Edit hole' : 'Hole'}
        <div className="spacer" />
        <button className="icon" title="Fit part" onClick={() => ed.stage?.fit()}>
          <Maximize size={16} />
        </button>
        <button className="icon" title="Cancel hole" onClick={() => ed.use('select')}>
          <X />
        </button>
      </div>
      <div className="loft-scroll">
        <div className="tabs hole-styles">
          {styles.map((style, i) => (
            <button
              key={style}
              className={style === drill.style ? 'on' : ''}
              aria-pressed={drill.style === style}
              onClick={() => changeStyle(style)}
            >
              {names[i]}
            </button>
          ))}
        </div>
        {centers.length <= 1 && (!existing?.pattern || existing.pattern.count !== undefined) && (
          <div className="tabs drill-layout">
            <button
              aria-pressed={!circle}
              className={!circle ? 'on' : ''}
              onClick={() => ed.setHoles(circleMode(d, false))}
            >
              Individual
            </button>
            <button
              aria-pressed={!!circle}
              className={circle ? 'on' : ''}
              onClick={() => !circle && ed.setHoles(circleMode(d, true))}
            >
              Bolt circle
            </button>
          </div>
        )}
        {drill.style !== 'sink' && (
          <div className="hole-presets">
            <div className="loft-fields">
              <div className="loft-field">
                <span>Metric screw</span>
                <label className="choice">
                  <select
                    aria-label="Metric screw size"
                    value={preset?.size ?? ''}
                    onChange={(e) => applyPreset(Number(e.target.value), preset?.fit ?? 'normal')}
                  >
                    <option value="">Custom</option>
                    {hardwareSizes.map((size) => (
                      <option key={size} value={size}>
                        M{size}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={14} />
                </label>
              </div>
              <div className="loft-field">
                <span>Clearance</span>
                <label className="choice">
                  <select
                    aria-label="Screw clearance"
                    disabled={!preset}
                    value={preset?.fit ?? ''}
                    onChange={(e) => preset && applyPreset(preset.size, e.target.value as Clearance)}
                  >
                    {!preset && <option value="">Manual</option>}
                    <option value="close">Close</option>
                    <option value="normal">Normal</option>
                    <option value="loose">Loose</option>
                  </select>
                  <ChevronDown size={14} />
                </label>
              </div>
            </div>
            {preset && (
              <p role="status">
                Ø{d.diameter} mm
                {drill.style === 'bore'
                  ? ' · Cap seat Ø' + drill.head + ' × ' + drill.depth + ' mm'
                  : ' · ' + round(d.diameter - preset.size) + ' mm total clearance'}
              </p>
            )}
          </div>
        )}
        {circle && (
          <div className="loft-fields pitch-controls">
            <div className="loft-field">
              <span>Pitch diameter</span>
              <NumberBox
                label="Pitch diameter"
                min={0.1}
                value={circle.diameter}
                onChange={(diameter) => editCircle({ diameter })}
              />
            </div>
            <div className="loft-field">
              <span>Hole count</span>
              <NumberBox
                label="Hole count"
                min={2}
                max={64}
                unit=""
                value={circle.count}
                onChange={(count) => editCircle({ count })}
              />
            </div>
            <div className="loft-field">
              <span>Start angle</span>
              <NumberBox
                label="Start angle"
                min={-360}
                max={360}
                unit="°"
                value={circle.angle}
                onChange={(angle) => editCircle({ angle: round(angle % 360) })}
              />
            </div>
            <div className="loft-field">
              <span>Equal spacing</span>
              <output className="pitch-spacing">{round(360 / circle.count)}°</output>
            </div>
          </div>
        )}
        {!circle && <Profile d={d} />}
        <div className="loft-fields">
          <div className="loft-field">
            <span>Diameter</span>
            <NumberBox
              min={0.1}
              label="Hole diameter"
              value={d.diameter}
              onChange={(diameter) =>
                manual({
                  diameter,
                  drill: { ...drill, head: drill.head > diameter ? drill.head : round(diameter * 2) },
                })
              }
            />
          </div>
          <div className="loft-field">
            <span>Extent</span>
            <div className="tabs">
              <button className={d.through ? 'on' : ''} onClick={() => change({ through: true })}>
                Through
              </button>
              <button className={!d.through ? 'on' : ''} onClick={() => change({ through: false })}>
                Blind
              </button>
            </div>
          </div>
          {!d.through && (
            <div className="loft-field">
              <span>Hole depth</span>
              <NumberBox
                label="Hole depth"
                min={0.1}
                value={d.length}
                onChange={(length) => change({ length })}
              />
            </div>
          )}
          {drill.style !== 'plain' && (
            <>
              <div className="loft-field">
                <span>Head diameter</span>
                <NumberBox
                  label="Head diameter"
                  min={d.diameter + 0.01}
                  value={drill.head}
                  onChange={(head) => set({ head })}
                />
              </div>
              {drill.style === 'bore' ? (
                <div className="loft-field">
                  <span>Recess depth</span>
                  <NumberBox
                    label="Recess depth"
                    min={0.1}
                    value={drill.depth}
                    onChange={(depth) => set({ depth })}
                  />
                </div>
              ) : (
                <div className="loft-field">
                  <span>Included angle</span>
                  <NumberBox
                    label="Included angle"
                    min={15}
                    max={165}
                    unit="°"
                    value={drill.angle}
                    onChange={(angle) => set({ angle })}
                  />
                </div>
              )}
            </>
          )}
        </div>
        {drill.style === 'sink' && <p>Cone depth · {round(headDepth(drill, d.diameter))} mm</p>}
        <div className="hole-positions">
          <strong>{faceName(ed.fs, d.face)}</strong>
          <p>
            {d.orbit
              ? 'Drag to inspect the preview.'
              : circle
                ? 'Drag the center to move the circle. Drag any hole to set pitch and angle.'
                : existing
                  ? 'Tap a new center or change the coordinates.'
                  : 'Tap to place centers. Drag a center to move it.'}
          </p>
          {!circle && centers.length > 0 && (
            <div className="hole-chips">
              {centers.map((p, i) => (
                <button
                  key={i}
                  title={'Center ' + (i + 1)}
                  className={i === active ? 'primary' : 'soft'}
                  onClick={() => change({ active: i })}
                >
                  {i + 1}
                </button>
              ))}
              {!existing && (
                <button className="icon" title="Remove center" onClick={() => ed.setHoles(removeCenter(d))}>
                  <Trash2 size={16} />
                </button>
              )}
            </div>
          )}
          {point && (
            <div className="tabs hole-origin" role="group" aria-label="Hole coordinates">
              <button
                className={d.fromCenter ? '' : 'on'}
                aria-pressed={!d.fromCenter}
                onClick={() => change({ fromCenter: false })}
              >
                Plane origin
              </button>
              <button
                className={d.fromCenter ? 'on' : ''}
                aria-pressed={!!d.fromCenter}
                onClick={() => change({ fromCenter: true })}
              >
                Face center
              </button>
            </div>
          )}
          {point && (
            <div className="loft-fields">
              {(['X', 'Y'] as const).map((axis, i) => (
                <div className="loft-field" key={axis}>
                  <span>
                    {d.fromCenter ? 'Offset' : 'Center'} {axis}
                  </span>
                  <NumberBox
                    label={(d.fromCenter ? 'Hole offset ' : 'Hole center ') + axis}
                    value={point[i]}
                    onChange={(v) => ed.setHoles(editHoleCoordinate(d, i, v))}
                  />
                </div>
              ))}
            </div>
          )}
          {extra > 0 && (
            <button className="soft" onClick={() => ed.setHoles(mirrorHolePlacement(d))}>
              <Plus size={15} />
              {extra === 3 ? 'Mirror to four corners' : 'Mirror across center'}
            </button>
          )}
          {(!existing || circle) && (
            <button className="soft" onClick={() => ed.setHoles(placeCenter(d, d.face.center))}>
              <Plus size={15} /> At face center
            </button>
          )}
        </div>
      </div>
      {d.warning && (
        <p role="alert" className="hole-error">
          {d.warning}
        </p>
      )}
      {d.error && (
        <p className="hole-error" role="alert">
          {d.error}
        </p>
      )}
      <div className="loft-apply">
        <button disabled={!centers.length} className="soft" onClick={() => ed.toggleHoles()}>
          {d.orbit ? (
            <>
              <ArrowLeft size={15} /> Place
            </>
          ) : (
            'Preview'
          )}
        </button>
        <button className="primary" disabled={!centers.length || !!d.error} onClick={() => ed.applyHoles()}>
          <Check size={16} />
          {d.warning ? 'Allow breakthrough' : complete}
        </button>
      </div>
    </section>
  )
}
