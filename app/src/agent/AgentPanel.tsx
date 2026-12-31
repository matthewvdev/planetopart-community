import { workshops } from '../workshops'
import { snapshot } from '../review/snapshot'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ListOrdered,
  ChevronRight,
  Download,
  FileJson,
  LoaderCircle,
  RotateCw,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react'
import { ed } from '../store'
import { exportProject, appendDrawing } from '../files'
import { projectBlob } from '../projectIO'
import { round, uid } from '../model'
import { activeLesson } from '../tutorial'
import { compileRecipe, type Recipe } from './recipe'
import { parseDraft, draftHash, maxPaste, readRecipeFile, recipeText } from './transfer'
import { starters } from './templates'
import { Connection, CopyText } from './Connection'
import { editorBase, webEditor } from './entry'
import { prepareReview } from './reviewClient'
import { VariableReview } from './VariableReview'
import { formulaChoices } from './variableRevision'
import { ShareBodies } from './ShareBodies'
import { BuildTour } from './BuildTour'
import { ReviewView } from './ReviewView'
import type { Review } from './review'
import './agent.css'

type Props = { label: (title: string) => void; save: (blob: Blob, filename: string) => Promise<void> }
type Mode = 'setup' | 'paste' | 'review' | 'share'
type Loaded = { data: Review; model: Recipe; href: string; values: Map<string, number> }
const message = (e: unknown) => (e instanceof Error ? e.message : 'Check this draft and try again.')

