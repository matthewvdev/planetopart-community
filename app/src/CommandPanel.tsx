import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Blocks,
  Blend,
  Box,
  BoxSelect,
  ChevronRight,
  CircleDashed,
  Component,
  CornerDownLeft,
  File,
  FolderOpen,
  Layers,
  Move,
  PencilRuler,
  Ruler,
  ScanLine,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { ed } from './store'
import { listCommands, type Command } from './commands'
import { commandMatches } from './commandMatch'
import { ToolQuestion, explainTool } from './ToolGuide'
import { guideFor } from './toolCards'
import './commands.css'

const icons: Record<string, typeof Box> = {
  Edge: BoxSelect,
  Face: ScanLine,
  Sketch: PencilRuler,
  Shape: Box,
  Inspect: Ruler,
  Transform: Move,
  Combine: Blend,
  Design: SlidersHorizontal,
  Files: FolderOpen,
  Plane: Layers,
  Item: Component,
  View: Blocks,
  Path: CircleDashed,
}

export function canSearch() {
  return (
    !ed.alignment &&
    !ed.fitCheck &&
    !ed.construction &&
    !ed.holes &&
    !ed.path &&
    !ed.section &&
    !ed.sweep &&
    !['loft', 'edges'].includes(ed.tool)
  )
}
export function CommandPanel({
  importFile,
}: {
  importFile: (insert?: boolean, pictureOnly?: boolean) => void
}) {
  const [query, search] = useState('')
  const [index, pick] = useState(0)
  const input = useRef<HTMLInputElement>(null),
    choices = useRef<HTMLDivElement>(null)
  // Changes such as the end of an edge analysis can enable a command while
  // search is open. Reevaluate availability without resetting the query.
  const version = ed.getVersion()
  const entries = useMemo(() => listCommands(importFile), [importFile, version])
  const matches = useMemo(() => commandMatches(entries, query), [entries, query])
  const active = Math.min(index, matches.length - 1)
  const chosen = matches[active]
  const context = ed.direct
    ? 'Edge selection'
    : ed.surface
      ? 'Face edit'
      : ed.batch
        ? ed.batch.ids.length + ' bodies'
        : ed.selection?.kind === 'face'
          ? 'Face selection'
          : ed.sel?.name || ed.doc.name
  useLayoutEffect(() => {
    const prev = document.activeElement
    const behind = Array.from(document.querySelectorAll<HTMLElement>('#root > main, #root > header')).filter(
      (el) => !el.inert,
    )
    behind.forEach((el) => (el.inert = true))
    input.current?.focus({ preventScroll: true })
    return () => {
      behind.forEach((el) => (el.inert = false))
      if (prev instanceof HTMLElement && prev.isConnected) prev.focus({ preventScroll: true })
    }
  }, [])
  useEffect(() => {
    const item = choices.current?.children[active]
    if (item) item.scrollIntoView({ block: 'nearest' })
  }, [active, query])
  const close = () => ed.show(null)
  const run = (cmd?: Command) => {
    if (!cmd || cmd.need) return
    close()
    cmd.run()
  }
  return (
    <div
      className="scrim command-shade"
      onPointerDown={(ev) => {
        if (ev.target === ev.currentTarget) close()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Find tools and items"
        className="command-palette"
        onKeyDown={(ev) => {
          if (ev.nativeEvent.isComposing) return
          if (ev.key === 'F1' && chosen && !chosen.item && guideFor(chosen.name)) {
            ev.preventDefault()
            explainTool(chosen.name, chosen.need)
          } else if (ev.key === 'Escape' || (ev.key.toLowerCase() === 'k' && (ev.ctrlKey || ev.metaKey))) {
            ev.preventDefault()
            ev.stopPropagation()
            close()
          } else if (ev.key === 'Tab') {
            ev.preventDefault()
            const tabStops = [
              input.current,
              ev.currentTarget.querySelector<HTMLButtonElement>('.command-prompt button'),
              choices.current?.children[active]?.querySelector<HTMLButtonElement>('.explain-command'),
            ].filter((x): x is HTMLInputElement | HTMLButtonElement => !!x)
            const selected = tabStops.findIndex((x) => x === document.activeElement)
            tabStops[(selected + (ev.shiftKey ? -1 : 1) + tabStops.length) % tabStops.length]?.focus()
          }
        }}
      >
        <div className="command-prompt">
          <Search size={20} />
          <input
            ref={input}
            value={query}
            role="combobox"
            type="text"
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            aria-label="Search tools and items"
            aria-autocomplete="list"
            aria-controls="tool-matches"
            aria-expanded="true"
            aria-activedescendant={chosen ? 'tool-result-' + active : undefined}
            placeholder="Find tools and items"
            enterKeyHint="go"
            onChange={(ev) => {
              search(ev.target.value)
              pick(0)
            }}
            onKeyDown={(ev) => {
              if (ev.nativeEvent.isComposing) return
              if (ev.key === 'Enter') {
                ev.preventDefault()
                run(chosen)
              }
              if (matches.length && (ev.key === 'ArrowDown' || ev.key === 'ArrowUp')) {
                ev.preventDefault()
                pick((active + (ev.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length)
              }
            }}
          />
          <button className="icon" aria-label="Close search" onClick={close}>
            <X size={18} />
          </button>
        </div>
        <div className="command-legend">
          <span>
            {query.trim()
              ? matches.length === 1
                ? '1 result'
                : matches.length + ' results'
              : 'Suggested tools'}
          </span>
          <span>{context}</span>
        </div>
        <div
          className="command-list"
          id="tool-matches"
          ref={choices}
          role="listbox"
          aria-label="Matching tools and items"
        >
          {matches.map((cmd, i) => {
            const Icon = icons[cmd.category] || File
            return (
              <div className="command-pick" role="presentation" key={i + '-' + cmd.name}>
                <button
                  type="button"
                  tabIndex={-1}
                  role="option"
                  aria-selected={i === active}
                  aria-disabled={!!cmd.need}
                  id={'tool-result-' + i}
                  className="command-row"
                  aria-label={cmd.name}
                  aria-describedby={'tool-hint-' + i}
                  onMouseDown={(ev) => ev.preventDefault()}
                  onClick={() => run(cmd)}
                >
                  <Icon size={19} />
                  <span>
                    <b>{cmd.name}</b>
                    <small id={'tool-hint-' + i}>{cmd.need || cmd.hint}</small>
                  </span>
                  <em>{cmd.category}</em>
                  {cmd.key ? <kbd>{cmd.key}</kbd> : <ChevronRight size={15} />}
                </button>
                {!cmd.item && (
                  <ToolQuestion name={cmd.name} need={cmd.need} tabIndex={i === active ? 0 : -1} />
                )}
              </div>
            )
          })}
        </div>
        {!matches.length && (
          <p className="command-empty" role="status">
            No matches. Try “round”, “cut”, or the name of a part.
          </p>
        )}
        <div className="command-footer">
          {chosen?.need ? (
            <span>{chosen.need}</span>
          ) : (
            <>
              <span>↑ ↓ &nbsp; Navigate</span>
              <span>
                <CornerDownLeft size={13} /> Open
              </span>
            </>
          )}
          <span className="spacer" />
          <span>Esc &nbsp; Close</span>
        </div>
      </div>
    </div>
  )
}
