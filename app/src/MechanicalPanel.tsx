import { useMemo, useRef, useState } from 'react'
import { Box, Check, Plus, RotateCcw, TriangleAlert, Crosshair, ArrowUp } from 'lucide-react'
import { ed } from './store'
import { Miniature } from './Miniature'
import { GearMotion } from './GearMotion'
import { GearInputs, HardwareInputs, Size } from './PartInputs'
import { defaultGear, gearPlan } from './gearPart'
import { defaultHardware, hardwarePlan, hardwareSizes, hardwareHole } from './hardware'
import { partFor, type PartRecipe, type BuiltPart } from './mechanicalRecords'
import { emptyDesign, originSeat, canUpdatePart, mechanicalChange, partDesign, partTitle } from './mechanical'
import { faceSeat, holeSeats, placeParts, type PartSeat } from './partPlacement'
import { boundingBox, mergeBoundingBoxes } from './measurements'
import { exampleSolids } from './kernel'
import { expand, round, type Drawing, type SolidMesh } from './model'

type Target = 'new' | 'insert' | 'update'
type Mount = { label: string; seats: PartSeat[] }
type View = 'Part' | 'Assembly' | 'Motion'

function placements(doc: Drawing, meshes: SolidMesh[]) {
  const choices: Mount[] = []
  const selected = ed.sel
  const visible = new Set(meshes.map((m) => m.id))
  const groups = new Set<string>()
  function add(group: Mount) {
    const signature = JSON.stringify(group.seats.map(({ name, ...xyz }) => xyz))
    if (groups.has(signature)) return
    groups.add(signature)
    choices.push(group)
  }
  if (ed.builderReference) {
    try {
      const ref = faceSeat(ed.builderReference)
      add({ seats: [ref], label: ref.name + (ref.diameter ? ' · Ø' + round(ref.diameter) : '') })
    } catch {
      /* Keep the explicit coordinates option if a pick has gone stale. */
    }
  }
  for (const f of [selected, ...doc.features]) {
    if (!f || f.op !== 'cut' || f.shape !== 'circle' || f.hidden || !visible.has(f.body)) continue
    const seats = holeSeats(doc, f, meshes)
    if (seats.length)
      add({
        seats,
        label:
          f.name + ' · ' + (seats.length > 1 ? seats.length + ' × ' : '') + 'Ø' + round(seats[0].diameter!),
      })
  }
  return choices
}
function fitSize(seat?: PartSeat) {
  const bore = seat?.diameter
  if (!bore) return defaultHardware.size
  return (
    hardwareSizes
      .filter(
        (n) => n <= bore && (!seat.recess || hardwarePlan({ ...defaultHardware, size: n }).head <= seat.recess),
      )
      .sort(
        (a, b) => Math.abs(hardwareHole(a).diameter - bore) - Math.abs(hardwareHole(b).diameter - bore),
      )[0] ?? defaultHardware.size
  )
}
function build(
  recipe: PartRecipe,
  seats: PartSeat[],
  angle: number,
  target: Target,
  doc: Drawing,
  record?: BuiltPart,
) {
  try {
    const gears = recipe.kind === 'gear' ? gearPlan(recipe.spec) : undefined
    const hardware = recipe.kind === 'hardware' ? hardwarePlan(recipe.spec) : undefined
    const source = (gears || hardware)!.features
    const count =
      seats.length * source.length +
      (target === 'new' ? 0 : doc.features.length) -
      (target === 'update' ? record!.ids.length : 0)
    if (count > 500) throw Error('This project would exceed 500 items. Choose fewer locations or a new design.')
    if (!Number.isFinite(angle) || Math.abs(angle) > 360)
      throw Error('Rotation must be between −360° and 360°.')
    const placed = placeParts(emptyDesign(''), source, seats, angle).features!
    const meshes = exampleSolids(expand(placed))
    if (meshes.length !== seats.length * (gears?.gears.length || 1) || meshes.some((m) => !(m.volume > 0)))
      throw Error('Check dimensions. A closed solid could not be built.')
    const colors = new Map(
      meshes.map((m, i) => [m.id, gears ? (i === 0 ? [130, 185, 245] : [245, 189, 117]) : [126, 164, 213]]),
    )
    return { gears, hardware, meshes, colors, isolated: hardware ? meshes.slice(0, 1) : meshes }
  } catch (e) {
    return { error: (e as Error).message || 'Check the dimensions.' }
  }
}

