import { useState } from 'react'
import { WatchDialogNote } from './watchDialog'
import { Check, Copy, Move } from 'lucide-react'
import { ed } from './store'
import { Choice, NumberBox } from './Fields'
import { resultGroup, resultRoot, transformBodies } from './transform'
import type { Feature } from './model'
import type { Vec3 } from './measurements'

const axes: Record<string, Vec3> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }

export function TransformPanel({ f }: { f: Feature }) {
  const root = resultRoot(ed.doc, f)
  const [offset, change] = useState<Vec3>([0, 0, 0])
  const [angle, turn] = useState(0)
  const [axis, around] = useState('z')
  const [copy, duplicate] = useState(false)
  const [others, include] = useState<string[]>(ed.batch?.ids.slice(1) ?? [])
  const [error, warn] = useState('')
  if (!root) return <p>Choose a visible body.</p>
  const choices = ed.stage?.meshes.flatMap((m) => ed.fs.filter((a) => a.id === m.id && a.id !== root.id)) || []
  const selected = [root, ...choices.filter((g) => others.includes(g.id))]
  const { locked } = resultGroup(ed.doc, selected)
  const enabled = copy || offset.some((x) => x !== 0) || angle !== 0
  const apply = () => {
    try {
      const changes = transformBodies(ed.doc, selected, { by: offset, angle, axis: axes[axis], copy })
      ed.show(null)
      ed.whole = true
      ed.update({ ...changes, selected: changes.selected || root!.id }, false, true)
      ed.stage?.fit()
    } catch (e) {
      warn((e as Error).message)
    }
  }
  return (
    <>
      <div className="tabs">
        <button
          data-watch-tab="move"
          aria-pressed={!copy}
          className={!copy ? 'on' : ''}
          onClick={() => duplicate(false)}
        >
          <Move size={15} /> Move
        </button>
        <button aria-pressed={copy} className={copy ? 'on' : ''} onClick={() => duplicate(true)}>
          <Copy size={15} /> Copy
        </button>
      </div>
      <WatchDialogNote />
      <div className="transform-list">
        <label>
          <input type="checkbox" checked disabled />
          {root.name}
        </label>
        {choices.map((a) => (
          <label key={a.id}>
            <input
              type="checkbox"
              checked={others.includes(a.id)}
              onChange={(e) =>
                include(e.target.checked ? [...others, a.id] : others.filter((id) => id !== a.id))
              }
            />
            {a.name}
          </label>
        ))}
      </div>
      <div className="fields">
        {offset.map((x, i) => (
          <div className="row" key={i}>
            <span>{'XYZ'[i]} distance</span>
            <NumberBox
              label={'Move ' + 'XYZ'[i]}
              value={x}
              onChange={(n) => change(offset.map((a, j) => (j === i ? n : a)) as Vec3)}
            />
          </div>
        ))}
        <div className="row">
          <span>Turn around</span>
          <Choice
            label="Turn around"
            value={axis}
            opts={{ x: 'X', y: 'Y', z: 'Z · Up' }}
            onChange={(s) => around(s)}
          />
        </div>
        <div className="row">
          <span>Turn by</span>
          <NumberBox label="Turn by" min={-360} max={360} unit="°" value={angle} onChange={turn} />
        </div>
      </div>
      <p>
        Distances use the world axes.{' '}
        {locked
          ? 'A sketch with level lines only turns as far as those lines allow.'
          : 'Bodies turn around the middle of the first one.'}{' '}
        Edits move the full result with its source features.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="primary wide" disabled={!enabled} onClick={apply}>
        <Check size={16} />
        {copy ? 'Copy' : 'Move'} {selected.length} {selected.length === 1 ? 'body' : 'bodies'}
      </button>
    </>
  )
}