export default function AgentPanel({ save, label }: Props) {
  const brief = workshops.find((w) => 'workshop:' + w.id === ed.draftStarter)
  const starter = starters.find((s) => s.id === (brief?.id || ed.draftStarter))
  const file = useRef<HTMLInputElement>(null)
  const [mode, show] = useState<Mode>(ed.draftText || starter ? 'review' : 'setup')
  const [text, write] = useState(ed.draftText || '')
  const [request, build] = useState<string | Recipe>(starter?.model || ed.draftText || '')
  const [info, set] = useState<Loaded>()
  const [walk, showWalk] = useState<number>()
  const [selected, select] = useState('')
  const [comparing, compare] = useState(false)
  const [lesson, tip] = useState(starter?.lesson || '')
  const [fields, edit] = useState<string[]>([])
  const [busy, work] = useState(mode === 'review')
  const [error, warn] = useState('')
  const [errorAtOpen, problem] = useState('')
  const title =
    walk !== undefined
      ? 'How it’s built'
      : comparing
        ? 'Compare variables'
        : brief
          ? 'Design workshop'
          : mode === 'review'
            ? 'Review model'
            : mode === 'share'
              ? 'Copy from this design'
              : mode === 'paste'
                ? 'Open a draft'
                : 'Connect agent'
  const returning = useRef(false)
  useLayoutEffect(() => {
    label(title)
    if (returning.current) {
      returning.current = false
      document.querySelector<HTMLButtonElement>('.tour-launch')?.focus({ preventScroll: true })
    }
    return () => label('')
  }, [label, title])
  useEffect(() => {
    if (mode !== 'review') return
    const ctl = new AbortController()
    const run = async () => {
      work(true)
      warn('')
      problem('')
      try {
        const plan = typeof request === 'string' ? await parseDraft(request) : compileRecipe(request)
        const data = await prepareReview(plan.recipe, ctl.signal)
        const href = editorBase() + (await draftHash(plan))
        if (ctl.signal.aborted) return
        edit((plan.recipe.variables || []).map((v) => v.formula))
        set({ data, model: plan.recipe, href, values: plan.values })
      } catch (e) {
        if (!ctl.signal.aborted) {
          warn(message(e))
          if (!info) show('paste')
        }
      } finally {
        if (!ctl.signal.aborted) work(false)
      }
    }
    run()
    return () => ctl.abort()
  }, [mode, request])
  const clear = () => {
    showWalk(undefined)
    set(undefined)
    warn('')
    select('')
    problem('')
    edit([])
    tip('')
  }
  const back = () => {
    if (brief) {
      ed.learnTab = 'workshops'
      ed.show('learn')
      return
    }
    clear()
    work(false)
    show('setup')
  }
  const go = (model: Recipe | string, lesson = '') => {
    clear()
    work(true)
    tip(lesson)
    build(model)
    show('review')
  }
  const paste = () => {
    clear()
    work(false)
    show('paste')
  }
  async function openJSON(source: File) {
    work(true)
    warn('')
    try {
      const recipe = await readRecipeFile(source)
      write(recipeText(recipe))
      go(recipe)
    } catch (e) {
      warn(message(e))
      work(false)
    }
  }
  if (mode === 'share') return <ShareBodies back={back} preview={(model) => go(model)} />
  if (mode === 'setup')
    return (
      <Connection
        review={(model) =>
          go(
            model,
            'This dial came from the MCP server. Try changing Shaft from 36 to 40 mm. Both holes should grow to 40.5 mm.',
          )
        }
        share={() => show('share')}
        start={(id) => {
          const s = starters.find((t) => t.id === id)!
          go(s.model, s.lesson)
        }}
        paste={paste}
      />
    )
  if (mode === 'paste' || !info)
    return (
      <div className="agent-inset agent-paste">
        <button className="agent-link" onClick={back}>
          <ArrowLeft size={16} />
          Connection settings
        </button>
        {mode === 'review' && !error ? (
          <div role="status" className="agent-loading">
            <LoaderCircle size={26} />
            Building your preview on this device…
          </div>
        ) : (
          <>
            <h2>Review a draft</h2>
            <p>
              Paste a link or choose a model JSON file from your agent. Review it here before changing any
              project.
            </p>
            <textarea
              aria-label="Draft link or model JSON"
              maxLength={maxPaste}
              rows={7}
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="none"
              value={text}
              onChange={(e) => {
                write(e.target.value)
                warn('')
                show('paste')
              }}
              placeholder="Paste a draft link or model JSON"
            />
            {error && (
              <p role="alert" className="agent-alert">
                {error}
              </p>
            )}
            <div className="agent-row">
              <button className="agent-action" disabled={!text.trim() || busy} onClick={() => go(text)}>
                Review draft <ArrowRight size={16} />
              </button>
              <input
                hidden
                ref={file}
                type="file"
                aria-label="Model JSON file"
                accept="application/json,.json"
                onChange={(e) => {
                  const selected = e.currentTarget.files?.[0]
                  e.currentTarget.value = ''
                  if (selected) void openJSON(selected)
                }}
              />
              <button className="agent-secondary" disabled={busy} onClick={() => file.current?.click()}>
                <FileJson size={16} />
                Choose JSON file
              </button>
            </div>
            <p>
              If the link was cut short, ask your agent for a .json file containing the PlaneToPart recipe.
              Files open locally.
            </p>
          </>
        )}
      </div>
    )
  const { model, data, href, values } = info
  const { doc, meshes, notices, checked } = data
  const variables = model.variables || []
  const changed = variables.some((v, i) => v.formula !== fields[i])
  const valid = !busy && !changed && !error
  const reset = () => {
    edit(variables.map((v) => v.formula))
    warn('')
  }
  const rebuild = () => {
    work(true)
    build({ ...model, variables: variables.map((v, i) => ({ ...v, formula: fields[i] })) })
  }
  const focus = (id: string) => select(selected === id ? '' : id)
  const update = (i: number, value: string) => {
    edit(fields.map((prev, n) => (i === n ? value : prev)))
    warn('')
  }
  const insertable = !brief && !ed.homeOpen && !ed.builderIssue && !activeLesson()
  const options = insertable && valid && !ed.excluded.size ? formulaChoices(ed.doc, doc) : []
  if (comparing && options.length) return <VariableReview choices={options} exit={() => compare(false)} />
  const commit = (merge: boolean, at?: string) => {
    if (!valid || (merge && !insertable)) return
    try {
      const project = {
        ...doc,
        selected: brief?.focus || at || selected || doc.selected,
        id: uid(),
        modified: Date.now(),
      }
      let body = project.selected
      if (merge) {
        const patch = appendDrawing(ed.doc, project)
        projectBlob({ ...ed.doc, ...patch })
        body = patch.selected!
        ed.show(null)
        ed.demo = undefined
        ed.use('select')
        ed.update(patch)
      } else {
        projectBlob(project)
        const reference = snapshot(project, meshes)
        ed.open(project)
        ed.reviewOrigin = reference
        if (at) ed.sideOpen = true
      }
      ed.draftText = ed.draftStarter = undefined
      const first = project.parameters?.variables[0]?.name
      const workshop = brief ? { id: brief.id } : undefined
      ed.handoff = { workshop, id: ed.doc.id, count: meshes.length, variable: !merge ? first : undefined, body }
      ed.notify()
      ed.stage?.fit()
    } catch (e) {
      problem(message(e))
    }
  }
  if (walk !== undefined && valid)
    return (
      <BuildTour
        data={data}
        model={model}
        start={walk}
        workshop={!!brief}
        back={() => {
          returning.current = true
          showWalk(undefined)
        }}
        open={(id) => commit(false, brief ? undefined : id)}
        problem={errorAtOpen}
      />
    )
  const download = async (json = false) => {
    const file = doc.name.replace(/[^\p{L}\p{N}_ .-]/gu, '_')
    try {
      if (json) await save(new Blob([recipeText(model)], { type: 'application/json' }), file + '.draft.json')
      else await save(exportProject(doc), file + '.planetopart')
    } catch (e) {
      problem(message(e))
    }
  }
  return (
    <>
      <div className="agent-inset agent-review">
        <div className="review-heading">
          <button className="agent-link" onClick={back}>
            <ArrowLeft size={15} />
            {brief ? 'Workshops' : 'Setup'}
          </button>
          <h2>{doc.name}</h2>
          <span>
            {meshes.length} {meshes.length === 1 ? 'body' : 'bodies'} · {doc.features.length} features ·{' '}
            {doc.parameters?.links.length || 0} links
          </span>
        </div>
        <div className="review-columns">
          <section className="review-left">
            <ReviewView key={doc.id} review={data} selected={selected} choose={focus} />
            <div className="review-caption">
              <button className="agent-link tour-launch" disabled={!valid} onClick={() => showWalk(0)}>
                <ListOrdered size={16} /> How it’s built
              </button>
              <button className="agent-link" disabled={!valid} onClick={() => download()}>
                <Download size={16} />
                Save project
              </button>
            </div>
            <p className="review-hint">Drag to rotate. Choose a part to highlight it.</p>
            {!!options.length && (
              <div className="revision-offer">
                <b>
                  {options.length === 1 ? 'One formula differs' : options.length + ' formulas differ'} in{' '}
                  {ed.doc.name}
                </b>
                <p>Try selected formulas on your current design. Keep your parts and manual edits.</p>
                <button className="agent-link" onClick={() => compare(true)}>
                  Compare variables <ArrowRight size={15} />
                </button>
              </div>
            )}
            {brief ? (
              <p className="review-lesson">
                <b>{brief.title}</b> · {brief.goal} {brief.predict} Start the workshop to edit the model with{' '}
                {brief.tool}.
              </p>
            ) : (
              !!lesson && <p className="review-lesson">{lesson}</p>
            )}
          </section>
          <section className="review-right" aria-label="Model details">
            <h3>Separate bodies</h3>
            <div className="review-parts">
              {meshes.map((m) => {
                const f = doc.features.find((f) => f.id === m.id)!
                const type = f.loft
                  ? 'Loft'
                  : f.mesh
                    ? f.mesh.layers
                      ? 'Sculpt · ' +
                        f.mesh.layers.items.length +
                        (f.mesh.layers.items.length === 1 ? ' layer' : ' layers')
                      : 'Sculpt'
                    : f.revolve
                      ? 'Revolve'
                      : f.shape === 'polygon'
                        ? 'Profile'
                        : f.shell
                          ? 'Shell'
                          : f.shape === 'circle'
                            ? 'Cylinder'
                            : 'Box'
                return (
                  <button key={m.id} aria-pressed={selected === m.id} onClick={() => focus(m.id)}>
                    <i style={{ backgroundColor: f.color }} />
                    <span>{f.name}</span>
                    <small>{type}</small>
                  </button>
                )
              })}
            </div>
            {selected && (
              <div className="review-features">
                {doc.features
                  .filter((f) => f.body === selected)
                  .map((f) => (
                    <button
                      key={f.id}
                      disabled={!valid}
                      aria-label={'Show build step for ' + f.name}
                      onClick={() => showWalk(doc.features.indexOf(f))}
                    >
                      <span>
                        <b>{f.name}</b>
                        <small>
                          {f.op === 'new' ? '' : f.op + ' · '}
                          {f.shape === 'circle' ? 'Ø' + f.w : f.w + ' × ' + f.d}
                          {f.through ? ' through' : f.revolve ? '' : ' × ' + f.h} mm
                          {f.revolve ? ' · ' + f.revolve.angle + '°' : ''}
                          {f.pattern ? ' · ' + (f.pattern.count ?? 4) + ' places' : ''}
                        </small>
                      </span>
                      <ChevronRight size={15} />
                    </button>
                  ))}
              </div>
            )}
            {!!variables.length && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!busy && changed) rebuild()
                }}
              >
                <h3>
                  Variables <small>mm by default</small>
                </h3>
                {variables.map((v, i) => (
                  <label key={v.name} className="review-variable">
                    <span>{v.name}</span>
                    <input
                      aria-label={v.name + ' formula'}
                      autoComplete="off"
                      spellCheck={false}
                      autoCapitalize="none"
                      maxLength={100}
                      readOnly={!!brief}
                      disabled={busy}
                      value={fields[i] ?? ''}
                      onChange={(e) => update(i, e.target.value)}
                    />
                    <output>{changed ? '—' : round(values.get(v.name.toLowerCase())!)}</output>
                  </label>
                ))}
                {(changed || busy || !!error) && (
                  <div className="review-rebuild">
                    <button className="agent-link" type="button" disabled={busy} onClick={reset}>
                      Reset
                    </button>
                    <button className="agent-secondary" disabled={busy} type="submit">
                      <RotateCw size={14} />
                      {busy ? 'Building…' : 'Rebuild preview'}
                    </button>
                  </div>
                )}
                {error && (
                  <p role="alert" className="agent-alert">
                    {error}
                  </p>
                )}
              </form>
            )}
            <div className="review-checks">
              <b>
                <ShieldCheck size={15} /> {meshes.length} solid {meshes.length === 1 ? 'body' : 'bodies'} ·{' '}
                {checked} {checked === 1 ? 'pair' : 'pairs'} checked
              </b>
              {notices.map((issue, i) => (
                <p key={i}>
                  <TriangleAlert size={15} />
                  {issue}
                </p>
              ))}
              <span>
                Preview checks use the visible mesh. Verify clearances and dimensions before making a part.
              </span>
            </div>
          </section>
        </div>
        <details className="review-share">
          <summary>Share this draft or ask for a revision</summary>
          <p>
            Anyone with this link or recipe can see the whole draft. The link captures this preview only. Later
            edits stay in your project.
          </p>
          {valid ? (
            <div>
              {webEditor && <CopyText text={href} label="Copy draft link" />}
              <CopyText text={recipeText(model)} label="Copy model JSON" />
              <button className="agent-link" onClick={() => download(true)}>
                <Download size={15} />
                Save JSON
              </button>
            </div>
          ) : (
            <p>Rebuild the preview before sharing.</p>
          )}
        </details>
        {errorAtOpen && (
          <p role="alert" className="agent-alert">
            {errorAtOpen}
          </p>
        )}
      </div>
      <div className="agent-commit">
        <span role="status">
          {busy ? 'Rebuilding…' : changed ? 'Rebuild to apply changes.' : 'Original designs stay saved.'}
        </span>
        {insertable && (
          <button
            className="agent-secondary"
            disabled={!valid}
            title={'Add to ' + ed.doc.name + ' at the current coordinates'}
            onClick={() => commit(true)}
          >
            Insert into current
          </button>
        )}
        <button className="agent-action" disabled={!valid} onClick={() => commit(false)}>
          <Check size={17} />
          {brief ? 'Start workshop' : 'Open editable copy'}
        </button>
      </div>
    </>
  )
}
