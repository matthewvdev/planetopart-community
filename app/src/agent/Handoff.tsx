import { workshops, workshopCheck } from '../workshops'
import { Boxes, Brush, Download, SlidersHorizontal, X } from 'lucide-react'
import { ed } from '../store'
import { exportProject } from '../files'

export function Handoff({ save }: { save: (blob: Blob, name: string) => Promise<void> }) {
  const info = ed.handoff
  if (!info || info.id !== ed.doc.id) return null
  const live = ed.doc.parameters?.variables.find((v) => v.name === info.variable)
  const focus = ed.fs.find((f) => f.id === info.body)
  if (!focus && !info.workshop) return null
  const sculpt = focus?.sculpted ? focus : undefined
  const close = () => {
    ed.handoff = undefined
    ed.notify()
  }
  const saveLocal = async () => {
    try {
      await save(exportProject(ed.doc), ed.doc.name.replace(/[^\p{L}\p{N}_ .-]/gu, '_') + '.planetopart')
    } catch (e) {
      ed.toast(e instanceof Error ? e.message : 'Could not save the project.')
    }
  }
  const session = info.workshop
  const brief = session && workshops.find((w) => w.id === session.id)
  if (session && brief) {
    const done = !ed.start && !ed.visibleError && workshopCheck(session, ed.doc)
    const missing = !ed.fs.find((f) => f.id === brief.focus && !f.hidden)
    const launch = () => {
      if (done) return ed.show('designReview')
      if (missing) return ed.undo()
      if (brief.tool === 'Sculpt') return ed.startSculpt(brief.focus)
      if (brief.tool === 'Edit loft') {
        ed.select(brief.focus)
        ed.use('loft')
        return
      }
      ed.show('variables')
    }
    return (
      <section
        className={'example-demo workshop-guide ' + (done ? 'complete' : 'running')}
        aria-label="Workshop goal"
      >
        <Boxes size={19} />
        <div role="status">
          <strong>{done ? 'Goal reached' : brief.title}</strong>
          <span>{done ? brief.result : missing ? 'Undo to bring back the workshop body.' : brief.edit}</span>
        </div>
        <button className="demo-try" onClick={launch}>
          {done ? 'Review' : missing ? 'Undo' : brief.tool}
        </button>
        <button
          className="icon"
          aria-label="End workshop"
          title="End workshop and keep the design"
          onClick={close}
        >
          <X size={16} />
        </button>
      </section>
    )
  }
  return (
    <section className="example-demo handoff" aria-label="Continue editing">
      <Boxes size={19} />
      <div>
        <strong>
          {info.count} editable {info.count === 1 ? 'body' : 'bodies'}
        </strong>
        <span>
          {live
            ? 'Change ' + live.name + ' to resize linked features.'
            : sculpt
              ? 'Choose Sculpt to shape the surface.'
              : 'Select a part to edit it.'}{' '}
          You can keep working offline.
        </span>
      </div>
      {live ? (
        <button className="demo-try" onClick={() => ed.show('variables')}>
          <SlidersHorizontal size={15} />
          Variables
        </button>
      ) : sculpt ? (
        <button className="demo-try" onClick={() => ed.startSculpt(sculpt.id)}>
          <Brush size={15} />
          Sculpt
        </button>
      ) : focus ? (
        <button
          className="demo-try"
          onClick={() => {
            ed.use('select')
            ed.select(info.body)
            ed.sideOpen = true
            ed.notify()
          }}
        >
          Show part
        </button>
      ) : null}
      <button
        className="demo-save"
        title="Save editable project"
        aria-label="Save editable project"
        onClick={saveLocal}
      >
        <Download size={18} />
        <span>Save file</span>
      </button>
      <button className="icon" aria-label="Dismiss editing tip" onClick={close}>
        <X size={16} />
      </button>
    </section>
  )
}
