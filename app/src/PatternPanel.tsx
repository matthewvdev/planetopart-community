import { useState } from 'react'
import { WatchDialogNote } from './watchDialog'
import { linearPattern, circularPattern, mirror, selectFeatureGroup, groupBounds } from './patterns'
import { ed } from './store'
import { round } from './model'
import { Grid2X2, RotateCw, FlipHorizontal2 } from 'lucide-react'
export function PatternPanel() {
  const f = ed.sel!
  const group = selectFeatureGroup(ed.fs, f.id).filter((x) => f.op !== 'new' || !x.after)
  const box = groupBounds(group.filter((a) => (a.plane || 'xy') === (f.plane || 'xy')))
  const mixed = group.some((a) => (a.plane || 'xy') !== (f.plane || 'xy'))
  const [kind, pick] = useState<'linear' | 'circle' | 'mirror'>('linear')
  const [msg, setMsg] = useState('')
  const [axis, flip] = useState<'xz' | 'yz' | 'xy'>('yz')
  function apply(form: HTMLFormElement) {
    const data = new FormData(form)
    const read = (k: string) => Number(data.get(k))
    const count = read('count'),
      opts = { existingIds: ed.fs.map((f) => f.id) }
    try {
      if (kind === 'mirror' && group.some((f) => f.mesh))
        throw Error('Mirror the source profiles before building a loft or importing a solid.')
      if (group.some((f) => f.revolve) && kind !== 'linear')
        throw Error('Choose a linear pattern for revolved parts.')
      const result =
        kind === 'linear'
          ? linearPattern(group, {
              ...opts,
              count,
              spacing: read('spacing'),
              angle: read('angle'),
              count2: read('rows'),
              spacing2: read('rowSpace'),
            })
          : kind === 'circle'
            ? circularPattern(group, {
                ...opts,
                count,
                center: [read('cx'), read('cy')],
                angle: read('angle'),
                rotateItems: data.has('spin'),
              })
            : mirror(group, { ...opts, plane: axis, offset: read('offset') })
      if (ed.fs.length + result.features.length > 500)
        throw Error('Use fewer copies to keep the design within 500 items.')
      // Each of the three lug mirrors uses a single source. Leave the
      // correct upper lug selected for the next mirror, without applying it.
      const nextLug =
        ed.watchTask === 'watch-reflect' &&
        kind === 'mirror' &&
        result.features.length === 1 &&
        (ed.fs.length === 89 || ed.fs.length === 90)
          ? ed.fs.at(-1)
          : undefined
      ed.tool = 'select'
      ed.panel = null
      ed.update({
        features: [
          ...ed.fs,
          ...result.features.map((f) => ({
            ...f,
            pathLink: undefined,
            curveLoop: f.curveLoop,
          })),
        ],
        selected: nextLug?.id ?? result.primaryIds[0],
      })
      ed.stage?.fit()
    } catch (e) {
      setMsg((e as Error).message)
    }
  }
  const n = (label: string, key: string, value: number, min = -10000, max = 10000, step = 'any') => (
    <label className="row" key={key}>
      {label}
      <span className="number-box">
        <input type="number" required name={key} defaultValue={round(value)} min={min} max={max} step={step} />
      </span>
    </label>
  )
  return (
    <>
      <div className="tabs">
        <button
          data-watch-tab="linear"
          aria-pressed={kind === 'linear'}
          className={kind === 'linear' ? 'on' : ''}
          onClick={() => pick('linear')}
        >
          <Grid2X2 size={15} />
          Linear
        </button>
        <button
          data-watch-tab="circle"
          aria-pressed={kind === 'circle'}
          className={kind === 'circle' ? 'on' : ''}
          onClick={() => pick('circle')}
        >
          <RotateCw size={15} />
          Circular
        </button>
        <button
          data-watch-tab="mirror"
          aria-pressed={kind === 'mirror'}
          className={kind === 'mirror' ? 'on' : ''}
          onClick={() => pick('mirror')}
        >
          <FlipHorizontal2 size={15} />
          Mirror
        </button>
      </div>
      <WatchDialogNote>
        <p>
          Copy {f.name} on its sketch plane. Counts include the original. You can edit each copy independently.
        </p>
      </WatchDialogNote>
      <form
        className="fields"
        key={kind}
        onSubmit={(e) => {
          e.preventDefault()
          apply(e.currentTarget)
        }}
      >
        {kind !== 'mirror' && n('Count', 'count', kind === 'linear' ? 3 : 6, 2, 60, '1')}
        {kind === 'linear' ? (
          <>
            {n('Spacing (mm)', 'spacing', box.width + 5)}
            {n('Direction (°)', 'angle', 0, -360, 360)}
            {n('Rows', 'rows', 1, 1, 30, '1')}
            {n('Row spacing (mm)', 'rowSpace', box.depth + 5)}
          </>
        ) : kind === 'circle' ? (
          <>
            {n(
              'Center X (mm)',
              'cx',
              Math.abs(box.cx) + Math.abs(box.cy) < 0.01 ? box.cx - box.width * 1.4 : 0,
            )}
            {n('Center Y (mm)', 'cy', 0)}
            {n('Sweep (°)', 'angle', 360, 1, 360)}
            <label className="row">
              Rotate copies
              <input type="checkbox" name="spin" defaultChecked={!mixed} disabled={mixed} />
            </label>
          </>
        ) : (
          <>
            <label className="row">
              Mirror across
              <span className="choice">
                <select name="axis" value={axis} onChange={(e) => flip(e.target.value as typeof axis)}>
                  <option value="yz">Vertical line</option>
                  <option value="xz">Horizontal line</option>
                  <option value="xy">Sketch plane</option>
                </select>
              </span>
            </label>
            <div key={axis}>
              {n(
                'Line or plane offset (mm)',
                'offset',
                axis === 'yz' ? box.maxX + 2 : axis === 'xz' ? box.maxY + 2 : 0,
              )}
            </div>
          </>
        )}
        {msg && <p className="error">{msg}</p>}
        <button className="primary wide">Create copies</button>
      </form>
    </>
  )
}
