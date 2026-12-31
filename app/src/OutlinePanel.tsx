import { useEffect, useRef, useState } from 'react'
import { Download, PenTool, ScanLine } from 'lucide-react'
import { ed } from './store'
import {
  profileMetrics,
  profileSketch,
  outlineDXF,
  outlineSVG,
  contourData,
  type FaceProfile,
} from './faceProfile'
import { readProfile, foreground } from './edgeClient'
import { solidExport } from './print'
import { planeName } from './planes'
import { validSketch } from './pathTypes'
import { projectBlob } from './projectIO'
import { Choice } from './Fields'
import './outline.css'

function mm(n: number) {
  return Number(n.toFixed(4)).toLocaleString('en-US', { maximumFractionDigits: 4 })
}
export function OutlinePanel({ save }: { save: (data: Blob, name: string) => Promise<void> }) {
  const [face, set] = useState<FaceProfile>()
  const [message, notify] = useState('Preparing face…')
  const [error, fail] = useState('')
  const [outer, only] = useState(false)
  const [origin, zero] = useState(false)
  const [saving, busy] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(() => {
    const ctrl = new AbortController()
    active.current = ctrl
    const request = async () => {
      const selection = ed.selection
      if (!selection || selection.kind !== 'face' || !ed.canPress)
        throw Error('Pick a planar face of a solid first.')
      const { normal, point, mesh } = selection
      const { features, combines } = solidExport(ed.doc, mesh.id)
      const data = await readProfile(
        features,
        combines,
        { point, normal, id: mesh.id },
        ctrl.signal,
        (text) => {
          if (!ctrl.signal.aborted) notify(text)
        },
      )
      if (ctrl.signal.aborted) return
      set(data)
      notify('')
    }
    request().catch((e) => {
      if (!ctrl.signal.aborted) {
        notify('')
        fail(e instanceof Error ? e.message : 'Could not read the selected face.')
      }
    })
    return () => {
      active.current = null
      ctrl.abort()
    }
  }, [])
  if (!face)
    return (
      <>
        {message && (
          <div className="job-status" role="status">
            <span>{message}</span>
            {message !== foreground && (
              <button className="soft" onClick={() => ed.show(null)}>
                Cancel
              </button>
            )}
          </div>
        )}
        {error && (
          <>
            <p className="error" role="alert">
              {error}
            </p>
            <button className="soft wide" onClick={() => ed.show(null)}>
              Back to model
            </button>
          </>
        )}
      </>
    )
  const loops = outer ? face.loops.slice(0, 1) : face.loops
  const { left, top, width, height, length, area, count } = profileMetrics(loops)
  const margin = Math.max(width, height) * 0.105
  const box = [left - margin, -top - margin, width + margin * 2, height + margin * 2].join(' ')
  const holes = face.loops.length - 1
  const issue =
    count > 512
      ? 'Sketches hold up to 512 segments. Choose the outer contour or save a file.'
      : (ed.doc.paths?.length || 0) >= 100
        ? 'This design already has 100 sketch paths. Save the outline as a file.'
        : ''
  const draw = () => {
    try {
      const path = profileSketch(face, loops)
      if (!validSketch(path)) throw Error('Choose a smaller face for this sketch.')
      const paths = [...(ed.doc.paths || []), path]
      if (ed.fs.some((f) => f.mesh)) projectBlob({ ...ed.doc, paths })
      ed.update({ paths, selected: '' })
      ed.openPath(path)
      ed.path?.choose('select')
      ed.notify()
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Could not create the sketch.')
    }
  }
  const file = async (kind: 'dxf' | 'svg') => {
    if (saving) return
    try {
      busy(true)
      fail('')
      const name = (face.name + ' - outline').replace(/[^\p{L}\p{N}_ .-]/gu, '_')
      await save(kind === 'dxf' ? outlineDXF(loops, origin) : outlineSVG(loops), name + '.' + kind)
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Could not save the outline.')
    } finally {
      busy(false)
    }
  }
  return (
    <div className="outline-body">
      <div className="contour-preview">
        <span>
          <ScanLine size={14} />
          {planeName(face.plane)}
        </span>
        <svg role="img" aria-label="Outline preview" viewBox={box} preserveAspectRatio="xMidYMid meet">
          <path
            fill="#c2d9ff"
            fillRule="evenodd"
            stroke="#164fce"
            strokeWidth="1.8"
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
            d={contourData(loops)}
          />
        </svg>
        <strong>
          {mm(width)} × {mm(height)} mm
        </strong>
      </div>
      <div className="contour-metrics" role="status">
        <div>
          <span>Profile area</span>
          <strong>{mm(area)} mm²</strong>
        </div>
        <div>
          <span>Total length</span>
          <strong>{mm(length)} mm</strong>
        </div>
      </div>
      {holes > 0 && (
        <div className="contour-choice">
          <span>Contour</span>
          <Choice
            label="Outline boundaries"
            value={outer ? 'outside' : 'all'}
            opts={{ all: 'Include ' + holes + (holes === 1 ? ' opening' : ' openings'), outside: 'Outer only' }}
            onChange={(v) => {
              only(v === 'outside')
              fail('')
            }}
          />
        </div>
      )}
      <p className={face.approximated ? 'contour-caution' : ''}>
        {face.approximated
          ? face.approximated +
            (face.approximated === 1 ? ' curved edge uses' : ' curved edges use') +
            ' short straight segments. Check the outline before cutting.'
          : 'Lines, arcs, circles and ellipses retain their shape.'}{' '}
        A new sketch stays on this plane when the body moves.
      </p>
      {issue && <p className="contour-caution">{issue}</p>}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <button className="primary wide" disabled={saving || !!issue} onClick={draw}>
        <PenTool size={17} />
        Create sketch
      </button>
      <div className="contour-files">
        <button className="soft" disabled={saving} onClick={() => file('dxf')}>
          <Download size={16} />
          Save DXF
        </button>
        <button className="soft" disabled={saving} onClick={() => file('svg')}>
          <Download size={16} />
          Save SVG
        </button>
      </div>
      <label className="contour-origin">
        <input type="checkbox" checked={origin} onChange={(event) => zero(event.target.checked)} />
        Start DXF at lower left (0, 0)
      </label>
    </div>
  )
}