function describeFit(recipe: PartRecipe, seat: PartSeat) {
  if (recipe.kind !== 'hardware' || !seat.diameter) return
  const { kind, size } = recipe.spec
  const model = hardwarePlan(recipe.spec)
  if ((kind === 'socket' || kind === 'hex') && size > seat.diameter)
    return 'The shank is wider than the hole. Choose a smaller screw.'
  if (seat.recess && model.width > seat.recess)
    return 'The part is wider than the recess. Check the head or washer size.'
  if (model.head <= seat.diameter) return 'The part may pass through this opening. Check the bearing surface.'
}

export function MechanicalPanel({ kind }: { kind: PartRecipe['kind'] }) {
  const doc = useRef(ed.doc).current
  const saved = useMemo(() => {
    const p = partFor(doc)
    return p?.kind === kind ? p : undefined
  }, [doc, kind])
  const editable = useMemo(() => saved && canUpdatePart(doc, saved), [doc, saved])
  const scene = useRef(ed.stage?.meshes || []).current
  const mounts = useMemo(() => placements(doc, scene), [doc, scene])
  const [location, pick] = useState(kind === 'hardware' && mounts.length ? 0 : -1)
  const [which, choose] = useState(-1)
  const [target, setTarget] = useState<Target>(
    editable ? 'update' : !saved && kind === 'hardware' && mounts.length ? 'insert' : 'new',
  )
  const [recipe, change] = useState<PartRecipe>(() =>
    kind === 'gear'
      ? { kind, spec: saved?.kind === 'gear' ? saved.spec : defaultGear }
      : {
          kind,
          spec:
            saved?.kind === 'hardware'
              ? saved.spec
              : { ...defaultHardware, size: fitSize(mounts[0]?.seats[0]) },
        },
  )
  const [angle, setAngle] = useState(saved?.angle || 0)
  const [offset, lift] = useState(0)
  const [manual, setManual] = useState<PartSeat>(() => {
    const bounds = mergeBoundingBoxes(scene.map((s) => boundingBox(s.positions)))
    return { ...originSeat, x: bounds.empty ? 0 : Math.ceil(bounds.max[0] + (kind === 'gear' ? 24 : 16)) }
  })
  const [view, selectView] = useState<View>(target === 'new' ? 'Part' : 'Assembly')
  const [spin, setSpin] = useState(24)
  const [problem, report] = useState('')
  const mount = mounts[location]
  const seats = useMemo(() => {
    if (target === 'new') return [originSeat]
    if (target === 'update') return saved!.seats
    if (!mount) return [manual]
    const places = which === -1 && kind === 'hardware' ? mount.seats : [mount.seats[Math.max(0, which)]]
    return places.map((s) => ({ ...s, z: s.z + offset }))
  }, [target, saved, manual, mount, which, kind, offset])
  const result = useMemo(
    () => build(recipe, seats, angle, target, doc, saved),
    [recipe, seats, angle, target, doc, saved],
  )
  const { gears, hardware, meshes } = result
  const assembly = useMemo(
    () => meshes && [...scene.filter((m) => target !== 'update' || !saved?.ids.includes(m.id)), ...meshes],
    [meshes, target, saved, scene],
  )
  const error = result.error || problem
  const shifted =
    target === 'update' &&
    saved?.kind === 'gear' &&
    gears &&
    gears.gears.length > 1 &&
    doc.features.length > saved.ids.length &&
    (angle !== saved.angle || gears.distance !== gearPlan(saved.spec).distance)
  const warning = shifted
    ? 'The driven gear moves, but any existing shaft stays in place. Check its position in Assembly.'
    : hardware && describeFit(recipe, seats[0])
  const name = partTitle(recipe)
  const placement = target !== 'new'
  const show =
    placement && view === 'Assembly' ? 'Assembly' : kind === 'gear' && view === 'Motion' ? 'Motion' : 'Part'
  const views: View[] = ['Part']
  if (kind === 'gear') views.push('Motion')
  if (placement) views.push('Assembly')
  function destination(value: Target) {
    report('')
    setTarget(value)
    selectView(value === 'new' ? 'Part' : 'Assembly')
    if (value === 'update') setAngle(saved!.angle)
  }
  function chooseMount(index: number) {
    pick(index)
    lift(0)
    choose(-1)
    report('')
    selectView('Assembly')
    if (index >= 0 && recipe.kind === 'hardware')
      change({ ...recipe, spec: { ...recipe.spec, size: fitSize(mounts[index].seats[0]) } })
  }
  function apply() {
    if (!meshes) return
    if (doc !== ed.doc) return report('The model changed. Reopen Part builder to refresh it.')
    try {
      if (target === 'new') {
        const next = partDesign(recipe, angle)
        const used = new Set(ed.library.map((d) => d.name))
        for (let i = 2; used.has(next.name); i++) next.name = name + ' (' + i + ')'
        ed.open(next)
      } else {
        const patch = mechanicalChange(doc, recipe, seats, angle, target === 'update' ? saved : undefined)
        ed.show(null)
        ed.use('select')
        ed.excluded = new Set()
        ed.update(patch, false, true)
      }
      ed.stage?.fit()
      ed.toast(
        target === 'new'
          ? 'Created ' + name
          : target === 'update'
            ? 'Updated parts · Undo to restore'
            : 'Inserted ' + meshes.length + (meshes.length === 1 ? ' body' : ' bodies') + ' · Undo to remove',
      )
    } catch (e) {
      report((e as Error).message)
    }
  }
  const options: Target[] = editable ? ['update', 'insert', 'new'] : ['insert', 'new']
  return (
    <>
      <div className="bin-workbench mechanical">
        <section className="bin-preview" aria-label={kind === 'gear' ? 'Gear preview' : 'Hardware preview'}>
          <div className="bin-head">
            <strong>{meshes ? meshes.length + (meshes.length === 1 ? ' body' : ' bodies') : 'Preview'}</strong>
            {views.length > 1 && (
              <div className="bin-tabs">
                {views.map((v) => (
                  <button key={v} aria-pressed={show === v} onClick={() => selectView(v)}>
                    {v === 'Part' ? '3D' : v}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="bin-paper">
            {meshes ? (
              show === 'Motion' && gears ? (
                <GearMotion plan={gears} />
              ) : (
                <Miniature
                  meshes={show === 'Assembly' ? assembly! : result.isolated!}
                  colors={result.colors}
                  label={show + ' preview · ' + name}
                  angle={spin}
                  tilt={kind === 'gear' ? 53 : 34}
                  width={740}
                  height={580}
                />
              )
            ) : (
              <div className="bin-invalid">
                <TriangleAlert />
                Check the part settings
              </div>
            )}
          </div>
          {meshes && show !== 'Motion' && (
            <div className="part-spin">
              <Box size={17} />
              <input
                type="range"
                min="-180"
                max="180"
                value={spin}
                aria-label="Orbit preview"
                onChange={(e) => setSpin(Number(e.target.value))}
              />
              <button className="icon" aria-label="Reset preview view" onClick={() => setSpin(24)}>
                <RotateCcw size={16} />
              </button>
            </div>
          )}
          {meshes && (
            <div className="part-summary">
              <b>{name}</b>
              {gears && (
                <div className="part-measures">
                  {gears.gears.length === 2 && (
                    <>
                      <span>
                        Ratio <b>{round(gears.ratio)} ∶ 1</b>
                      </span>
                      <span>
                        Centers <b>{gears.distance} mm</b>
                      </span>
                    </>
                  )}
                  <span>
                    Outside Ø <b>{gears.gears.map((g) => round(g.outer)).join(' / ')} mm</b>
                  </span>
                  <span>
                    Pitch Ø <b>{gears.gears.map((g) => round(g.pitch)).join(' / ')} mm</b>
                  </span>
                </div>
              )}
              {hardware && (
                <div className="part-measures">
                  <span>
                    {recipe.kind === 'hardware' && ['hex', 'nut'].includes(recipe.spec.kind)
                      ? 'Across flats'
                      : hardware.bore
                        ? 'Outside Ø'
                        : 'Head Ø'}{' '}
                    <b>{hardware.head} mm</b>
                  </span>
                  <span>
                    Height <b>{hardware.height} mm</b>
                  </span>
                  {!!hardware.bore && (
                    <span>
                      Bore <b>Ø{hardware.bore} mm</b>
                    </span>
                  )}
                  {seats.length > 1 && (
                    <span>
                      Quantity <b>{seats.length}</b>
                    </span>
                  )}
                </div>
              )}
              {show === 'Motion' && (
                <p>Dashed circles mark the pitch diameters. Motion previews the ratio only.</p>
              )}
            </div>
          )}
        </section>
        <section className="bin-controls" onChange={() => report('')}>
          <div className="bin-head">
            <b>{kind === 'gear' ? 'Spur gears' : 'Metric hardware'}</b>
            <button
              className="bin-link"
              onClick={() => {
                change(
                  recipe.kind === 'gear'
                    ? { kind: 'gear', spec: defaultGear }
                    : { kind: 'hardware', spec: defaultHardware },
                )
                report('')
              }}
            >
              <RotateCcw size={14} /> Reset sizes
            </button>
          </div>
          {recipe.kind === 'gear' ? (
            <GearInputs
              spec={recipe.spec}
              change={(spec) => {
                change({ kind: 'gear', spec })
                report('')
              }}
            />
          ) : (
            <HardwareInputs
              spec={recipe.spec}
              change={(spec) => {
                change({ kind: 'hardware', spec })
                report('')
              }}
            />
          )}
          <div className="bin-split">
            <div className="bin-head">
              <b>Placement</b>
              <Crosshair size={16} />
            </div>
            <div className="bin-tabs bin-shapes destination">
              {options.map((v) => (
                <button key={v} aria-pressed={target === v} onClick={() => destination(v)}>
                  {v === 'new' ? 'New design' : v === 'insert' ? 'Insert here' : 'Update'}
                </button>
              ))}
            </div>
            {target === 'insert' && (
              <>
                <label className="bin-field">
                  Place at
                  <select
                    aria-label="Place at"
                    value={location}
                    onChange={(e) => chooseMount(Number(e.target.value))}
                  >
                    <option value={-1}>XYZ coordinates</option>
                    {mounts.map((m, i) => (
                      <option key={i} value={i}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </label>
                {mount && mount.seats.length > 1 && (
                  <label className="bin-field seat-list">
                    Locations
                    <select
                      aria-label="Locations"
                      value={which === -1 && kind === 'gear' ? 0 : which}
                      onChange={(e) => choose(Number(e.target.value))}
                    >
                      {kind === 'hardware' && <option value={-1}>All {mount.seats.length} holes</option>}
                      {mount.seats.map((s, i) => (
                        <option key={i} value={i}>
                          {s.name} · ({round(s.x)}, {round(s.y)})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {!mount && (
                  <div className="bin-sizes">
                    {(['x', 'y', 'z'] as const).map((k) => (
                      <Size
                        key={k}
                        label={k.toUpperCase()}
                        value={manual[k]}
                        change={(v) => setManual({ ...manual, [k]: v })}
                      />
                    ))}
                  </div>
                )}
              </>
            )}
            {placement && (
              <div className="bin-sizes two">
                {target === 'insert' && mount && <Size label="Lift from seat" value={offset} change={lift} />}
                <Size label="Rotation" unit="°" value={angle} change={setAngle} />
              </div>
            )}
            {target === 'insert' && (
              <p className="bin-help">
                {mount
                  ? 'Placement uses the current position. Moving the host later leaves these parts in place.'
                  : 'Pick a flat face or a circular rim before opening Builder to use its center.'}
              </p>
            )}
            {target === 'update' && (
              <p className="bin-help">
                Applies to {seats.length > 1 ? 'all ' + seats.length + ' locations' : 'this selection'}. Use
                Insert here to place another copy.
              </p>
            )}
          </div>
        </section>
      </div>
      <div className="bin-bottom mechanical-footer">
        {error ? (
          <p role="alert">{error}</p>
        ) : warning ? (
          <p className="fit-advice" role="status">
            {warning}
          </p>
        ) : (
          <p>
            {saved && !editable
              ? 'This part has been modified. Create a new design or insert a copy to keep those edits.'
              : target === 'new'
                ? 'Your current project stays in My designs.'
                : target === 'update'
                  ? 'Update these parts together. Undo restores the previous sizes.'
                  : 'Adds separate bodies to this design. Use Check interference to inspect for overlap.'}
          </p>
        )}
        <div>
          <button
            type="button"
            className="bin-return bin-link"
            aria-label="Back to preview"
            onClick={() =>
              document.querySelector('.mechanical:not([style*="display: none"])')?.scrollTo({ top: 0 })
            }
          >
            <ArrowUp size={18} />
          </button>
          <button className="soft" onClick={() => ed.show(null)}>
            Cancel
          </button>
          <button className="primary" disabled={!meshes} onClick={apply}>
            {target === 'update' ? <Check size={16} /> : <Plus size={16} />}
            {target === 'new'
              ? 'Create design'
              : target === 'update'
                ? kind === 'gear'
                  ? 'Update gears'
                  : 'Update hardware'
                : kind === 'gear'
                  ? 'Insert gears'
                  : 'Insert hardware'}
          </button>
        </div>
      </div>
    </>
  )
}
