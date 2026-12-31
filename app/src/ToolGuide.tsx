import { useEffect, useRef, useState, useMemo, useLayoutEffect } from 'react'
import { ArrowRight, CircleHelp, Search, X } from 'lucide-react'
import { guideFor, guides, relatedTools, type GuideCard } from './toolCards'
import { toolSample } from './toolSamples'
import { SketchSample } from './SketchSample'
import { Miniature } from './Miniature'
import './toolGuide.css'

const EVENT = 'planetopart-tool-example'
type Request = { card: GuideCard; need?: string }
export function explainTool(label = 'Chamfer', need?: string) {
  const card = guideFor(label)
  if (card) window.dispatchEvent(new CustomEvent<Request>(EVENT, { detail: { card, need } }))
}
export function ToolQuestion({ name, need, tabIndex }: { name: string; need?: string; tabIndex?: number }) {
  if (!guideFor(name)) return null
  return (
    <button
      type="button"
      className="explain-command"
      onMouseDown={(e) => e.preventDefault()}
      tabIndex={tabIndex}
      onClick={() => explainTool(name, need)}
      aria-label={'What does ' + name + ' do?'}
      title="See before and after"
    >
      <CircleHelp size={17} />
    </button>
  )
}
function PairedDemo({ card, size }: { card: GuideCard; size: number }) {
  const kind = card[4]
  const frames = useMemo(() => toolSample(kind, size), [kind, size])
  return (
    <div className="demo-pair">
      {(['before', 'after'] as const).map((side, index) => {
        const frame = frames[side],
          caption = card[index === 0 ? 5 : 6],
          label = (index ? 'After' : 'Before') + ' · ' + caption
        return (
          <figure key={side}>
            <span>{index ? 'After' : 'Before'}</span>
            {frame ? (
              <Miniature {...frame} width={668} height={478} label={label} />
            ) : (
              <SketchSample kind={kind} label={label} done={!!index} />
            )}
            <figcaption>{caption}</figcaption>
          </figure>
        )
      })}
      <i aria-hidden="true">
        <ArrowRight size={18} />
      </i>
    </div>
  )
}
const categories = [...new Set(guides.map((g) => g[0]))]
function EdgeSection({ round, size }: { round: boolean; size: number }) {
  const r = 2.4 * size
  const edge = round ? 'A' + r + ' ' + r + ' 0 0 1 ' : 'L'
  return (
    <svg viewBox="0 0 36 36" width="33" height="33" aria-hidden="true" strokeWidth="2" strokeLinejoin="round">
      <path d="M3 4H32V33" fill="none" stroke="#8398b4" strokeDasharray="2 3" />
      <path d={'M3 33V4H' + (32 - r) + edge + '32 ' + (4 + r) + 'V33'} fill="#d7e7ff" stroke="#9fb9d9" />
      <path d={'M' + (32 - r) + ' 4' + edge + '32 ' + (4 + r)} fill="none" stroke="#1558dd" strokeWidth="3.1" />
    </svg>
  )
}
function GuideDialog({ request, done }: { request: Request; done: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [card, setCard] = useState(request.card)
  const [filter, search] = useState('')
  const [size, changeSize] = useState(5)
  const [group, name, summary, action, kind] = card
  const edges = kind === 'chamfer' || kind === 'fillet'
  const related = relatedTools[group]?.filter((label) => label !== name)
  const matches = guides.filter((c) =>
    (c[1] + ' ' + c[0] + ' ' + c[2]).toLowerCase().includes(filter.trim().toLowerCase()),
  )
  const select = (next: GuideCard) => {
    setCard(next)
    ref.current?.querySelector('.guide-detail')?.scrollTo({ top: 0 })
  }
  useLayoutEffect(() => {
    const d = ref.current!
    d.showModal()
    d.querySelector<HTMLElement>('[aria-label="Close tool guide"]')?.focus({ preventScroll: true })
    return () => d.close()
  }, [])
  useLayoutEffect(() => {
    const current = ref.current?.querySelector<HTMLButtonElement>('button[aria-current=true]')
    if (current?.offsetWidth) current.scrollIntoView({ block: 'center' })
  }, [card, filter])
  return (
    <dialog
      ref={ref}
      className="visual-guide"
      aria-label="What does this do?"
      data-tool-example=""
      onCancel={(e) => {
        e.preventDefault()
        done()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect()
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) done()
        }
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') {
          e.preventDefault()
          done()
        }
      }}
    >
      <div className="guide-top">
        <CircleHelp size={20} aria-hidden="true" />
        <b>What does this do?</b>
        <button aria-label="Close tool guide" onClick={done}>
          <X size={19} />
        </button>
      </div>
      <div className="guide-content">
        <div className="guide-browser">
          <label className="guide-search">
            <Search size={16} />
            <input
              type="search"
              aria-label="Search tool examples"
              placeholder="Find an example"
              value={filter}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && matches[0]) select(matches[0])
              }}
            />
          </label>
          <nav aria-label="Tool examples">
            {categories.map((cat) => {
              const items = matches.filter((c) => c[0] === cat)
              return items.length ? (
                <div key={cat}>
                  <strong>{cat}</strong>
                  {items.map((g) => (
                    <button key={g[1]} aria-current={g === card} onClick={() => select(g)}>
                      {g[1]}
                    </button>
                  ))}
                </div>
              ) : null
            })}
            {!matches.length && <p role="status">No matches. Try “hole” or “round”.</p>}
          </nav>
        </div>
        <label className="guide-picker">
          Tool
          <select
            aria-label="Choose a tool example"
            value={name}
            onChange={(e) => select(guideFor(e.target.value)!)}
          >
            {categories.map((cat) => (
              <optgroup label={cat} key={cat}>
                {guides
                  .filter((c) => c[0] === cat)
                  .map((c) => (
                    <option key={c[1]} value={c[1]}>
                      {c[1]}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        <div className="guide-detail" aria-live="polite">
          <div className="guide-heading">
            <span>{group}</span>
            <h2>{name}</h2>
            <p>{summary}</p>
          </div>
          <PairedDemo card={card} size={size} />
          {edges && (
            <label className="guide-adjust">
              <EdgeSection round={kind === 'fillet'} size={size} />
              <span>{kind === 'fillet' ? 'Radius' : 'Bevel'}</span>
              <input
                type="range"
                min="0.5"
                max="10"
                step="0.5"
                aria-label="Example edge size"
                aria-valuetext={size + ' mm'}
                value={size}
                onChange={(e) => changeSize(Number(e.target.value))}
              />
              <output>{size} mm</output>
            </label>
          )}
          <div className="guide-steps">
            <b>How to use it</b>
            <p>{action}</p>
            {card === request.card && request.need && (
              <p className="guide-need">
                To use it here, {request.need[0].toLowerCase() + request.need.slice(1).replace(/[.]$/, '')}.
              </p>
            )}
          </div>
          {related?.length ? (
            <div className="guide-related">
              <span>Compare</span>
              {related.map((label) => (
                <button
                  key={label}
                  onClick={() => {
                    search('')
                    select(guideFor(label)!)
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <div className="guide-end">
        <span>Hold a tool to see its example. Your design stays unchanged.</span>
        <button className="primary" onClick={done}>
          Done
        </button>
      </div>
    </dialog>
  )
}

interface Hint {
  card: GuideCard
  left: number
  top: number
  anchor: HTMLElement
}
const getAnchor = (target: EventTarget | null) =>
  target instanceof Element ? target.closest<HTMLElement>('[data-help-tool]') : null
/** This overlay never calls the editor's panel or tool switches. A draft
 * sketch, a pending distance and the current search survive a round trip. */
export function ToolGuide() {
  const [request, open] = useState<Request | undefined>(() =>
    import.meta.env.VITE_PTP_LOCAL_CREDITS === 'workshop' &&
    location.protocol === 'file:' &&
    location.hash === '#chamfer'
      ? { card: guideFor('Chamfer')! }
      : undefined,
  )
  const [hint, show] = useState<Hint>()
  const clearHint = useRef<() => void>(() => {})
  const dismissLater = useRef<() => void>(() => {})
  useEffect(() => {
    let preview = 0,
      hold = 0,
      hide = 0
    let ignore: HTMLElement | null = null
    let start: { x: number; y: number; id: number } | undefined
    const clear = () => {
      window.clearTimeout(preview)
      window.clearTimeout(hide)
      show(undefined)
    }
    const cancel = () => {
      window.clearTimeout(hold)
      start = undefined
    }
    const launch = (e: Event) => {
      clear()
      cancel()
      open((e as CustomEvent<Request>).detail)
    }
    const hover = (e: PointerEvent | FocusEvent) => {
      const el = getAnchor(e.target)
      if (
        !el ||
        document.querySelector('dialog.visual-guide[open]') ||
        ('pointerType' in e && e.pointerType !== 'mouse')
      )
        return
      if (e.type === 'focusin' && !el.matches(':focus-visible')) return
      const card = guideFor(el.dataset.helpTool!)
      if (!card) return
      clear()
      preview = window.setTimeout(() => {
        // When the tool tray slides under the pointer, an automatic tooltip
        // can cover the next guided control. Hold or F1 still opens tool help.
        if (
          !el.isConnected ||
          el.closest('[inert]') ||
          document.querySelector('.scrim,.coach:not(.folded),.example-demo.running')
        )
          return
        const rect = el.getBoundingClientRect()
        const left = Math.max(9, Math.min(innerWidth - 257, rect.right + 9))
        const top = rect.bottom > innerHeight - 95 && rect.left > 70 ? rect.top - 140 : rect.top - 10
        show({ card, left, top: Math.max(8, Math.min(innerHeight - 150, top)), anchor: el })
      }, 470)
    }
    const hideLater = () => {
      window.clearTimeout(preview)
      window.clearTimeout(hide)
      hide = window.setTimeout(clear, 180)
    }
    clearHint.current = () => window.clearTimeout(hide)
    dismissLater.current = hideLater
    const out = (e: PointerEvent | FocusEvent) => {
      const el = getAnchor(e.target)
      if (el && getAnchor(e.relatedTarget) !== el) hideLater()
    }
    const down = (e: PointerEvent) => {
      cancel()
      ignore = null
      if (e.target instanceof Element && e.target.closest('.what-tip')) return
      clear()
      const el = getAnchor(e.target)
      if (!el || e.button !== 0 || !e.isPrimary || !guideFor(el.dataset.helpTool!)) return
      start = { x: e.clientX, y: e.clientY, id: e.pointerId }
      hold = window.setTimeout(() => {
        if (!el.isConnected) return
        ignore = el
        explainTool(el.dataset.helpTool!)
      }, 530)
    }
    const move = (e: PointerEvent) => {
      if (start && (start.id !== e.pointerId || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8))
        cancel()
    }
    const click = (e: MouseEvent) => {
      if (ignore && e.detail !== 0 && getAnchor(e.target) === ignore) {
        e.preventDefault()
        e.stopPropagation()
      }
      ignore = null
    }
    const context = (e: MouseEvent) => {
      if (getAnchor(e.target) && (start || ignore)) e.preventDefault()
    }
    const shortcut = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        clear()
        return
      }
      if (
        e.key !== 'F1' ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        document.querySelector('dialog.visual-guide[open],.scrim')
      )
        return
      const name =
        getAnchor(e.target)?.dataset.helpTool ||
        document.querySelector<HTMLElement>('[data-default-guide]')?.dataset.defaultGuide
      if (!name || !guideFor(name)) return
      e.preventDefault()
      explainTool(name)
    }
    const on = (name: string, fn: EventListener, capture = true) => {
      window.addEventListener(name, fn, capture)
      return () => window.removeEventListener(name, fn, capture)
    }
    const listeners = [
      on(EVENT, launch),
      on('pointerover', hover as EventListener),
      on('pointerout', out as EventListener),
      on('focusin', hover as EventListener),
      on('focusout', out as EventListener),
      on('keydown', shortcut as EventListener),
      on('pointerdown', down as EventListener),
      on('pointermove', move as EventListener),
      on('pointerup', cancel),
      on('pointercancel', cancel),
      on('click', click as EventListener),
      on('contextmenu', context as EventListener),
      on('scroll', clear),
      on('scroll', cancel),
      on('resize', clear),
      on('blur', cancel, false),
    ]
    return () => {
      cancel()
      window.clearTimeout(preview)
      window.clearTimeout(hide)
      listeners.forEach((off) => off())
    }
  }, [])
  return (
    <>
      {hint && !request && (
        <div
          className="what-tip"
          style={{ top: hint.top, left: hint.left }}
          role="note"
          onPointerEnter={() => clearHint.current()}
          onPointerLeave={() => dismissLater.current()}
          onFocus={() => clearHint.current()}
          onBlur={() => dismissLater.current()}
        >
          <strong>{hint.card[1]}</strong>
          <span>{hint.card[2]}</span>
          <button onMouseDown={(e) => e.preventDefault()} onClick={() => explainTool(hint.card[1])}>
            <CircleHelp size={15} />
            See before & after
          </button>
        </div>
      )}
      {request && <GuideDialog request={request} done={() => open(undefined)} />}
    </>
  )
}
